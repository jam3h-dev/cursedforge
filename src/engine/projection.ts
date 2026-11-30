/**
 * src/engine/projection.ts
 * Per-player secret redactor — produces a `ClientRoomSnapshot` safe to send
 * over the wire for a specific viewer.
 *
 * FORBIDDEN: Math.random(), Date.now(), new Date(), setTimeout, fetch,
 *            global mutable singletons, in-place mutation of EngineState.
 *
 * Strict redaction invariants (enforced when state.phase !== 'finished'):
 *  - secretRole revealed only for the viewer's own player record.
 *  - Submissions sorted deterministically; submissionId is opaque ("sub-N").
 *  - revealedAuthorId is null until phase === 'finished'.
 *  - cursedPlayerIds is a plain string[] (never a Set on the wire).
 *  - canSubmit / canVote computed from viewer's eligibility.
 *  - promptText is the prompt text for prompt_phase nodes; null otherwise.
 */

import type { ClientRoomSnapshot } from '../shared/index.js';
import type { CompiledMachine } from './compiler.js';
import type { EngineState } from './reducer.js';
import { hashSeed } from './prng.js';

// ---------------------------------------------------------------------------
// projectClientSnapshot
// ---------------------------------------------------------------------------

export function projectClientSnapshot(
  compiled: CompiledMachine,
  state: EngineState,
  viewerPlayerId: string,
  roomCode = 'SOLO',
): ClientRoomSnapshot {
  const node = compiled.nodeMap.get(state.currentNodeId);
  const isFinished = state.phase === 'finished';

  // -------------------------------------------------------------------------
  // Players — redact secretRole for all non-viewer players until finished
  // -------------------------------------------------------------------------
  const players = state.players.map((p) => {
    const revealRole = p.id === viewerPlayerId || isFinished;
    return {
      id: p.id,
      name: p.name,
      isBot: p.isBot,
      botPersona: p.botPersona,
      secretRole: revealRole ? (p.secretRole ?? null) : null,
      isActive: p.isActive,
      isCursed: state.cursedPlayers.has(p.id),
    };
  });

  // -------------------------------------------------------------------------
  // Submissions — sort deterministically by hashSeed(state.seed, state.round, playerId)
  // so array order does not leak player index; opaque submissionId; revealedAuthorId
  // null until finished.
  // -------------------------------------------------------------------------
  const submissionEntries = [...state.submissions.entries()];
  submissionEntries.sort(([aId], [bId]) => {
    const ha = hashSeed(state.seed, state.round, aId);
    const hb = hashSeed(state.seed, state.round, bId);
    return ha < hb ? -1 : ha > hb ? 1 : 0;
  });

  const submissions = submissionEntries.map(([playerId, sub], index) => ({
    submissionId: `sub-${index}`,
    content: sub.content,
    revealedAuthorId: isFinished ? playerId : null,
  }));

  // -------------------------------------------------------------------------
  // Eligibility for viewer
  // -------------------------------------------------------------------------
  const viewerIsActive = state.players.some((p) => p.id === viewerPlayerId && p.isActive);
  const viewerIsCursed = state.cursedPlayers.has(viewerPlayerId);
  // Eligible = active + uncursed; or active if all are cursed
  const anyUncursedActive = state.players.some(
    (p) => p.isActive && !state.cursedPlayers.has(p.id),
  );
  const isViewerEligible = viewerIsActive && (!viewerIsCursed || !anyUncursedActive);

  const canSubmit =
    state.phase === 'active' &&
    node?.type === 'prompt_phase' &&
    isViewerEligible &&
    !state.submissions.has(viewerPlayerId);

  const canVote =
    state.phase === 'active' &&
    node?.type === 'vote_tally' &&
    isViewerEligible &&
    !state.votes.has(viewerPlayerId);

  // -------------------------------------------------------------------------
  // promptText — expose active prompt text for prompt_phase nodes
  // -------------------------------------------------------------------------
  const promptText = node?.type === 'prompt_phase' ? node.prompt : null;

  // -------------------------------------------------------------------------
  // Node metadata
  // -------------------------------------------------------------------------
  const currentNodeLabel = node?.label ?? state.currentNodeId;
  const currentNodeType = (node?.type ?? 'ritual_start') as ClientRoomSnapshot['currentNodeType'];

  return {
    roomCode,
    phase: state.phase,
    currentNodeId: state.currentNodeId,
    currentNodeLabel,
    currentNodeType,
    round: state.round,
    stepCount: state.stepCount,
    players,
    cursedPlayerIds: [...state.cursedPlayers],
    submissions,
    canSubmit,
    canVote,
    winnerGroup: state.winnerGroup,
    promptText,
  };
}
