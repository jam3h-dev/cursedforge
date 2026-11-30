/**
 * src/engine/reducer.ts
 * Pure deterministic game-state machine.
 * FORBIDDEN: Math.random(), Date.now(), setTimeout, fetch, in-place mutation.
 */

import type {
  RuleGraph,
  RuleNode,
  PromptPhaseNode,
  VoteTallyNode,
  CurseGateNode,
  RoleDealNode,
  VerdictEndNode,
} from '../shared/index.js';
import { mulberry32, hashSeed, shuffleArray, pickOne } from './prng.js';
import type { CompiledMachine } from './compiler.js';

// ---------------------------------------------------------------------------
// Runtime types (engine-internal; NOT on the wire — no Map/Set on wire)
// ---------------------------------------------------------------------------

export interface Player {
  readonly id: string;
  readonly name: string;
  readonly isBot: boolean;
  readonly botPersona?: 'wraith' | 'ghoul' | 'specter' | 'phantom';
  readonly secretRole?: string;
  readonly isActive: boolean;
}

export interface Submission {
  readonly playerId: string;
  readonly content: string;
  readonly revealedAuthorId: string | null; // null until verdict_end
}

export interface EngineState {
  readonly phase: 'lobby' | 'active' | 'finished';
  readonly currentNodeId: string;
  readonly round: number;
  readonly stepCount: number;
  /** Set serialised as a plain object for immutable cloning. */
  readonly cursedPlayers: ReadonlySet<string>;
  readonly players: readonly Player[];
  /** key = playerId */
  readonly submissions: ReadonlyMap<string, Submission>;
  /** voterId → targetId */
  readonly votes: ReadonlyMap<string, string>;
  readonly history: readonly EngineEvent[];
  readonly seed: number;
  readonly logicalTime: number; // monotonically increasing logical clock
  readonly winnerGroup: string | null;
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

export type EngineEvent =
  | { readonly type: 'START_GAME'; readonly seed: number; readonly logicalTime: number }
  | { readonly type: 'SUBMIT_PROMPT'; readonly playerId: string; readonly content: string; readonly logicalTime: number }
  | { readonly type: 'CAST_VOTE'; readonly playerId: string; readonly targetId: string; readonly logicalTime: number }
  | { readonly type: 'PHASE_TIMEOUT'; readonly logicalTime: number };

// ---------------------------------------------------------------------------
// createInitialState
// ---------------------------------------------------------------------------

export function createInitialState(
  compiled: CompiledMachine,
  players: readonly Player[],
  seed: number,
): EngineState {
  return {
    phase: 'lobby',
    currentNodeId: compiled.startNodeId,
    round: 0,
    stepCount: 0,
    cursedPlayers: new Set<string>(),
    players: [...players],
    submissions: new Map<string, Submission>(),
    votes: new Map<string, string>(),
    history: [],
    seed,
    logicalTime: 0,
    winnerGroup: null,
  };
}

// ---------------------------------------------------------------------------
// Helpers for immutable cloning
// ---------------------------------------------------------------------------

function cloneState(s: EngineState): EngineStateMutable {
  return {
    phase: s.phase,
    currentNodeId: s.currentNodeId,
    round: s.round,
    stepCount: s.stepCount,
    cursedPlayers: new Set(s.cursedPlayers),
    players: [...s.players],
    submissions: new Map(s.submissions),
    votes: new Map(s.votes),
    history: [...s.history],
    seed: s.seed,
    logicalTime: s.logicalTime,
    winnerGroup: s.winnerGroup,
  };
}

// Mutable working copy used only inside stepGame
interface EngineStateMutable {
  phase: 'lobby' | 'active' | 'finished';
  currentNodeId: string;
  round: number;
  stepCount: number;
  cursedPlayers: Set<string>;
  players: Player[];
  submissions: Map<string, Submission>;
  votes: Map<string, string>;
  history: EngineEvent[];
  seed: number;
  logicalTime: number;
  winnerGroup: string | null;
}

function freeze(s: EngineStateMutable): EngineState {
  return {
    phase: s.phase,
    currentNodeId: s.currentNodeId,
    round: s.round,
    stepCount: s.stepCount,
    cursedPlayers: new Set(s.cursedPlayers),
    players: [...s.players],
    submissions: new Map(s.submissions),
    votes: new Map(s.votes),
    history: [...s.history],
    seed: s.seed,
    logicalTime: s.logicalTime,
    winnerGroup: s.winnerGroup,
  };
}

function maxSteps(compiled: CompiledMachine): number {
  return compiled.graph.config.maxRounds * (compiled.graph.nodes.length + 2);
}

function eligibleActors(s: EngineStateMutable): Player[] {
  const active = s.players.filter((p) => p.isActive && !s.cursedPlayers.has(p.id));
  return active.length > 0 ? active : s.players.filter((p) => p.isActive);
}

// ---------------------------------------------------------------------------
// Auto-advance helper: traverse deterministic nodes until resting on an
// interactive node (prompt_phase / vote_tally) or verdict_end.
// ---------------------------------------------------------------------------

function autoAdvance(s: EngineStateMutable, compiled: CompiledMachine): void {
  const limit = maxSteps(compiled);

  while (s.phase !== 'finished' && s.stepCount < limit) {
    const node = compiled.nodeMap.get(s.currentNodeId);
    if (!node) break; // should never happen on a valid compiled graph

    if (node.type === 'prompt_phase' || node.type === 'vote_tally') {
      // Interactive — stop here
      break;
    }

    if (node.type === 'verdict_end') {
      s.phase = 'finished';
      s.winnerGroup = node.winCondition;
      break;
    }

    if (node.type === 'ritual_start') {
      const edges = compiled.edgeMap.get(node.id) ?? [];
      const next = edges[0];
      if (!next) break;
      s.stepCount++;
      s.currentNodeId = next.target;
      continue;
    }

    if (node.type === 'role_deal') {
      const roleDeal = node as RoleDealNode;
      // Shuffle roles deterministically and assign to players
      const roles = [...roleDeal.roles];
      const rng = mulberry32(hashSeed(s.seed, s.stepCount, 'roles'));
      shuffleArray(roles, rng);
      s.players = s.players.map((p, i) => ({
        ...p,
        secretRole: roles[i % roles.length],
      }));
      const edges = compiled.edgeMap.get(node.id) ?? [];
      const next = edges[0];
      if (!next) break;
      s.stepCount++;
      s.currentNodeId = next.target;
      continue;
    }

    if (node.type === 'curse_gate') {
      const gate = node as CurseGateNode;
      const condition = evalCurseCondition(gate.condition, s, compiled);
      const edges = compiled.edgeMap.get(node.id) ?? [];
      const targetEdge = edges.find((e) => e.label === (condition ? 'pass' : 'fail'));
      if (!targetEdge) break;
      s.stepCount++;
      s.currentNodeId = targetEdge.target;
      continue;
    }

    // Unknown node type — stop
    break;
  }
}

function evalCurseCondition(
  condition: CurseGateNode['condition'],
  s: EngineStateMutable,
  compiled: CompiledMachine,
): boolean {
  switch (condition) {
    case 'cursed_majority':
      return s.cursedPlayers.size > s.players.length / 2;
    case 'cursed_any':
      return s.cursedPlayers.size >= 1;
    case 'cursed_none':
      return s.cursedPlayers.size === 0;
    case 'round_gte_max':
      return s.round >= compiled.graph.config.maxRounds;
    case 'alive_lte_two': {
      const alive = s.players.filter((p) => p.isActive && !s.cursedPlayers.has(p.id)).length;
      return alive <= 2;
    }
  }
}

// ---------------------------------------------------------------------------
// Enter an interactive node — reset phase-local state, advance round if needed
// ---------------------------------------------------------------------------

function enterInteractiveNode(
  s: EngineStateMutable,
  compiled: CompiledMachine,
  node: PromptPhaseNode | VoteTallyNode,
): void {
  s.votes = new Map();
  if (node.type === 'prompt_phase') {
    s.submissions = new Map();
  }
  if (node.advancesRound) {
    s.round += 1;
    // Round-cap safety: if we've exceeded maxRounds, force finish
    if (s.round > compiled.graph.config.maxRounds) {
      const firstEnd = [...compiled.endNodeIds][0];
      if (firstEnd) {
        s.stepCount++;
        s.currentNodeId = firstEnd;
        const endNode = compiled.nodeMap.get(firstEnd) as VerdictEndNode | undefined;
        s.phase = 'finished';
        s.winnerGroup = endNode?.winCondition ?? 'chaos_draw';
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Vote tally resolution
// ---------------------------------------------------------------------------

function resolveTally(s: EngineStateMutable, node: VoteTallyNode, compiled: CompiledMachine): void {
  if (s.votes.size === 0) {
    // No votes cast → no one cursed
    return;
  }

  const tally = new Map<string, number>();
  for (const targetId of s.votes.values()) {
    tally.set(targetId, (tally.get(targetId) ?? 0) + 1);
  }

  const maxVotes = Math.max(...tally.values());
  const topTargets = [...tally.entries()]
    .filter(([, v]) => v === maxVotes)
    .map(([k]) => k);

  if (topTargets.length === 0) return;

  if (topTargets.length === 1) {
    // Unambiguous winner
    s.cursedPlayers.add(topTargets[0]!);
    return;
  }

  // Tie
  switch (node.tieResolution) {
    case 'no_elimination':
      break;
    case 'seeded_random': {
      const rng = mulberry32(hashSeed(s.seed, s.stepCount, 'tally'));
      const chosen = pickOne(topTargets, rng);
      if (chosen) s.cursedPlayers.add(chosen);
      break;
    }
    case 'curse_all':
      for (const id of topTargets) s.cursedPlayers.add(id);
      break;
  }
}

// ---------------------------------------------------------------------------
// AFK resolution helpers
// ---------------------------------------------------------------------------

function fillMissingSubmissions(
  s: EngineStateMutable,
  node: PromptPhaseNode,
  eligible: Player[],
): void {
  const rng = mulberry32(hashSeed(s.seed, s.stepCount, 'afk-submit'));
  for (const player of eligible) {
    if (!s.submissions.has(player.id)) {
      let content: string;
      if (node.afkPolicy === 'auto_random') {
        const templates = [
          'The shadows speak.',
          'I say nothing.',
          'Perhaps it was me.',
          'Look elsewhere.',
          'The ritual demands silence.',
        ];
        content = pickOne(templates, rng) ?? 'The shadows speak.';
      } else {
        content = ''; // auto_abstain — empty content (skipped)
      }
      s.submissions.set(player.id, {
        playerId: player.id,
        content,
        revealedAuthorId: null,
      });
    }
  }
}

function fillMissingVotes(
  s: EngineStateMutable,
  node: VoteTallyNode,
  eligible: Player[],
): void {
  const rng = mulberry32(hashSeed(s.seed, s.stepCount, 'afk-vote'));
  for (const player of eligible) {
    if (!s.votes.has(player.id)) {
      if (node.afkPolicy === 'auto_random') {
        // Pick a random other active player to vote for
        const others = eligible.filter((p) => p.id !== player.id);
        if (others.length > 0) {
          const chosen = pickOne(others, rng);
          if (chosen) s.votes.set(player.id, chosen.id);
        }
      }
      // auto_abstain: leave unvoted
    }
  }
}

// ---------------------------------------------------------------------------
// stepGame — the pure reducer
// ---------------------------------------------------------------------------

export function stepGame(
  compiled: CompiledMachine,
  state: EngineState,
  event: EngineEvent,
): EngineState {
  // Terminal: idempotent clone
  if (state.phase === 'finished') {
    return freeze(cloneState(state));
  }

  const s = cloneState(state);
  s.logicalTime = event.logicalTime;
  s.history = [...s.history, event];

  const limit = maxSteps(compiled);

  switch (event.type) {
    case 'START_GAME': {
      s.seed = event.seed;
      s.phase = 'active';
      s.stepCount = 0;
      s.round = 0;
      s.currentNodeId = compiled.startNodeId;
      // Auto-advance past non-interactive nodes
      autoAdvance(s, compiled);
      // Enter interactive node setup (autoAdvance may have set phase to 'finished')
      const phaseAfterStart: string = s.phase;
      if (phaseAfterStart !== 'finished') {
        const node = compiled.nodeMap.get(s.currentNodeId);
        if (node && (node.type === 'prompt_phase' || node.type === 'vote_tally')) {
          enterInteractiveNode(s, compiled, node);
        }
      }
      break;
    }

    case 'SUBMIT_PROMPT': {
      const node = compiled.nodeMap.get(s.currentNodeId);
      if (!node || node.type !== 'prompt_phase') break;
      const eligible = eligibleActors(s);
      const isEligible = eligible.some((p) => p.id === event.playerId);
      if (!isEligible) break;
      s.submissions = new Map(s.submissions).set(event.playerId, {
        playerId: event.playerId,
        content: event.content,
        revealedAuthorId: null,
      });
      // Check if all eligible have submitted
      const allSubmitted = eligible.every((p) => s.submissions.has(p.id));
      if (allSubmitted) {
        // Advance along outgoing edge
        const edges = compiled.edgeMap.get(node.id) ?? [];
        const next = edges[0];
        if (next && s.stepCount < limit) {
          s.stepCount++;
          s.currentNodeId = next.target;
          autoAdvance(s, compiled);
          if (s.phase !== 'finished') {
            const nextNode = compiled.nodeMap.get(s.currentNodeId);
            if (nextNode && (nextNode.type === 'prompt_phase' || nextNode.type === 'vote_tally')) {
              enterInteractiveNode(s, compiled, nextNode);
            }
          }
        }
      }
      break;
    }

    case 'CAST_VOTE': {
      const node = compiled.nodeMap.get(s.currentNodeId);
      if (!node || node.type !== 'vote_tally') break;
      const eligible = eligibleActors(s);
      const isEligible = eligible.some((p) => p.id === event.playerId);
      // Target must be an existing player id
      const targetExists = s.players.some((p) => p.id === event.targetId);
      if (!isEligible || !targetExists) break;
      s.votes = new Map(s.votes).set(event.playerId, event.targetId);
      // Check if all eligible have voted
      const allVoted = eligible.every((p) => s.votes.has(p.id));
      if (allVoted) {
        resolveTally(s, node, compiled);
        const edges = compiled.edgeMap.get(node.id) ?? [];
        const next = edges[0];
        if (next && s.stepCount < limit) {
          s.stepCount++;
          s.currentNodeId = next.target;
          autoAdvance(s, compiled);
          if (s.phase !== 'finished') {
            const nextNode = compiled.nodeMap.get(s.currentNodeId);
            if (nextNode && (nextNode.type === 'prompt_phase' || nextNode.type === 'vote_tally')) {
              enterInteractiveNode(s, compiled, nextNode);
            }
          }
        }
      }
      break;
    }

    case 'PHASE_TIMEOUT': {
      const node = compiled.nodeMap.get(s.currentNodeId);
      if (!node || (node.type !== 'prompt_phase' && node.type !== 'vote_tally')) break;
      const eligible = eligibleActors(s);

      if (node.type === 'prompt_phase') {
        fillMissingSubmissions(s, node, eligible);
        const edges = compiled.edgeMap.get(node.id) ?? [];
        const next = edges[0];
        if (next && s.stepCount < limit) {
          s.stepCount++;
          s.currentNodeId = next.target;
          autoAdvance(s, compiled);
          if (s.phase !== 'finished') {
            const nextNode = compiled.nodeMap.get(s.currentNodeId);
            if (nextNode && (nextNode.type === 'prompt_phase' || nextNode.type === 'vote_tally')) {
              enterInteractiveNode(s, compiled, nextNode);
            }
          }
        }
      } else {
        // vote_tally
        fillMissingVotes(s, node, eligible);
        resolveTally(s, node, compiled);
        const edges = compiled.edgeMap.get(node.id) ?? [];
        const next = edges[0];
        if (next && s.stepCount < limit) {
          s.stepCount++;
          s.currentNodeId = next.target;
          autoAdvance(s, compiled);
          if (s.phase !== 'finished') {
            const nextNode = compiled.nodeMap.get(s.currentNodeId);
            if (nextNode && (nextNode.type === 'prompt_phase' || nextNode.type === 'vote_tally')) {
              enterInteractiveNode(s, compiled, nextNode);
            }
          }
        }
      }
      break;
    }
  }

  // Step-cap guard: if we've hit maxSteps without finishing, stop looping
  if (s.stepCount >= limit && s.phase !== 'finished') {
    s.stepCount = limit; // clamp
    // Leave phase 'active' so Property 2 can detect non-termination
  }

  return freeze(s);
}
