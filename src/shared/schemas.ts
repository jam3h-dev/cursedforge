/**
 * src/shared/schemas.ts
 * Zod v4 schemas + inferred TypeScript types for CursedForge.
 * Layer firewall: import ONLY from 'zod' — zero DOM, React, or Cloudflare.
 */

import { z } from 'zod';

// ---------------------------------------------------------------------------
// Primitive enums
// ---------------------------------------------------------------------------

export const AfkPolicySchema = z.enum(['auto_random', 'auto_abstain']);
export type AfkPolicy = z.infer<typeof AfkPolicySchema>;

export const TieResolutionSchema = z.enum([
  'no_elimination',
  'seeded_random',
  'curse_all',
]);
export type TieResolution = z.infer<typeof TieResolutionSchema>;

export const CurseConditionSchema = z.enum([
  'cursed_majority',
  'cursed_any',
  'cursed_none',
  'round_gte_max',
  'alive_lte_two',
]);
export type CurseCondition = z.infer<typeof CurseConditionSchema>;

export const WinConditionSchema = z.enum([
  'cursed_win',
  'innocent_win',
  'highest_score',
  'chaos_draw',
]);
export type WinCondition = z.infer<typeof WinConditionSchema>;

export const BotPersonaSchema = z.enum([
  'wraith',
  'ghoul',
  'specter',
  'phantom',
]);
export type BotPersona = z.infer<typeof BotPersonaSchema>;

// ---------------------------------------------------------------------------
// Canvas position (required by @xyflow/react v13)
// ---------------------------------------------------------------------------

export const PositionSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});
export type Position = z.infer<typeof PositionSchema>;

// ---------------------------------------------------------------------------
// RuleNode — discriminated union of exactly 6 canonical node types
// ---------------------------------------------------------------------------

const NodeBaseSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  position: PositionSchema,
});

export const RitualStartNodeSchema = NodeBaseSchema.extend({
  type: z.literal('ritual_start'),
});

export const RoleDealNodeSchema = NodeBaseSchema.extend({
  type: z.literal('role_deal'),
  roles: z.array(z.string().min(1)).min(1),
  secretPrompt: z.string().min(1).optional(),
});

export const PromptPhaseNodeSchema = NodeBaseSchema.extend({
  type: z.literal('prompt_phase'),
  prompt: z.string().min(1),
  timeoutSec: z.number().int().min(5).max(120),
  afkPolicy: AfkPolicySchema,
  advancesRound: z.boolean().default(true),
});

export const VoteTallyNodeSchema = NodeBaseSchema.extend({
  type: z.literal('vote_tally'),
  tieResolution: TieResolutionSchema,
  timeoutSec: z.number().int().min(5).max(120),
  afkPolicy: AfkPolicySchema,
  advancesRound: z.boolean().default(false),
});

export const CurseGateNodeSchema = NodeBaseSchema.extend({
  type: z.literal('curse_gate'),
  condition: CurseConditionSchema,
});

export const VerdictEndNodeSchema = NodeBaseSchema.extend({
  type: z.literal('verdict_end'),
  winCondition: WinConditionSchema,
});

export const RuleNodeSchema = z.discriminatedUnion('type', [
  RitualStartNodeSchema,
  RoleDealNodeSchema,
  PromptPhaseNodeSchema,
  VoteTallyNodeSchema,
  CurseGateNodeSchema,
  VerdictEndNodeSchema,
]);
export type RuleNode = z.infer<typeof RuleNodeSchema>;

// Individual node types for narrowing
export type RitualStartNode = z.infer<typeof RitualStartNodeSchema>;
export type RoleDealNode = z.infer<typeof RoleDealNodeSchema>;
export type PromptPhaseNode = z.infer<typeof PromptPhaseNodeSchema>;
export type VoteTallyNode = z.infer<typeof VoteTallyNodeSchema>;
export type CurseGateNode = z.infer<typeof CurseGateNodeSchema>;
export type VerdictEndNode = z.infer<typeof VerdictEndNodeSchema>;

// ---------------------------------------------------------------------------
// RuleEdge
// ---------------------------------------------------------------------------

export const RuleEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  label: z.enum(['pass', 'fail']).optional(),
});
export type RuleEdge = z.infer<typeof RuleEdgeSchema>;

// ---------------------------------------------------------------------------
// RuleGraphConfig
// ---------------------------------------------------------------------------

export const RuleGraphConfigSchema = z
  .object({
    minPlayers: z.number().int().min(3).max(8),
    maxPlayers: z.number().int().min(3).max(8),
    maxRounds: z.number().int().min(1).max(20),
  })
  .refine((c) => c.minPlayers <= c.maxPlayers, {
    error: 'minPlayers must be <= maxPlayers',
  });
export type RuleGraphConfig = z.infer<typeof RuleGraphConfigSchema>;

// ---------------------------------------------------------------------------
// RuleGraph — with cross-field referential integrity
// ---------------------------------------------------------------------------

export const RuleGraphSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    tagline: z.string().min(1),
    nodes: z.array(RuleNodeSchema).min(2),
    edges: z.array(RuleEdgeSchema).min(1),
    config: RuleGraphConfigSchema,
  })
  .refine(
    (g) => {
      const ids = g.nodes.map((n) => n.id);
      return ids.length === new Set(ids).size;
    },
    { error: 'All node ids must be unique' },
  )
  .refine(
    (g) => {
      const ids = g.edges.map((e) => e.id);
      return ids.length === new Set(ids).size;
    },
    { error: 'All edge ids must be unique' },
  )
  .refine(
    (g) => {
      const nodeIds = new Set(g.nodes.map((n) => n.id));
      return g.edges.every((e) => nodeIds.has(e.source) && nodeIds.has(e.target));
    },
    { error: 'Every edge source and target must reference an existing node id' },
  );
export type RuleGraph = z.infer<typeof RuleGraphSchema>;

// ---------------------------------------------------------------------------
// Wire-safe types — no Set/Map; safe for JSON serialisation over WebSocket
// ---------------------------------------------------------------------------

/** Player view sent over the wire. secretRole is omitted for other players. */
export const WirePlayerSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  isBot: z.boolean(),
  botPersona: BotPersonaSchema.optional(),
  /** Null when this is NOT the receiving player (redacted by server). */
  secretRole: z.string().nullable(),
  isActive: z.boolean(),
  isCursed: z.boolean(),
});
export type WirePlayer = z.infer<typeof WirePlayerSchema>;

/** Submission as seen by a player (author hidden until verdict_end). */
export const WireSubmissionSchema = z.object({
  submissionId: z.string().min(1),
  content: z.string(),
  /** Null until phase === 'finished' */
  revealedAuthorId: z.string().nullable(),
});
export type WireSubmission = z.infer<typeof WireSubmissionSchema>;

/** Full snapshot sent to each individual client after redaction. */
export const ClientRoomSnapshotSchema = z.object({
  roomCode: z.string().length(4),
  phase: z.enum(['lobby', 'active', 'finished']),
  currentNodeId: z.string(),
  currentNodeLabel: z.string(),
  currentNodeType: z.enum([
    'ritual_start',
    'role_deal',
    'prompt_phase',
    'vote_tally',
    'curse_gate',
    'verdict_end',
  ]),
  round: z.number().int().min(0),
  stepCount: z.number().int().min(0),
  players: z.array(WirePlayerSchema),
  /** Array of cursed player ids — NEVER Set on the wire. */
  cursedPlayerIds: z.array(z.string()),
  submissions: z.array(WireSubmissionSchema),
  canSubmit: z.boolean(),
  canVote: z.boolean(),
  winnerGroup: z.string().nullable(),
  /**
   * Active prompt text for `prompt_phase` nodes.
   * Lets joining clients render the current prompt directly from the snapshot
   * without needing the full RuleGraph. Null for all other node types.
   */
  promptText: z.string().nullable().optional(),
  /**
   * Unix timestamp (ms) when the current phase expires.
   * Null means no deadline (e.g. lobby, finished, or bot-only phase).
   */
  deadlineMs: z.number().nullable().optional(),
  /**
   * Player id of the room host (first human to join).
   * Null in lobby before any player connects.
   */
  hostPlayerId: z.string().nullable().optional(),
});
export type ClientRoomSnapshot = z.infer<typeof ClientRoomSnapshotSchema>;

// ---------------------------------------------------------------------------
// WebSocket message contracts (client → server)
// ---------------------------------------------------------------------------

export const ClientToServerMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('JOIN'),
    playerName: z.string().min(1).max(32),
    sessionToken: z.string().optional(),
  }),
  z.object({
    type: z.literal('START_GAME'),
    seed: z.number().int().min(1),
    botCount: z.number().int().min(0).max(7),
    /** Optional custom graph from the Laboratory Editor. Validated server-side via compileGraph. */
    graph: z.unknown().optional(),
  }),
  z.object({
    type: z.literal('SUBMIT_PROMPT'),
    content: z.string().min(1).max(500),
  }),
  z.object({
    type: z.literal('CAST_VOTE'),
    targetId: z.string().min(1),
  }),
  z.object({
    type: z.literal('ADD_BOT'),
    persona: BotPersonaSchema,
  }),
]);
export type ClientToServerMessage = z.infer<typeof ClientToServerMessageSchema>;

// ---------------------------------------------------------------------------
// WebSocket message contracts (server → client)
// ---------------------------------------------------------------------------

export const ServerToClientMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('SNAPSHOT'),
    snapshot: ClientRoomSnapshotSchema,
  }),
  z.object({
    type: z.literal('SESSION_TOKEN'),
    token: z.string().min(1),
    playerId: z.string().min(1),
  }),
  z.object({
    type: z.literal('ERROR'),
    code: z.string().min(1),
    message: z.string().min(1),
  }),
  z.object({
    type: z.literal('ROOM_CLOSED'),
    reason: z.string().optional(),
  }),
]);
export type ServerToClientMessage = z.infer<typeof ServerToClientMessageSchema>;
