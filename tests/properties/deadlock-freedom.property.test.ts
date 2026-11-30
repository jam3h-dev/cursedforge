/**
 * tests/properties/deadlock-freedom.property.test.ts
 * Property 3 — Deadlock Freedom Under Total Player Inactivity
 *
 * For any compiled graph and player count (3..8), feeding exclusively
 * PHASE_TIMEOUT events from START_GAME advances monotonically without
 * throwing and terminates cleanly at a verdict_end node.
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';

import { STARTER_PRESETS } from '../../src/shared/index.js';
import {
  compileGraph,
  isCompileError,
  createInitialState,
  stepGame,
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

// ---------------------------------------------------------------------------
// Property 3 — per preset
// ---------------------------------------------------------------------------

describe('Property 3 — Deadlock Freedom Under Total Player Inactivity', () => {
  for (const preset of STARTER_PRESETS) {
    it(`[${preset.name}] PHASE_TIMEOUT stream terminates at verdict_end`, () => {
      const compiled = compileGraph(preset);
      expect(isCompileError(compiled)).toBe(false);
      if (isCompileError(compiled)) return;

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
            let prevStepCount = s.stepCount;
            let iters = 0;

            while (s.phase !== 'finished' && iters <= cap) {
              const ev: EngineEvent = { type: 'PHASE_TIMEOUT', logicalTime: iters };
              s = stepGame(compiled, s, ev);

              // Monotonic progress: stepCount must not decrease
              if (s.phase !== 'finished' && s.stepCount < prevStepCount) {
                return false;
              }
              prevStepCount = s.stepCount;
              iters++;
            }

            return s.phase === 'finished';
          },
        ),
        { numRuns: 250 },
      );
    });
  }

  it('terminal state is idempotent under further PHASE_TIMEOUT events', () => {
    const preset = STARTER_PRESETS[0]!;
    const compiled = compileGraph(preset);
    expect(isCompileError(compiled)).toBe(false);
    if (isCompileError(compiled)) return;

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
          let iters = 0;
          while (s.phase !== 'finished' && iters <= cap) {
            s = stepGame(compiled, s, { type: 'PHASE_TIMEOUT', logicalTime: iters++ });
          }

          if (s.phase !== 'finished') return false;

          // Apply more timeouts — state must remain identical (idempotent)
          const snapshot = JSON.stringify({
            phase: s.phase,
            currentNodeId: s.currentNodeId,
            round: s.round,
            winnerGroup: s.winnerGroup,
          });

          for (let extra = 0; extra < 5; extra++) {
            s = stepGame(compiled, s, { type: 'PHASE_TIMEOUT', logicalTime: 1000 + extra });
          }

          const after = JSON.stringify({
            phase: s.phase,
            currentNodeId: s.currentNodeId,
            round: s.round,
            winnerGroup: s.winnerGroup,
          });

          return snapshot === after;
        },
      ),
      { numRuns: 250 },
    );
  });

  it('winnerGroup is always set when phase === finished', () => {
    const preset = STARTER_PRESETS[1]!; // Hexed Bluff
    const compiled = compileGraph(preset);
    expect(isCompileError(compiled)).toBe(false);
    if (isCompileError(compiled)) return;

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
          let iters = 0;
          while (s.phase !== 'finished' && iters <= cap) {
            s = stepGame(compiled, s, { type: 'PHASE_TIMEOUT', logicalTime: iters++ });
          }

          if (s.phase !== 'finished') return false;
          return s.winnerGroup !== null;
        },
      ),
      { numRuns: 250 },
    );
  });
});
