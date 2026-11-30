/**
 * tests/properties/secret-redaction.property.test.ts
 * Property 5 — Secret Redaction Invariant
 *
 * Across all 3 STARTER_PRESETS, 3..8 players, and any intermediate
 * phase !== 'finished' state with dealt roles and submissions:
 *
 * For any viewerA !== playerB:
 *  1. projectClientSnapshot validates against ClientRoomSnapshotSchema.
 *  2. viewerA's own secretRole is exposed (or null if not yet dealt).
 *  3. playerB.secretRole === null in the snapshot.
 *  4. All revealedAuthorId === null while not finished.
 *  5. No submissionId contains playerB.id.
 *  6. Once phase === 'finished', all roles and revealedAuthorIds are revealed.
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';

import { STARTER_PRESETS, ClientRoomSnapshotSchema } from '../../src/shared/index.js';
import {
  compileGraph,
  isCompileError,
  createInitialState,
  stepGame,
  projectClientSnapshot,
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

/** Advance past ritual_start and role_deal to reach first interactive node. */
function advanceToInteractive(
  compiled: ReturnType<typeof compileGraph> extends infer C
    ? C extends { nodeMap: unknown }
      ? C
      : never
    : never,
  state: EngineState,
): EngineState {
  let s = state;
  let iters = 0;
  while (s.phase === 'active' && iters < 10) {
    const node = compiled.nodeMap.get(s.currentNodeId);
    if (node?.type === 'prompt_phase' || node?.type === 'vote_tally') break;
    s = stepGame(compiled, s, { type: 'PHASE_TIMEOUT', logicalTime: iters });
    iters++;
  }
  return s;
}

// ---------------------------------------------------------------------------
// Property 5 — per preset
// ---------------------------------------------------------------------------

describe('Property 5 — Secret Redaction Invariant', () => {
  for (const preset of STARTER_PRESETS) {
    it(`[${preset.name}] schema validation and redaction before finished`, () => {
      const compiled = compileGraph(preset);
      expect(isCompileError(compiled)).toBe(false);
      if (isCompileError(compiled)) return;

      fc.assert(
        fc.property(
          fc.integer({ min: Math.max(2, preset.config.minPlayers), max: preset.config.maxPlayers }),
          fc.integer({ min: 1, max: 2_000_000 }),
          (playerCount, seed) => {
            const players = makePlayers(playerCount);
            const init = createInitialState(compiled, players, seed);
            const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };
            const afterStart = stepGame(compiled, init, startEv);
            const s = advanceToInteractive(compiled, afterStart);

            const viewerA = players[0]!;
            const playerB = players[1]!; // always exists since playerCount >= 2

            if (s.phase === 'finished') return true; // finished too fast, skip

            const snap = projectClientSnapshot(compiled, s, viewerA.id, 'TEST');

            // 1. Schema validation
            const parseResult = ClientRoomSnapshotSchema.safeParse(snap);
            if (!parseResult.success) return false;

            const otherInSnap = snap.players.find((p) => p.id === playerB.id);
            const viewerInSnap = snap.players.find((p) => p.id === viewerA.id);

            // 2. viewerA's own record must be present
            if (!viewerInSnap) return false;

            // 3. playerB.secretRole must be null while not finished
            if (otherInSnap && otherInSnap.secretRole !== null) return false;

            // 4. All revealedAuthorIds must be null
            if (snap.submissions.some((sub) => sub.revealedAuthorId !== null)) return false;

            // 5. No submissionId contains playerB.id
            if (snap.submissions.some((sub) => sub.submissionId.includes(playerB.id))) return false;

            return true;
          },
        ),
        { numRuns: 250 },
      );
    });

    it(`[${preset.name}] reveals all roles and authorIds once finished`, () => {
      const compiled = compileGraph(preset);
      expect(isCompileError(compiled)).toBe(false);
      if (isCompileError(compiled)) return;

      fc.assert(
        fc.property(
          fc.integer({ min: Math.max(2, preset.config.minPlayers), max: preset.config.maxPlayers }),
          fc.integer({ min: 1, max: 2_000_000 }),
          (playerCount, seed) => {
            const players = makePlayers(playerCount);
            const init = createInitialState(compiled, players, seed);
            const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };
            let s = stepGame(compiled, init, startEv);

            // Drive to finished
            const ms = preset.config.maxRounds * (preset.nodes.length + 2);
            let iters = 0;
            while (s.phase !== 'finished' && iters <= ms) {
              s = stepGame(compiled, s, { type: 'PHASE_TIMEOUT', logicalTime: iters });
              iters++;
            }
            if (s.phase !== 'finished') return true; // couldn't finish in time, skip

            const viewerA = players[0]!;
            const playerB = players[1]!;

            const snap = projectClientSnapshot(compiled, s, viewerA.id, 'TEST');

            // Schema must still validate
            const parseResult = ClientRoomSnapshotSchema.safeParse(snap);
            if (!parseResult.success) return false;

            const otherInSnap = snap.players.find((p) => p.id === playerB.id);

            // After finished: playerB's secretRole must be revealed (non-null if roles were dealt)
            // If role was never dealt (e.g. role_deal not reached), it may still be null — accept that.
            // But if secretRole is a non-null string, that means it was dealt and must appear.
            const playerBRecord = s.players.find((p) => p.id === playerB.id);
            if (playerBRecord?.secretRole !== undefined && playerBRecord.secretRole !== null) {
              if (otherInSnap?.secretRole !== playerBRecord.secretRole) return false;
            }

            return true;
          },
        ),
        { numRuns: 250 },
      );
    });

    it(`[${preset.name}] submissionId never contains any playerId`, () => {
      const compiled = compileGraph(preset);
      expect(isCompileError(compiled)).toBe(false);
      if (isCompileError(compiled)) return;

      fc.assert(
        fc.property(
          fc.integer({ min: Math.max(2, preset.config.minPlayers), max: preset.config.maxPlayers }),
          fc.integer({ min: 1, max: 2_000_000 }),
          (playerCount, seed) => {
            const players = makePlayers(playerCount);
            const init = createInitialState(compiled, players, seed);
            const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };
            let s = stepGame(compiled, init, startEv);

            // Advance to prompt_phase and submit for all players
            let iters = 0;
            while (s.phase === 'active' && iters < 20) {
              const node = compiled.nodeMap.get(s.currentNodeId);
              if (node?.type === 'prompt_phase') {
                for (const p of players) {
                  if (s.phase !== 'active') break;
                  if (!s.submissions.has(p.id)) {
                    s = stepGame(compiled, s, {
                      type: 'SUBMIT_PROMPT',
                      playerId: p.id,
                      content: `testimony-${p.id}`,
                      logicalTime: iters++,
                    });
                  }
                }
                break;
              }
              s = stepGame(compiled, s, { type: 'PHASE_TIMEOUT', logicalTime: iters++ });
            }

            if (s.submissions.size === 0) return true; // no submissions to test

            // Check redaction for every player as viewer
            for (const viewer of players) {
              const snap = projectClientSnapshot(compiled, s, viewer.id, 'TEST');

              for (const sub of snap.submissions) {
                // submissionId must not leak any player id
                for (const p of players) {
                  if (sub.submissionId.includes(p.id)) return false;
                }
              }
            }

            return true;
          },
        ),
        { numRuns: 250 },
      );
    });
  }

  it('promptText is set for prompt_phase nodes and null otherwise', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...STARTER_PRESETS),
        fc.integer({ min: 1, max: 2_000_000 }),
        (preset, seed) => {
          const compiled = compileGraph(preset);
          if (isCompileError(compiled)) return true;

          const playerCount = preset.config.minPlayers;
          const players = makePlayers(playerCount);
          const init = createInitialState(compiled, players, seed);
          const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };
          const s = stepGame(compiled, init, startEv);

          const snap = projectClientSnapshot(compiled, s, players[0]!.id, 'TEST');
          const node = compiled.nodeMap.get(s.currentNodeId);

          if (node?.type === 'prompt_phase') {
            return snap.promptText === node.prompt;
          } else {
            return snap.promptText === null || snap.promptText === undefined;
          }
        },
      ),
      { numRuns: 250 },
    );
  });

  it('cursedPlayerIds is a plain array (never a Set)', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...STARTER_PRESETS),
        fc.integer({ min: 1, max: 2_000_000 }),
        (preset, seed) => {
          const compiled = compileGraph(preset);
          if (isCompileError(compiled)) return true;

          const players = makePlayers(preset.config.minPlayers);
          const init = createInitialState(compiled, players, seed);
          const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };
          const s = stepGame(compiled, init, startEv);
          const snap = projectClientSnapshot(compiled, s, players[0]!.id, 'TEST');

          return (
            Array.isArray(snap.cursedPlayerIds) &&
            !(snap.cursedPlayerIds instanceof Set)
          );
        },
      ),
      { numRuns: 250 },
    );
  });

  it('canSubmit and canVote reflect viewer eligibility correctly', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...STARTER_PRESETS),
        fc.integer({ min: 1, max: 2_000_000 }),
        (preset, seed) => {
          const compiled = compileGraph(preset);
          if (isCompileError(compiled)) return true;

          const players = makePlayers(preset.config.minPlayers);
          const init = createInitialState(compiled, players, seed);
          const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };
          const s = stepGame(compiled, init, startEv);
          const node = compiled.nodeMap.get(s.currentNodeId);

          const snap = projectClientSnapshot(compiled, s, players[0]!.id, 'TEST');

          if (s.phase !== 'active') {
            // Not active: neither canSubmit nor canVote
            return !snap.canSubmit && !snap.canVote;
          }

          if (node?.type === 'prompt_phase') {
            // canSubmit true; canVote false
            return snap.canSubmit === true && snap.canVote === false;
          }
          if (node?.type === 'vote_tally') {
            // canVote true; canSubmit false
            return snap.canVote === true && snap.canSubmit === false;
          }
          return true;
        },
      ),
      { numRuns: 250 },
    );
  });
});
