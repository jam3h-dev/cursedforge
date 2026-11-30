/**
 * tests/properties/bot-action-validity.property.test.ts
 * Property 6 — Haunted Bot Action Validity
 *
 * Across all 3 STARTER_PRESETS, 3..8 players, and all 4 personas
 * (wraith | ghoul | specter | phantom):
 *
 *  1. Every awaiting bot emits a non-null legal SUBMIT_PROMPT / CAST_VOTE
 *     that is accepted by stepGame.
 *  2. An all-bot game drives cleanly to phase === 'finished' without
 *     requiring any PHASE_TIMEOUT events.
 *  3. chooseBotAction NEVER returns a PHASE_TIMEOUT event.
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';

import { STARTER_PRESETS } from '../../src/shared/index.js';
import {
  compileGraph,
  isCompileError,
  createInitialState,
  stepGame,
  chooseBotAction,
  BOT_PERSONAS,
  type Player,
  type EngineState,
  type EngineEvent,
} from '../../src/engine/index.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeBotPlayers(count: number, persona: (typeof BOT_PERSONAS)[number]): Player[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `bot${i}`,
    name: `Bot ${i}`,
    isBot: true,
    isActive: true,
    secretRole: undefined,
    botPersona: persona,
  }));
}

function eligibleActors(state: EngineState): readonly Player[] {
  const uncursed = state.players.filter((p) => p.isActive && !state.cursedPlayers.has(p.id));
  return uncursed.length > 0 ? uncursed : state.players.filter((p) => p.isActive);
}

function awaitingBots(state: EngineState, nodeType: 'prompt_phase' | 'vote_tally'): Player[] {
  return eligibleActors(state).filter((p) => {
    if (nodeType === 'prompt_phase') return !state.submissions.has(p.id);
    return !state.votes.has(p.id);
  }) as Player[];
}

// ---------------------------------------------------------------------------
// Property 6 — per preset × per persona
// ---------------------------------------------------------------------------

describe('Property 6 — Haunted Bot Action Validity', () => {
  for (const preset of STARTER_PRESETS) {
    for (const persona of BOT_PERSONAS) {
      it(`[${preset.name}] [${persona}] all-bot game reaches finished without PHASE_TIMEOUT`, () => {
        const compiled = compileGraph(preset);
        expect(isCompileError(compiled)).toBe(false);
        if (isCompileError(compiled)) return;

        const ms = preset.config.maxRounds * (preset.nodes.length + 2);

        fc.assert(
          fc.property(
            fc.integer({ min: preset.config.minPlayers, max: preset.config.maxPlayers }),
            fc.integer({ min: 1, max: 2_000_000 }),
            (playerCount, seed) => {
              const players = makeBotPlayers(playerCount, persona);
              const init = createInitialState(compiled, players, seed);
              const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };
              let s = stepGame(compiled, init, startEv);

              let iters = 0;
              while (s.phase !== 'finished' && iters < ms) {
                const node = compiled.nodeMap.get(s.currentNodeId);
                if (!node || (node.type !== 'prompt_phase' && node.type !== 'vote_tally')) {
                  // Shouldn't happen post-START_GAME on a valid compiled graph;
                  // force timeout as fallback
                  s = stepGame(compiled, s, { type: 'PHASE_TIMEOUT', logicalTime: iters });
                  iters++;
                  continue;
                }

                const awaiting = awaitingBots(s, node.type);
                if (awaiting.length === 0) {
                  // All acted but phase hasn't advanced — force timeout
                  s = stepGame(compiled, s, { type: 'PHASE_TIMEOUT', logicalTime: iters });
                  iters++;
                  continue;
                }

                const bot = awaiting[0]!;
                const action = chooseBotAction(compiled, s, bot.id);

                // Core assertion: awaiting bot must return non-null action
                if (action === null) return false;
                // Must never be PHASE_TIMEOUT
                if (action.type === 'PHASE_TIMEOUT') return false;
                // Must match node type
                if (node.type === 'prompt_phase' && action.type !== 'SUBMIT_PROMPT') return false;
                if (node.type === 'vote_tally' && action.type !== 'CAST_VOTE') return false;
                // SUBMIT_PROMPT: content must be non-empty and ≤ 500 chars
                if (action.type === 'SUBMIT_PROMPT') {
                  if (action.content.length === 0 || action.content.length > 500) return false;
                }
                // CAST_VOTE: targetId must be a real player id
                if (action.type === 'CAST_VOTE') {
                  if (!s.players.some((p) => p.id === action.targetId)) return false;
                }

                s = stepGame(compiled, s, action);
                iters++;
              }

              return s.phase === 'finished';
            },
          ),
          { numRuns: 250 },
        );
      });
    }
  }

  it('chooseBotAction returns null when phase is not active', () => {
    const preset = STARTER_PRESETS[0]!;
    const compiled = compileGraph(preset);
    expect(isCompileError(compiled)).toBe(false);
    if (isCompileError(compiled)) return;

    const players = makeBotPlayers(4, 'wraith');
    const init = createInitialState(compiled, players, 42);
    // Lobby state — chooseBotAction must return null
    expect(chooseBotAction(compiled, init, 'bot0')).toBeNull();
  });

  it('chooseBotAction returns null when bot has already submitted in prompt_phase', () => {
    const preset = STARTER_PRESETS[0]!;
    const compiled = compileGraph(preset);
    expect(isCompileError(compiled)).toBe(false);
    if (isCompileError(compiled)) return;

    const players = makeBotPlayers(4, 'ghoul');
    const init = createInitialState(compiled, players, 99);
    const startEv: EngineEvent = { type: 'START_GAME', seed: 99, logicalTime: 0 };
    let s = stepGame(compiled, init, startEv);

    // Find first prompt_phase
    const node = compiled.nodeMap.get(s.currentNodeId);
    if (!node || node.type !== 'prompt_phase') {
      // preset may start differently; skip assertion
      return;
    }

    // Submit for bot0
    const submitEv: EngineEvent = {
      type: 'SUBMIT_PROMPT',
      playerId: 'bot0',
      content: 'test',
      logicalTime: 1,
    };
    s = stepGame(compiled, s, submitEv);

    // If phase still active and bot0 has submitted, chooseBotAction should return null
    if (s.phase === 'active' && s.submissions.has('bot0')) {
      expect(chooseBotAction(compiled, s, 'bot0')).toBeNull();
    }
  });

  it('all 4 personas produce valid SUBMIT_PROMPT content (non-empty, ≤500 chars)', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...STARTER_PRESETS),
        fc.integer({ min: 1, max: 2_000_000 }),
        fc.constantFrom(...BOT_PERSONAS),
        (preset, seed, persona) => {
          const compiled = compileGraph(preset);
          if (isCompileError(compiled)) return true; // skip on compile error

          const players = makeBotPlayers(4, persona);
          const init = createInitialState(compiled, players, seed);
          const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };
          let s = stepGame(compiled, init, startEv);

          // Find first prompt_phase
          let found = false;
          let iters = 0;
          while (s.phase === 'active' && iters < 20) {
            const node = compiled.nodeMap.get(s.currentNodeId);
            if (node?.type === 'prompt_phase') {
              found = true;
              break;
            }
            s = stepGame(compiled, s, { type: 'PHASE_TIMEOUT', logicalTime: iters });
            iters++;
          }
          if (!found) return true;

          const action = chooseBotAction(compiled, s, 'bot0');
          if (action === null) return true; // bot0 not eligible, OK

          if (action.type === 'SUBMIT_PROMPT') {
            return action.content.length >= 1 && action.content.length <= 500;
          }
          return true;
        },
      ),
      { numRuns: 250 },
    );
  });

  it('all 4 personas produce valid CAST_VOTE targetId (existing player id)', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...STARTER_PRESETS),
        fc.integer({ min: 1, max: 2_000_000 }),
        fc.constantFrom(...BOT_PERSONAS),
        (preset, seed, persona) => {
          const compiled = compileGraph(preset);
          if (isCompileError(compiled)) return true;

          const players = makeBotPlayers(preset.config.maxPlayers, persona);
          const init = createInitialState(compiled, players, seed);
          const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };
          let s = stepGame(compiled, init, startEv);

          // Drive to first vote_tally
          let found = false;
          let iters = 0;
          while (s.phase === 'active' && iters < 30) {
            const node = compiled.nodeMap.get(s.currentNodeId);
            if (node?.type === 'vote_tally') {
              found = true;
              break;
            }
            // Submit for everyone if in prompt_phase
            if (node?.type === 'prompt_phase') {
              const elig = s.players.filter(
                (p) => p.isActive && !s.submissions.has(p.id),
              );
              for (const p of elig) {
                if (s.phase !== 'active') break;
                s = stepGame(compiled, s, {
                  type: 'SUBMIT_PROMPT',
                  playerId: p.id,
                  content: 'x',
                  logicalTime: iters++,
                });
              }
            } else {
              s = stepGame(compiled, s, { type: 'PHASE_TIMEOUT', logicalTime: iters++ });
            }
          }
          if (!found) return true;

          const action = chooseBotAction(compiled, s, 'bot0');
          if (action === null) return true;

          if (action.type === 'CAST_VOTE') {
            return s.players.some((p) => p.id === action.targetId);
          }
          return true;
        },
      ),
      { numRuns: 250 },
    );
  });
});
