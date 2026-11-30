/**
 * tests/properties/deterministic-replay.property.test.ts
 * Property 1 — Deterministic Replay Equivalence
 *
 * For any valid compiled RuleGraph, initial seed, player roster (3..8),
 * and EngineEvent[] sequence, running stepGame twice from identical inputs
 * produces deeply identical EngineState outputs.
 *
 * Also verifies mulberry32 reproducibility directly.
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';

import {
  STARTER_PRESETS,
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
  type EngineState,
  type EngineEvent,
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

function normaliseState(s: EngineState): string {
  return JSON.stringify({
    phase: s.phase,
    currentNodeId: s.currentNodeId,
    round: s.round,
    stepCount: s.stepCount,
    cursed: [...s.cursedPlayers].sort(),
    winnerGroup: s.winnerGroup,
    submissionCount: s.submissions.size,
    voteCount: s.votes.size,
  });
}

/** Build a mixed event sequence that drives the game forward. */
function buildEventSequence(
  compiled: ReturnType<typeof compileGraph> extends infer C ? (C extends { nodeMap: unknown } ? C : never) : never,
  state: EngineState,
  capEvents: number,
  rng: () => number,
): EngineEvent[] {
  const events: EngineEvent[] = [];
  let s = state;
  let t = 0;

  while (s.phase !== 'finished' && events.length < capEvents) {
    const node = compiled.nodeMap.get(s.currentNodeId);
    if (!node) break;

    const eligible = s.players.filter((p) => p.isActive && !s.cursedPlayers.has(p.id));
    const elig = eligible.length > 0 ? eligible : s.players.filter((p) => p.isActive);

    if (node.type === 'prompt_phase') {
      if (rng() < 0.25) {
        const ev: EngineEvent = { type: 'PHASE_TIMEOUT', logicalTime: t++ };
        events.push(ev);
        s = stepGame(compiled, s, ev);
      } else {
        for (const p of elig) {
          const ev: EngineEvent = {
            type: 'SUBMIT_PROMPT',
            playerId: p.id,
            content: `msg-${Math.floor(rng() * 999)}`,
            logicalTime: t++,
          };
          events.push(ev);
          s = stepGame(compiled, s, ev);
          if (s.phase === 'finished') break;
        }
      }
    } else if (node.type === 'vote_tally') {
      if (rng() < 0.25) {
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
// mulberry32 reproducibility
// ---------------------------------------------------------------------------

describe('mulberry32 reproducibility', () => {
  it('same seed produces identical sequence', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 2_000_000 }),
        fc.integer({ min: 1, max: 50 }),
        (seed, draws) => {
          const rng1 = mulberry32(seed);
          const rng2 = mulberry32(seed);
          const seq1 = Array.from({ length: draws }, () => rng1());
          const seq2 = Array.from({ length: draws }, () => rng2());
          return JSON.stringify(seq1) === JSON.stringify(seq2);
        },
      ),
      { numRuns: 250 },
    );
  });

  it('outputs are in [0, 1) range for any seed', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 2_000_000 }),
        fc.integer({ min: 1, max: 100 }),
        (seed, draws) => {
          const rng = mulberry32(seed);
          return Array.from({ length: draws }, () => rng()).every((v) => v >= 0 && v < 1);
        },
      ),
      { numRuns: 250 },
    );
  });

  it('hashSeed produces deterministic results', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.string({ minLength: 1, maxLength: 10 }),
        (n, s) => {
          return hashSeed(n, s) === hashSeed(n, s);
        },
      ),
      { numRuns: 250 },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 1 — Deterministic Replay Equivalence
// ---------------------------------------------------------------------------

describe('Property 1 — Deterministic Replay Equivalence', () => {
  for (const preset of STARTER_PRESETS) {
    it(`[${preset.name}] replaying same event sequence produces identical state`, () => {
      const compiled = compileGraph(preset);
      expect(isCompileError(compiled)).toBe(false);
      if (isCompileError(compiled)) return;

      const ms = preset.config.maxRounds * (preset.nodes.length + 2);

      fc.assert(
        fc.property(
          fc.integer({ min: 3, max: preset.config.maxPlayers }),
          fc.integer({ min: 1, max: 2_000_000 }),
          (playerCount, seed) => {
            const players = makePlayers(playerCount);
            const init = createInitialState(compiled, players, seed);
            const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };
            const afterStart = stepGame(compiled, init, startEv);

            const rng = mulberry32(hashSeed(seed, playerCount, 'seq'));
            const events = buildEventSequence(compiled, afterStart, ms, rng);

            // Run the same sequence twice from the same starting state
            let s1 = afterStart;
            let s2 = afterStart;
            for (const ev of events) {
              s1 = stepGame(compiled, s1, ev);
              s2 = stepGame(compiled, s2, ev);
            }

            return normaliseState(s1) === normaliseState(s2);
          },
        ),
        { numRuns: 250 },
      );
    });
  }

  it('single-step replay: stepGame is a pure function (no hidden state mutation)', () => {
    const preset = STARTER_PRESETS[0]!;
    const compiled = compileGraph(preset);
    expect(isCompileError(compiled)).toBe(false);
    if (isCompileError(compiled)) return;

    fc.assert(
      fc.property(
        fc.integer({ min: preset.config.minPlayers, max: preset.config.maxPlayers }),
        fc.integer({ min: 1, max: 2_000_000 }),
        (playerCount, seed) => {
          const players = makePlayers(playerCount);
          const init = createInitialState(compiled, players, seed);
          const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };

          // Apply the same event twice to the same frozen state — results must match
          const r1 = stepGame(compiled, init, startEv);
          const r2 = stepGame(compiled, init, startEv);
          return normaliseState(r1) === normaliseState(r2);
        },
      ),
      { numRuns: 250 },
    );
  });
});
