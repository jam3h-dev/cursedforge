/**
 * src/shared/index.ts
 * Public barrel for the shared layer.
 * Layer firewall: re-exports only — no new logic here.
 */

export const CURSEDFORGE_VERSION = '1.0.0';

// Schemas + inferred types
export {
  // Primitives
  AfkPolicySchema,
  TieResolutionSchema,
  CurseConditionSchema,
  WinConditionSchema,
  BotPersonaSchema,
  PositionSchema,
  // Node sub-schemas
  RitualStartNodeSchema,
  RoleDealNodeSchema,
  PromptPhaseNodeSchema,
  VoteTallyNodeSchema,
  CurseGateNodeSchema,
  VerdictEndNodeSchema,
  RuleNodeSchema,
  // Edge + graph
  RuleEdgeSchema,
  RuleGraphConfigSchema,
  RuleGraphSchema,
  // Wire schemas
  WirePlayerSchema,
  WireSubmissionSchema,
  ClientRoomSnapshotSchema,
  ClientToServerMessageSchema,
  ServerToClientMessageSchema,
} from './schemas.js';

export type {
  AfkPolicy,
  TieResolution,
  CurseCondition,
  WinCondition,
  BotPersona,
  Position,
  RuleNode,
  RitualStartNode,
  RoleDealNode,
  PromptPhaseNode,
  VoteTallyNode,
  CurseGateNode,
  VerdictEndNode,
  RuleEdge,
  RuleGraphConfig,
  RuleGraph,
  WirePlayer,
  WireSubmission,
  ClientRoomSnapshot,
  ClientToServerMessage,
  ServerToClientMessage,
} from './schemas.js';

// Starter presets
export {
  PRESET_SEANCE_OF_SUSPECTS,
  PRESET_HEXED_BLUFF,
  PRESET_CAULDRON_ROULETTE,
  STARTER_PRESETS,
} from './presets.js';
