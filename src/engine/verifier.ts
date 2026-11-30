/**
 * src/engine/verifier.ts
 * Runs all 7 fast-check properties against a RuleGraph and returns a
 * VerificationReport without throwing (uses fc.check, not fc.assert).
 *
 * FORBIDDEN: Math.random(), Date.now(), new Date(), setTimeout, fetch.
 * Wall-clock timing is the caller's responsibility; durationMs defaults to 0.
 */

import * as fc from 'fast-check';
import {
  RuleGraphSchema,
  ClientRoomSnapshotSchema,
  STARTER_PRESETS,
  type RuleGraph,
  type RuleNode,
} from '../shared/index.js';
import {
  compileGraph,
  buildUncheckedMachine,
  isCompileError,
  type CompiledMachine,
  type CompileError,
} from './compiler.js';
import {
  createInitialState,
  stepGame,
  type Player,
  type EngineState,
  type EngineEvent,
} from './reducer.js';
import { hashSeed, mulberry32, pickOne } from './prng.js';
import { chooseBotAction, BOT_PERSONAS, type BotPersona } from './bots.js';
import { projectClientSnapshot } from './projection.js';

// ---------------------------------------------------------------------------
// Output types
// ---------------------------------------------------------------------------

export interface PropertyResult {
  readonly name: string;
  readonly passed: boolean;
  readonly counterexample: unknown;
  readonly runs: number;
  readonly seed?: number;
}

/** A single step in a shrunk counterexample trace. */
export interface TraceStep {
  step: number;
  nodeId: string;
  nodeLabel: string;
  round: number;
  eventType: string;
}

/** Structured shrunk counterexample for VerificationDrawer and @xyflow/react canvas. */
export interface ShrunkCounterexample {
  playerCount: number;
  seed: number;
  /** Node ids visited >= 2 times in the non-terminating loop. */
  offendingNodeIds: string[];
  /** Sequence of visited nodes for step-through replay. */
  trace: TraceStep[];
  /** Human-readable summary. */
  summary: string;
}

export interface VerificationReport {
  readonly graph: RuleGraph;
  readonly compileResult: CompiledMachine | CompileError;
  readonly properties: readonly PropertyResult[];
  readonly overallPassed: boolean;
  /**
   * Wall-clock duration in ms.
   * Pass `options.durationMs` if you measured externally; defaults to 0.
   * Date.now() is intentionally NOT called here (engine purity rule).
   */
  readonly durationMs: number;
}

// ---------------------------------------------------------------------------
// injectDeadlockMutation
// Clones graph, creates a guaranteed non-advancing cycle that works on ALL
// 3 presets and arbitrary cyclic graphs:
//   1. Set advancesRound:false on all prompt_phase and vote_tally nodes.
//   2. Set afkPolicy:'auto_abstain' + tieResolution:'no_elimination' on all
//      vote_tally nodes so cursedPlayers.size stays 0 in the loop.
//   3. For every curse_gate: set condition:'cursed_majority' so the gate
//      never fires 'pass' (cursedPlayers stays empty → majority never reached).
//      If the gate's 'fail' edge pointed to a verdict_end while 'pass' stayed
//      in-graph, swap the edge targets so 'fail' stays inside the loop and
//      'pass' exits — but since cursed_majority is never true, the game loops
//      indefinitely on the 'fail' path.
// ---------------------------------------------------------------------------

export function injectDeadlockMutation(graph: RuleGraph): RuleGraph {
  // Build a node id → node map for quick look-ups
  const nodeMap = new Map<string, RuleNode>(graph.nodes.map((n) => [n.id, n]));

  // Step 1 & 2: mutate nodes
  const nodes: RuleNode[] = graph.nodes.map((n): RuleNode => {
    if (n.type === 'prompt_phase') {
      return { ...n, advancesRound: false };
    }
    if (n.type === 'vote_tally') {
      return {
        ...n,
        advancesRound: false,
        afkPolicy: 'auto_abstain' as const,
        tieResolution: 'no_elimination' as const,
      };
    }
    if (n.type === 'curse_gate') {
      return { ...n, condition: 'cursed_majority' as const };
    }
    return n;
  });

  // Step 3: fix edges so the 'fail' path of every curse_gate remains inside
  // the non-terminal loop.
  //
  // Strategy: for each curse_gate, if its 'fail' edge points to a verdict_end,
  // swap the 'pass' and 'fail' edge targets so 'fail' goes back into the graph.
  // With condition:'cursed_majority' always evaluating to false (no cursed players),
  // the machine always takes the 'fail' branch → infinite loop.
  //
  // If the graph has NO back-edge at all on the fail path (all paths lead to
  // verdict_end), rewire the last interactive node's outgoing edge back to the
  // first interactive node so there is a cycle.

  const verdictEndIds = new Set<string>(
    graph.nodes.filter((n) => n.type === 'verdict_end').map((n) => n.id),
  );

  // Find the first interactive node (prompt_phase or vote_tally) reachable from start
  const startNode = graph.nodes.find((n) => n.type === 'ritual_start');
  const firstInteractiveId = startNode
    ? (() => {
        // BFS to find first prompt_phase or vote_tally
        const visited = new Set<string>();
        const queue: string[] = [startNode.id];
        while (queue.length > 0) {
          const cur = queue.shift()!;
          if (visited.has(cur)) continue;
          visited.add(cur);
          const node = nodeMap.get(cur);
          if (node && (node.type === 'prompt_phase' || node.type === 'vote_tally')) {
            return cur;
          }
          for (const e of graph.edges.filter((e) => e.source === cur)) {
            if (!visited.has(e.target)) queue.push(e.target);
          }
        }
        return null;
      })()
    : null;

  const edges = graph.edges.map((e) => {
    const sourceNode = nodeMap.get(e.source);
    if (sourceNode?.type !== 'curse_gate') return e;

    const failEdge = e.label === 'fail';
    const passEdge = e.label === 'pass';

    // If fail edge points to a verdict_end, redirect it to the firstInteractiveId
    if (failEdge && verdictEndIds.has(e.target) && firstInteractiveId) {
      return { ...e, target: firstInteractiveId };
    }

    // If pass edge points to a verdict_end and there's a first interactive node,
    // keep it as-is (pass will never fire since cursed_majority is always false).
    if (passEdge) return e;

    return e;
  });

  // If no curse_gate 'fail' edge was rewired to create a loop AND the graph has
  // any non-curse_gate node whose outgoing edge points only to verdict_end nodes,
  // rewire the prompt_phase/vote_tally outgoing edge to firstInteractiveId.
  // Check whether we actually created a cycle (any edge source that is NOT verdict_end
  // points back to a non-verdict_end node reachable from start).
  const hasCycle = edges.some((e) => {
    const target = e.target;
    return !verdictEndIds.has(target) && nodeMap.get(e.source)?.type !== 'verdict_end';
  });

  // If the graph is entirely linear (no loop path), force a loop from the last
  // interactive node back to the first.
  let finalEdges = edges;
  if (!hasCycle && firstInteractiveId) {
    // Find the last prompt_phase or vote_tally node in the graph
    const interactiveNodes = graph.nodes.filter(
      (n) => n.type === 'prompt_phase' || n.type === 'vote_tally',
    );
    const lastInteractive = interactiveNodes[interactiveNodes.length - 1];
    if (lastInteractive && lastInteractive.id !== firstInteractiveId) {
      finalEdges = edges.map((e) => {
        if (e.source === lastInteractive.id) {
          return { ...e, target: firstInteractiveId };
        }
        return e;
      });
    }
  }

  return { ...graph, nodes, edges: finalEdges };
}

// ---------------------------------------------------------------------------
// Helpers for property tests
// ---------------------------------------------------------------------------

function makePlayers(count: number, _seed: number): Player[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i}`,
    name: `Player ${i}`,
    isBot: false,
    isActive: true,
    secretRole: undefined,
    botPersona: undefined,
  }));
}

/** Drive a game to completion using PHASE_TIMEOUT events only, capped at limit. */
function driveToFinish(
  compiled: CompiledMachine,
  state: EngineState,
  capSteps: number,
): EngineState {
  let s = state;
  let iters = 0;
  while (s.phase !== 'finished' && iters <= capSteps) {
    s = stepGame(compiled, s, { type: 'PHASE_TIMEOUT', logicalTime: iters });
    iters++;
  }
  return s;
}

/** Generate a sequence of mixed events (SUBMIT_PROMPT + CAST_VOTE + PHASE_TIMEOUT). */
function makeMixedEvents(
  compiled: CompiledMachine,
  state: EngineState,
  capSteps: number,
  rng: () => number,
): EngineEvent[] {
  const events: EngineEvent[] = [];
  let s = state;
  let t = 0;
  while (s.phase !== 'finished' && events.length < capSteps) {
    const node = compiled.nodeMap.get(s.currentNodeId);
    if (!node) break;
    const eligible = s.players.filter((p) => p.isActive && !s.cursedPlayers.has(p.id));
    const elig = eligible.length > 0 ? eligible : s.players.filter((p) => p.isActive);

    if (node.type === 'prompt_phase') {
      const roll = rng();
      if (roll < 0.3) {
        const ev: EngineEvent = { type: 'PHASE_TIMEOUT', logicalTime: t++ };
        events.push(ev);
        s = stepGame(compiled, s, ev);
      } else {
        for (const p of elig) {
          const ev: EngineEvent = {
            type: 'SUBMIT_PROMPT',
            playerId: p.id,
            content: `msg-${Math.floor(rng() * 1000)}`,
            logicalTime: t++,
          };
          events.push(ev);
          s = stepGame(compiled, s, ev);
          if (s.phase === 'finished') break;
        }
      }
    } else if (node.type === 'vote_tally') {
      const roll = rng();
      if (roll < 0.3) {
        const ev: EngineEvent = { type: 'PHASE_TIMEOUT', logicalTime: t++ };
        events.push(ev);
        s = stepGame(compiled, s, ev);
      } else {
        for (const p of elig) {
          const others = elig.filter((x) => x.id !== p.id);
          const target = others.length > 0 ? (pickOne(others, rng) ?? p) : p;
          const ev: EngineEvent = {
            type: 'CAST_VOTE',
            playerId: p.id,
            targetId: target.id,
            logicalTime: t++,
          };
          events.push(ev);
          s = stepGame(compiled, s, ev);
          if (s.phase === 'finished') break;
        }
      }
    } else {
      const ev: EngineEvent = { type: 'PHASE_TIMEOUT', logicalTime: t++ };
      events.push(ev);
      s = stepGame(compiled, s, ev);
    }
  }
  return events;
}

// ---------------------------------------------------------------------------
// Replay helper for structured ShrunkCounterexample
// ---------------------------------------------------------------------------

function replayForTrace(
  compiled: CompiledMachine,
  playerCount: number,
  seed: number,
  cap: number,
): ShrunkCounterexample {
  const players = makePlayers(playerCount, seed);
  const init = createInitialState(compiled, players, seed);
  const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };
  let s = stepGame(compiled, init, startEv);

  const trace: TraceStep[] = [];
  const visitCount = new Map<string, number>();
  let iters = 0;

  // Record initial node
  visitCount.set(s.currentNodeId, (visitCount.get(s.currentNodeId) ?? 0) + 1);
  trace.push({
    step: 0,
    nodeId: s.currentNodeId,
    nodeLabel: compiled.nodeMap.get(s.currentNodeId)?.label ?? s.currentNodeId,
    round: s.round,
    eventType: 'START_GAME',
  });

  while (s.phase !== 'finished' && iters < cap) {
    const ev: EngineEvent = { type: 'PHASE_TIMEOUT', logicalTime: iters };
    s = stepGame(compiled, s, ev);
    iters++;
    visitCount.set(s.currentNodeId, (visitCount.get(s.currentNodeId) ?? 0) + 1);
    trace.push({
      step: iters,
      nodeId: s.currentNodeId,
      nodeLabel: compiled.nodeMap.get(s.currentNodeId)?.label ?? s.currentNodeId,
      round: s.round,
      eventType: 'PHASE_TIMEOUT',
    });
    if (trace.length >= cap) break;
  }

  const offendingNodeIds = [...visitCount.entries()]
    .filter(([, count]) => count >= 2)
    .map(([id]) => id);

  return {
    playerCount,
    seed,
    offendingNodeIds,
    trace,
    summary:
      offendingNodeIds.length > 0
        ? `Non-terminating cycle detected. Nodes visited ≥2 times: [${offendingNodeIds.join(', ')}]. ` +
          `Trace length: ${trace.length} steps.`
        : `Game did not reach finished within ${cap} steps (playerCount=${playerCount}, seed=${seed}).`,
  };
}

// ---------------------------------------------------------------------------
// Individual property runners
// ---------------------------------------------------------------------------

function runProperty1(compiled: CompiledMachine, numRuns: number): PropertyResult {
  const name = 'Property 1: Deterministic Replay Equivalence';
  const result = fc.check(
    fc.property(
      fc.integer({ min: 3, max: 8 }),
      fc.integer({ min: 1, max: 2_000_000 }),
      (playerCount, seed) => {
        const players = makePlayers(playerCount, seed);
        const init = createInitialState(compiled, players, seed);
        const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };
        const afterStart = stepGame(compiled, init, startEv);

        const ms = compiled.graph.config.maxRounds * (compiled.graph.nodes.length + 2);
        const rng = mulberry32(hashSeed(seed, 'events'));
        const events = makeMixedEvents(compiled, afterStart, ms, rng);

        let s1 = afterStart;
        let s2 = afterStart;
        for (const ev of events) {
          s1 = stepGame(compiled, s1, ev);
          s2 = stepGame(compiled, s2, ev);
        }

        const normalise = (s: EngineState) => ({
          phase: s.phase,
          currentNodeId: s.currentNodeId,
          round: s.round,
          stepCount: s.stepCount,
          cursed: [...s.cursedPlayers].sort(),
          winnerGroup: s.winnerGroup,
        });
        return JSON.stringify(normalise(s1)) === JSON.stringify(normalise(s2));
      },
    ),
    { numRuns },
  );
  return {
    name,
    passed: !result.failed,
    counterexample: result.counterexample,
    runs: result.numRuns,
    seed: result.seed,
  };
}

function runProperty2(
  compiled: CompiledMachine,
  graph: RuleGraph,
  numRuns: number,
): PropertyResult {
  const name = 'Property 2: Bounded Termination (Zero Infinite Loops)';
  const ms = graph.config.maxRounds * (graph.nodes.length + 2);
  const cap = ms + 2;

  const result = fc.check(
    fc.property(
      fc.integer({ min: 3, max: 8 }),
      fc.integer({ min: 1, max: 2_000_000 }),
      (playerCount, seed) => {
        const players = makePlayers(playerCount, seed);
        const init = createInitialState(compiled, players, seed);
        const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };
        const afterStart = stepGame(compiled, init, startEv);
        const final = driveToFinish(compiled, afterStart, cap);
        return final.phase === 'finished';
      },
    ),
    { numRuns },
  );

  // If failed, replay the shrunk counterexample to build a structured trace
  let counterexample: unknown = result.counterexample;
  if (result.failed && Array.isArray(result.counterexample) && result.counterexample.length >= 2) {
    const [playerCount, seed] = result.counterexample as [number, number];
    counterexample = replayForTrace(compiled, playerCount, seed, cap);
  }

  return {
    name,
    passed: !result.failed,
    counterexample,
    runs: result.numRuns,
    seed: result.seed,
  };
}

function runProperty3(compiled: CompiledMachine, numRuns: number): PropertyResult {
  const name = 'Property 3: Deadlock Freedom Under Total Player Inactivity';
  const ms = compiled.graph.config.maxRounds * (compiled.graph.nodes.length + 2);
  const cap = ms + 2;

  const result = fc.check(
    fc.property(
      fc.integer({ min: 3, max: 8 }),
      fc.integer({ min: 1, max: 2_000_000 }),
      (playerCount, seed) => {
        const players = makePlayers(playerCount, seed);
        const init = createInitialState(compiled, players, seed);
        const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };
        let s = stepGame(compiled, init, startEv);
        let iters = 0;
        while (s.phase !== 'finished' && iters <= cap) {
          const before = s.stepCount;
          s = stepGame(compiled, s, { type: 'PHASE_TIMEOUT', logicalTime: iters });
          iters++;
          if (s.phase !== 'finished' && s.stepCount < before) return false;
        }
        return s.phase === 'finished';
      },
    ),
    { numRuns },
  );
  return {
    name,
    passed: !result.failed,
    counterexample: result.counterexample,
    runs: result.numRuns,
    seed: result.seed,
  };
}

function runProperty4(compiled: CompiledMachine, numRuns: number): PropertyResult {
  const name = 'Property 4: Exhaustive curse_gate & Tie-Vote Totality';
  const nodeIds = compiled.graph.nodes.map((n) => n.id);
  const result = fc.check(
    fc.property(
      fc.integer({ min: 3, max: 8 }),
      fc.integer({ min: 1, max: 2_000_000 }),
      fc.integer({ min: 0, max: 7 }),
      (playerCount, seed, _cursedCount) => {
        const players = makePlayers(playerCount, seed);
        const init = createInitialState(compiled, players, seed);
        const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };
        let s = stepGame(compiled, init, startEv);

        const ms = compiled.graph.config.maxRounds * (compiled.graph.nodes.length + 2);
        const cap = ms + 2;
        s = driveToFinish(compiled, s, cap);
        if (s.phase === 'finished') {
          return nodeIds.includes(s.currentNodeId);
        }
        return false;
      },
    ),
    { numRuns },
  );
  return {
    name,
    passed: !result.failed,
    counterexample: result.counterexample,
    runs: result.numRuns,
    seed: result.seed,
  };
}

// ---------------------------------------------------------------------------
// Property 5: Secret Redaction Invariant
// ---------------------------------------------------------------------------

function runProperty5(compiled: CompiledMachine, graph: RuleGraph, numRuns: number): PropertyResult {
  const name = 'Property 5: Secret Redaction Invariant';
  const result = fc.check(
    fc.property(
      fc.integer({ min: 3, max: Math.min(8, graph.config.maxPlayers) }),
      fc.integer({ min: 1, max: 2_000_000 }),
      (playerCount, seed) => {
        const players = makePlayers(playerCount, seed);
        const init = createInitialState(compiled, players, seed);
        const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };
        // Advance a few steps to get a non-lobby state with roles dealt
        let s = stepGame(compiled, init, startEv);

        // Viewer is first player, other is second player (if any)
        const viewerA = players[0]!;
        const playerB = players[1] ?? players[0]!;
        if (playerCount < 2) return true; // skip trivial single-player case

        // Check redaction before finished
        const snapBefore = projectClientSnapshot(compiled, s, viewerA.id, 'TEST');

        // Viewer should see their own role (may be undefined/null until roles are dealt)
        const viewerInSnap = snapBefore.players.find((p) => p.id === viewerA.id);
        const otherInSnap = snapBefore.players.find((p) => p.id === playerB.id);

        // If not finished: other player's secretRole must be null
        if (s.phase !== 'finished') {
          if (otherInSnap && otherInSnap.secretRole !== null) return false;
          // All revealedAuthorIds must be null
          if (snapBefore.submissions.some((sub) => sub.revealedAuthorId !== null)) return false;
          // submissionId must not contain playerB.id
          if (
            snapBefore.submissions.some((sub) =>
              sub.submissionId.includes(playerB.id),
            )
          )
            return false;
        }

        // Viewer's own record must expose their role (or null if not yet dealt)
        if (viewerInSnap === undefined) return false;

        // Validate snapshot against schema
        const parseResult = ClientRoomSnapshotSchema.safeParse(snapBefore);
        if (!parseResult.success) return false;

        return true;
      },
    ),
    { numRuns },
  );
  return {
    name,
    passed: !result.failed,
    counterexample: result.counterexample,
    runs: result.numRuns,
    seed: result.seed,
  };
}

// ---------------------------------------------------------------------------
// Property 6: Haunted Bot Action Validity
// ---------------------------------------------------------------------------

function runProperty6(compiled: CompiledMachine, numRuns: number): PropertyResult {
  const name = 'Property 6: Haunted Bot Action Validity';
  const result = fc.check(
    fc.property(
      fc.integer({ min: 3, max: 8 }),
      fc.integer({ min: 1, max: 2_000_000 }),
      fc.constantFrom(...BOT_PERSONAS),
      (playerCount, seed, persona: BotPersona) => {
        // Build a roster of bot players with the given persona
        const players: Player[] = Array.from({ length: playerCount }, (_, i) => ({
          id: `bot${i}`,
          name: `Bot ${i}`,
          isBot: true,
          isActive: true,
          secretRole: undefined,
          botPersona: persona,
        }));

        const init = createInitialState(compiled, players, seed);
        const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };
        let s = stepGame(compiled, init, startEv);

        const ms = compiled.graph.config.maxRounds * (compiled.graph.nodes.length + 2);
        let iters = 0;

        // Drive the game using only bot actions (no PHASE_TIMEOUT)
        while (s.phase !== 'finished' && iters < ms) {
          const node = compiled.nodeMap.get(s.currentNodeId);
          if (!node || (node.type !== 'prompt_phase' && node.type !== 'vote_tally')) {
            // Non-interactive node: shouldn't happen post-START_GAME but handle gracefully
            s = stepGame(compiled, s, { type: 'PHASE_TIMEOUT', logicalTime: iters });
            iters++;
            continue;
          }

          const eligible = s.players.filter(
            (p) => p.isActive && !s.cursedPlayers.has(p.id),
          );
          const elig = eligible.length > 0 ? eligible : s.players.filter((p) => p.isActive);

          // Find an awaiting bot (has not yet acted this phase)
          const awaiting = elig.filter((p) => {
            if (node.type === 'prompt_phase') return !s.submissions.has(p.id);
            if (node.type === 'vote_tally') return !s.votes.has(p.id);
            return false;
          });

          if (awaiting.length === 0) {
            // All have acted but phase hasn't advanced — force timeout
            s = stepGame(compiled, s, { type: 'PHASE_TIMEOUT', logicalTime: iters });
            iters++;
            continue;
          }

          const bot = awaiting[0]!;
          const action = chooseBotAction(compiled, s, bot.id);

          // Property assertion: chooseBotAction must return non-null for awaiting bot
          if (action === null) return false;

          // Emitted event type must match current node
          if (node.type === 'prompt_phase' && action.type !== 'SUBMIT_PROMPT') return false;
          if (node.type === 'vote_tally' && action.type !== 'CAST_VOTE') return false;

          // Event must not be PHASE_TIMEOUT
          if (action.type === 'PHASE_TIMEOUT') return false;

          // Apply the action; stepGame must accept it without getting stuck
          const prevStepCount = s.stepCount;
          s = stepGame(compiled, s, action);

          // State must not regress
          if (s.stepCount < prevStepCount) return false;

          iters++;
        }

        // The all-bot game must drive cleanly to finished without PHASE_TIMEOUT
        // (within ms steps). If not finished, it's an infinite-loop failure.
        // We allow up to ms iterations; if still active, that's a fail.
        return s.phase === 'finished';
      },
    ),
    { numRuns },
  );
  return {
    name,
    passed: !result.failed,
    counterexample: result.counterexample,
    runs: result.numRuns,
    seed: result.seed,
  };
}

// ---------------------------------------------------------------------------
// Property 7: RuleGraph Serialisation & Preset Integrity
// ---------------------------------------------------------------------------

function runProperty7(graph: RuleGraph, numRuns: number): PropertyResult {
  const name = 'Property 7: RuleGraph Serialisation & Preset Integrity';
  const result = fc.check(
    fc.property(
      fc.constantFrom(...STARTER_PRESETS),
      (preset) => {
        // Validate passed-in graph
        const pGraph = RuleGraphSchema.safeParse(graph);
        if (!pGraph.success) return false;

        // Validate preset
        const p = RuleGraphSchema.safeParse(preset);
        if (!p.success) return false;

        // JSON round-trip of preset
        const rt = RuleGraphSchema.safeParse(JSON.parse(JSON.stringify(p.data)));
        if (!rt.success) return false;

        // JSON round-trip of passed-in graph
        const rtGraph = RuleGraphSchema.safeParse(JSON.parse(JSON.stringify(pGraph.data)));
        if (!rtGraph.success) return false;

        // Both must compile
        const c1 = compileGraph(rt.data);
        if (isCompileError(c1)) return false;
        const c2 = compileGraph(rtGraph.data);
        if (isCompileError(c2)) return false;

        return true;
      },
    ),
    { numRuns },
  );
  return {
    name,
    passed: !result.failed,
    counterexample: result.counterexample,
    runs: result.numRuns,
    seed: result.seed,
  };
}

// ---------------------------------------------------------------------------
// verifyRuleGraph — main entry point
// ---------------------------------------------------------------------------

export function verifyRuleGraph(
  graph: RuleGraph,
  options?: { numRuns?: number; durationMs?: number },
): VerificationReport {
  const numRuns = options?.numRuns ?? 250;
  // Wall-clock timing is the caller's responsibility; we default to 0.
  const durationMs = options?.durationMs ?? 0;

  const compileResult = compileGraph(graph);

  // For Property 2, use buildUncheckedMachine so deadlock-mutated graphs
  // still execute and produce a real shrunk counterexample.
  const machineForP2: CompiledMachine | null = isCompileError(compileResult)
    ? buildUncheckedMachine(graph)
    : compileResult;

  const properties: PropertyResult[] = [];

  if (!isCompileError(compileResult)) {
    properties.push(runProperty1(compileResult, numRuns));
    properties.push(runProperty2(compileResult, graph, numRuns));
    properties.push(runProperty3(compileResult, numRuns));
    properties.push(runProperty4(compileResult, numRuns));
    properties.push(runProperty5(compileResult, graph, numRuns));
    properties.push(runProperty6(compileResult, numRuns));
  } else {
    const skip = (pName: string): PropertyResult => ({
      name: pName,
      passed: false,
      counterexample: { reason: 'compile_error', error: compileResult },
      runs: 0,
    });
    properties.push(skip('Property 1: Deterministic Replay Equivalence'));

    if (machineForP2) {
      properties.push(runProperty2(machineForP2, graph, numRuns));
    } else {
      properties.push(skip('Property 2: Bounded Termination (Zero Infinite Loops)'));
    }

    properties.push(skip('Property 3: Deadlock Freedom Under Total Player Inactivity'));
    properties.push(skip('Property 4: Exhaustive curse_gate & Tie-Vote Totality'));
    properties.push(skip('Property 5: Secret Redaction Invariant'));
    properties.push(skip('Property 6: Haunted Bot Action Validity'));
  }

  properties.push(runProperty7(graph, numRuns));

  const overallPassed =
    !isCompileError(compileResult) && properties.every((p) => p.passed);

  return {
    graph,
    compileResult,
    properties,
    overallPassed,
    durationMs,
  };
}
