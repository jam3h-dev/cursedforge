/**
 * src/engine/index.ts
 * Public barrel for the engine layer.
 * Runs identically in Vitest, Browser (Web Worker), and Durable Objects.
 * Layer firewall: re-exports only — no new logic here.
 */

export const ENGINE_VERSION = '1.0.0';

// PRNG utilities
export { mulberry32, hashSeed, shuffleArray, pickOne } from './prng.js';

// Compiler
export {
  compileGraph,
  buildUncheckedMachine,
  isCompileError,
} from './compiler.js';
export type {
  CompiledMachine,
  CompileError,
  CompileErrorType,
} from './compiler.js';

// Reducer
export {
  createInitialState,
  stepGame,
} from './reducer.js';
export type {
  Player,
  Submission,
  EngineState,
  EngineEvent,
} from './reducer.js';

// Bots
export {
  BOT_PERSONAS,
  chooseBotAction,
} from './bots.js';
export type { BotPersona } from './bots.js';

// Projection
export { projectClientSnapshot } from './projection.js';

// Verifier
export {
  verifyRuleGraph,
  injectDeadlockMutation,
} from './verifier.js';
export type {
  VerificationReport,
  PropertyResult,
  TraceStep,
  ShrunkCounterexample,
} from './verifier.js';
