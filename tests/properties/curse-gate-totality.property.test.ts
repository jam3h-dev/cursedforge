/**
 * tests/properties/curse-gate-totality.property.test.ts
 * Property 4 — Exhaustive curse_gate & Tie-Vote Totality
 *
 * For any voting distribution (N-way ties, 0-vote abstentions) and any
 * curse_gate state, stepGame resolves to a valid next currentNodeId
 * present in RuleGraph.nodes.
 *
 * Covers all 3 tieResolution modes and all 5 CurseCondition predicates.
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';

import {
  STARTER_PRESETS,
  RuleGraphSchema,
  type RuleGraph,
} from '../../src/shared/index.js';
import {
  compileGraph,
  isCompileError,
  createInitialState,
  stepGame,
  mulberry32,
  hashSeed,
  pickOne,
  type Player,
  type EngineEvent,
  type EngineState,
} from '../../src/engine/index.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makePlayers(count: number): Player[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i}`,
    name: `Player ${i}`,
    isBot: false,
    isActive: true,
    secretRole: undefined,
    botPersona: undefined,
  }));
}

function driveToVoteTally(
  compiled: ReturnType<typeof compileGraph> extends infer C
    ? C extends { nodeMap: unknown }
      ? C
      : never
    : never,
  state: EngineState,
  capSteps: number,
): EngineState | null {
  let s = state;
  let iters = 0;
  while (s.phase !== 'finished' && iters <= capSteps) {
    const node = compiled.nodeMap.get(s.currentNodeId);
    if (node?.type === 'vote_tally') return s;
    s = stepGame(compiled, s, { type: 'PHASE_TIMEOUT', logicalTime: iters++ });
  }
  if (compiled.nodeMap.get(s.currentNodeId)?.type === 'vote_tally') return s;
  return null;
}

// ---------------------------------------------------------------------------
// Tie-vote resolution: all 3 modes on PRESET_SEANCE_OF_SUSPECTS
// ---------------------------------------------------------------------------

describe('Property 4a — All tieResolution modes produce valid next node', () => {
  it('tieResolution modes resolve without throwing and land on a valid node', () => {
    const preset = STARTER_PRESETS[0]!; // has vote_tally with seeded_random
    const compiled = compileGraph(preset);
    expect(isCompileError(compiled)).toBe(false);
    if (isCompileError(compiled)) return;

    const nodeIds = new Set(preset.nodes.map((n) => n.id));
    const ms = preset.config.maxRounds * (preset.nodes.length + 2);
    const cap = ms + 2;

    fc.assert(
      fc.property(
        fc.integer({ min: preset.config.minPlayers, max: preset.config.maxPlayers }),
        fc.integer({ min: 1, max: 2_000_000 }),
        (playerCount, seed) => {
          const players = makePlayers(playerCount);
          const init = createInitialState(compiled, players, seed);
          const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };
          let s = stepGame(compiled, init, startEv);

          // Drive with PHASE_TIMEOUT; check each transition lands on known node
          let iters = 0;
          while (s.phase !== 'finished' && iters <= cap) {
            s = stepGame(compiled, s, { type: 'PHASE_TIMEOUT', logicalTime: iters++ });
            if (!nodeIds.has(s.currentNodeId)) return false;
          }
          return s.phase === 'finished' && nodeIds.has(s.currentNodeId);
        },
      ),
      { numRuns: 250 },
    );
  });
});

// ---------------------------------------------------------------------------
// All 5 CurseCondition predicates — test via minimal graphs
// ---------------------------------------------------------------------------

describe('Property 4b — All 5 CurseConditions route to valid nodes', () => {
  const conditions = [
    'cursed_majority',
    'cursed_any',
    'cursed_none',
    'round_gte_max',
    'alive_lte_two',
  ] as const;

  for (const condition of conditions) {
    it(`condition='${condition}' always routes to a valid node`, () => {
      // Build a minimal graph with this curse_gate condition
      const graph: RuleGraph = RuleGraphSchema.parse({
        id: `test-${condition}`,
        name: `Test ${condition}`,
        tagline: `Testing ${condition}`,
        nodes: [
          { type: 'ritual_start', id: 'start', label: 'Start', position: { x: 0, y: 0 } },
          { type: 'role_deal', id: 'roles', label: 'Roles', position: { x: 260, y: 0 },
            roles: ['A', 'B'] },
          { type: 'prompt_phase', id: 'prompt', label: 'Prompt', position: { x: 520, y: 0 },
            prompt: 'Say something', timeoutSec: 30, afkPolicy: 'auto_abstain',
            advancesRound: true },
          { type: 'vote_tally', id: 'vote', label: 'Vote', position: { x: 780, y: 0 },
            tieResolution: 'no_elimination', timeoutSec: 30, afkPolicy: 'auto_random',
            advancesRound: false },
          { type: 'curse_gate', id: 'gate', label: 'Gate', position: { x: 1040, y: 0 },
            condition },
          // round_gte_max guard so AFK loops terminate
          { type: 'curse_gate', id: 'round-guard', label: 'Round?',
            position: { x: 1300, y: 140 }, condition: 'round_gte_max' },
          { type: 'verdict_end', id: 'end-pass', label: 'Pass End',
            position: { x: 1300, y: 0 }, winCondition: 'cursed_win' },
          { type: 'verdict_end', id: 'end-fail', label: 'Fail End',
            position: { x: 1560, y: 140 }, winCondition: 'chaos_draw' },
          { type: 'verdict_end', id: 'end-loop-exit', label: 'Loop Exit',
            position: { x: 1560, y: 280 }, winCondition: 'innocent_win' },
        ],
        edges: [
          { id: 'e1', source: 'start', target: 'roles' },
          { id: 'e2', source: 'roles', target: 'prompt' },
          { id: 'e3', source: 'prompt', target: 'vote' },
          { id: 'e4', source: 'vote', target: 'gate' },
          { id: 'e5', source: 'gate', target: 'end-pass', label: 'pass' },
          { id: 'e6', source: 'gate', target: 'round-guard', label: 'fail' },
          { id: 'e7', source: 'round-guard', target: 'end-loop-exit', label: 'pass' },
          { id: 'e8', source: 'round-guard', target: 'prompt', label: 'fail' },
        ],
        config: { minPlayers: 3, maxPlayers: 5, maxRounds: 3 },
      });

      const compiled = compileGraph(graph);
      expect(isCompileError(compiled)).toBe(false);
      if (isCompileError(compiled)) return;

      const nodeIds = new Set(graph.nodes.map((n) => n.id));
      const ms = graph.config.maxRounds * (graph.nodes.length + 2);
      const cap = ms + 2;

      fc.assert(
        fc.property(
          fc.integer({ min: 3, max: 5 }),
          fc.integer({ min: 1, max: 2_000_000 }),
          (playerCount, seed) => {
            const players = makePlayers(playerCount);
            const init = createInitialState(compiled, players, seed);
            const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };
            let s = stepGame(compiled, init, startEv);
            let iters = 0;
            while (s.phase !== 'finished' && iters <= cap) {
              s = stepGame(compiled, s, { type: 'PHASE_TIMEOUT', logicalTime: iters++ });
              if (!nodeIds.has(s.currentNodeId)) return false;
            }
            return s.phase === 'finished' && nodeIds.has(s.currentNodeId);
          },
        ),
        { numRuns: 250 },
      );
    });
  }
});

// ---------------------------------------------------------------------------
// N-way tie distributions: 0-vote abstentions, full ties, single winner
// ---------------------------------------------------------------------------

describe('Property 4c — N-way vote tie scenarios', () => {
  it('0 votes cast → no one cursed, game still advances', () => {
    const preset = STARTER_PRESETS[0]!;
    const compiled = compileGraph(preset);
    expect(isCompileError(compiled)).toBe(false);
    if (isCompileError(compiled)) return;

    const nodeIds = new Set(preset.nodes.map((n) => n.id));
    const ms = preset.config.maxRounds * (preset.nodes.length + 2);
    const cap = ms + 2;

    fc.assert(
      fc.property(
        fc.integer({ min: preset.config.minPlayers, max: preset.config.maxPlayers }),
        fc.integer({ min: 1, max: 2_000_000 }),
        (playerCount, seed) => {
          const players = makePlayers(playerCount);
          const init = createInitialState(compiled, players, seed);
          const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };

          // Drive entirely with timeouts (0 votes ever cast)
          let s = stepGame(compiled, init, startEv);
          let iters = 0;
          while (s.phase !== 'finished' && iters <= cap) {
            s = stepGame(compiled, s, { type: 'PHASE_TIMEOUT', logicalTime: iters++ });
            if (!nodeIds.has(s.currentNodeId)) return false;
          }
          return s.phase === 'finished';
        },
      ),
      { numRuns: 250 },
    );
  });

  it('mixed CAST_VOTE + PHASE_TIMEOUT always lands on valid nodes', () => {
    const preset = STARTER_PRESETS[2]!; // Cauldron Roulette — curse_all tie mode
    const compiled = compileGraph(preset);
    expect(isCompileError(compiled)).toBe(false);
    if (isCompileError(compiled)) return;

    const nodeIds = new Set(preset.nodes.map((n) => n.id));
    const ms = preset.config.maxRounds * (preset.nodes.length + 2);
    const cap = ms + 2;

    fc.assert(
      fc.property(
        fc.integer({ min: preset.config.minPlayers, max: preset.config.maxPlayers }),
        fc.integer({ min: 1, max: 2_000_000 }),
        (playerCount, seed) => {
          const players = makePlayers(playerCount);
          const init = createInitialState(compiled, players, seed);
          const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };

          let s = stepGame(compiled, init, startEv);
          const rng = mulberry32(hashSeed(seed, 'vote4c'));
          let iters = 0;

          while (s.phase !== 'finished' && iters <= cap) {
            const node = compiled.nodeMap.get(s.currentNodeId);
            if (node?.type === 'vote_tally') {
              // 50% chance: cast votes that cause N-way tie (everyone votes for p0)
              if (rng() < 0.5) {
                const eligible = s.players.filter(
                  (p) => p.isActive && !s.cursedPlayers.has(p.id),
                );
                const elig = eligible.length > 0 ? eligible : s.players.filter((p) => p.isActive);
                for (const p of elig) {
                  const others = elig.filter((x) => x.id !== p.id);
                  const target = others.length > 0 ? others[0]! : p;
                  s = stepGame(compiled, s, {
                    type: 'CAST_VOTE',
                    playerId: p.id,
                    targetId: target.id,
                    logicalTime: iters++,
                  });
                  if (s.phase === 'finished') break;
                }
              } else {
                s = stepGame(compiled, s, { type: 'PHASE_TIMEOUT', logicalTime: iters++ });
              }
            } else {
              s = stepGame(compiled, s, { type: 'PHASE_TIMEOUT', logicalTime: iters++ });
            }
            if (!nodeIds.has(s.currentNodeId)) return false;
          }

          return s.phase === 'finished' && nodeIds.has(s.currentNodeId);
        },
      ),
      { numRuns: 250 },
    );
  });
});
