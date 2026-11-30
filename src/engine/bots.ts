/**
 * src/engine/bots.ts
 * Deterministic Haunted AI Bot personas for CursedForge.
 *
 * FORBIDDEN: Math.random(), Date.now(), new Date(), setTimeout, fetch,
 *            global mutable singletons, in-place mutation of EngineState.
 *
 * All randomness flows from mulberry32(hashSeed(state.seed, botId, state.round, state.stepCount)).
 */

import type { CompiledMachine } from './compiler.js';
import type { EngineState, EngineEvent, Player } from './reducer.js';
import { mulberry32, hashSeed, pickOne } from './prng.js';

// ---------------------------------------------------------------------------
// BOT_PERSONAS — canonical ordered tuple
// ---------------------------------------------------------------------------

export const BOT_PERSONAS = ['wraith', 'ghoul', 'specter', 'phantom'] as const;
export type BotPersona = (typeof BOT_PERSONAS)[number];

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/** Active players excluding cursed ones; falls back to all active if all are cursed. */
function eligibleActors(state: EngineState): readonly Player[] {
  const uncursed = state.players.filter((p) => p.isActive && !state.cursedPlayers.has(p.id));
  return uncursed.length > 0 ? uncursed : state.players.filter((p) => p.isActive);
}

/** Eligible rivals of `botId` (eligible actors excluding the bot itself). */
function eligibleRivals(state: EngineState, botId: string): readonly Player[] {
  return eligibleActors(state).filter((p) => p.id !== botId);
}

// ---------------------------------------------------------------------------
// Persona submission templates
// ---------------------------------------------------------------------------

const WRAITH_PROMPTS = [
  'The shadows name you as the guilty one — do not deny it.',
  'I sense deception emanating from across the circle.',
  'Your hesitation betrays you. The spirits have spoken.',
  'Every word you utter reeks of a cursed soul.',
  'The séance reveals your treachery in vivid crimson.',
  'None can hide from the Wraith\'s accusation.',
  'Your aura is tainted. I saw what you did last round.',
] as const;

const GHOUL_PROMPTS = [
  '...the crypt hides nothing from me.',
  '...I merely observe from the shadows.',
  '...perhaps the answer lies elsewhere.',
  '...the mist obscures all, as it should.',
  '...I say nothing of consequence.',
  '...the grave keeps its secrets tonight.',
  '...murmurs fade before they reach me.',
] as const;

const SPECTER_PROMPTS = [
  `Analysing round patterns — the evidence converges on one suspect.`,
  'Strategic observation: submission lengths reveal hidden motives.',
  'Cross-referencing prior votes against current behaviour.',
  'The statistical anomaly points to a single actor this round.',
  'Deductive reasoning eliminates all but the most likely culprit.',
  'Round data confirms my prior hypothesis. Watch carefully.',
  'Pattern analysis complete. The verdict is mathematically clear.',
] as const;

const PHANTOM_PROMPTS = [
  'The moon wears a boot on Tuesdays — CLEARLY it is the cheese!',
  'Reverse the polarity of the cursed flotsam! Obvious!',
  'I consulted my raven. She said "squawk." Case closed.',
  'The cauldron overflows with misdirection and also soup.',
  'Eleven ghosts can\'t all be wrong about the number nine.',
  'By the ancient law of "I saw it in a dream," I accuse everyone.',
  'The vibe is off. The energy speaks. The crystals confirm.',
] as const;

// ---------------------------------------------------------------------------
// Per-persona vote logic
// ---------------------------------------------------------------------------

function wraithVote(
  state: EngineState,
  botId: string,
  rng: () => number,
): string {
  const rivals = eligibleRivals(state, botId);
  if (rivals.length === 0) return botId;

  // Prefer human (non-bot) uncursed targets first
  const humans = rivals.filter((p) => !p.isBot && !state.cursedPlayers.has(p.id));
  const pool = humans.length > 0 ? humans : rivals;
  return (pickOne(pool, rng) ?? rivals[0]!).id;
}

function ghoulVote(
  state: EngineState,
  botId: string,
  rng: () => number,
): string {
  // Bandwagon onto whoever already has the most votes
  if (state.votes.size > 0) {
    const tally = new Map<string, number>();
    for (const targetId of state.votes.values()) {
      tally.set(targetId, (tally.get(targetId) ?? 0) + 1);
    }
    const maxCount = Math.max(...tally.values());
    const leaders = [...tally.entries()]
      .filter(([, v]) => v === maxCount)
      .map(([k]) => k)
      .filter((id) => state.players.some((p) => p.id === id)); // must be a valid player
    if (leaders.length > 0) {
      return pickOne(leaders, rng) ?? leaders[0]!;
    }
  }
  // No votes yet — passive self-deflection
  return botId;
}

function specterVote(
  state: EngineState,
  botId: string,
  rng: () => number,
): string {
  const rivals = eligibleRivals(state, botId);
  if (rivals.length === 0) return botId;

  // Target rivals who submitted short/evasive text (content length < 40 chars)
  // as a heuristic for "evasive". Fall back to rng spread across rivals.
  const evasive = rivals.filter((p) => {
    const sub = state.submissions.get(p.id);
    return sub !== undefined && sub.content.trim().length < 40;
  });
  const pool = evasive.length > 0 ? evasive : rivals;
  return (pickOne(pool, rng) ?? rivals[0]!).id;
}

function phantomVote(
  state: EngineState,
  botId: string,
  rng: () => number,
): string {
  // Uniformly random across all eligible rivals (or self if alone)
  const rivals = eligibleRivals(state, botId);
  if (rivals.length === 0) return botId;
  return (pickOne(rivals, rng) ?? rivals[0]!).id;
}

// ---------------------------------------------------------------------------
// chooseBotAction — main export
// ---------------------------------------------------------------------------

/**
 * Returns a legal `SUBMIT_PROMPT` or `CAST_VOTE` event for a bot player, or
 * `null` if the bot is not eligible to act right now.
 *
 * Null conditions:
 *  - `state.phase !== 'active'`
 *  - `botId` is not in `eligibleActors(state)`
 *  - bot has already acted this phase (`submissions` or `votes` already has botId)
 *
 * NEVER emits `PHASE_TIMEOUT` — that is reserved for the room server's alarm handler.
 */
export function chooseBotAction(
  compiled: CompiledMachine,
  state: EngineState,
  botId: string,
): EngineEvent | null {
  // Guard 1: only act in active phases
  if (state.phase !== 'active') return null;

  const node = compiled.nodeMap.get(state.currentNodeId);
  if (!node) return null;
  if (node.type !== 'prompt_phase' && node.type !== 'vote_tally') return null;

  // Guard 2: botId must be an eligible actor
  const eligible = eligibleActors(state);
  const isEligible = eligible.some((p) => p.id === botId);
  if (!isEligible) return null;

  // Guard 3: bot must not have already acted this phase
  if (node.type === 'prompt_phase' && state.submissions.has(botId)) return null;
  if (node.type === 'vote_tally' && state.votes.has(botId)) return null;

  // Determine persona from the player record (default to phantom)
  const botPlayer = state.players.find((p) => p.id === botId);
  const persona: BotPersona =
    botPlayer?.botPersona !== undefined &&
    (BOT_PERSONAS as readonly string[]).includes(botPlayer.botPersona)
      ? (botPlayer.botPersona as BotPersona)
      : 'phantom';

  // Derive deterministic per-action seed
  const seed = hashSeed(state.seed, botId, state.round, state.stepCount);
  const rng = mulberry32(seed);
  const logicalTime = state.logicalTime + 1;

  // ---------------------------------------------------------------------------
  // prompt_phase — emit SUBMIT_PROMPT
  // ---------------------------------------------------------------------------
  if (node.type === 'prompt_phase') {
    let content: string;

    switch (persona) {
      case 'wraith': {
        content = pickOne(WRAITH_PROMPTS, rng) ?? WRAITH_PROMPTS[0];
        break;
      }
      case 'ghoul': {
        content = pickOne(GHOUL_PROMPTS, rng) ?? GHOUL_PROMPTS[0];
        break;
      }
      case 'specter': {
        const base = pickOne(SPECTER_PROMPTS, rng) ?? SPECTER_PROMPTS[0];
        content = `[Round ${state.round}] ${base}`;
        break;
      }
      case 'phantom': {
        content = pickOne(PHANTOM_PROMPTS, rng) ?? PHANTOM_PROMPTS[0];
        break;
      }
    }

    // Safety: content must be non-empty string, 1–500 chars
    if (content.length === 0) content = '...';
    if (content.length > 500) content = content.slice(0, 500);

    return {
      type: 'SUBMIT_PROMPT',
      playerId: botId,
      content,
      logicalTime,
    };
  }

  // ---------------------------------------------------------------------------
  // vote_tally — emit CAST_VOTE
  // ---------------------------------------------------------------------------
  let targetId: string;

  switch (persona) {
    case 'wraith':
      targetId = wraithVote(state, botId, rng);
      break;
    case 'ghoul':
      targetId = ghoulVote(state, botId, rng);
      break;
    case 'specter':
      targetId = specterVote(state, botId, rng);
      break;
    case 'phantom':
      targetId = phantomVote(state, botId, rng);
      break;
  }

  // Safety: targetId must reference an existing player
  if (!state.players.some((p) => p.id === targetId)) {
    // Fall back to first eligible rival or self
    const rivals = eligibleRivals(state, botId);
    targetId = rivals.length > 0 ? rivals[0]!.id : botId;
  }

  return {
    type: 'CAST_VOTE',
    playerId: botId,
    targetId,
    logicalTime,
  };
}
