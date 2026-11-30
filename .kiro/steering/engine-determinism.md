---
inclusion: fileMatch
fileMatchPattern:
  - "src/engine/**/*.ts"
  - "tests/**/*.ts"
---

# Engine Determinism & Property-Based Testing Rules

## Hard Formal Rules for `src/engine/` and `tests/`

### FORBIDDEN inside `src/engine/`

- `Math.random()` — use seeded PRNG `mulberry32(seed)` instead
- `Date.now()`, `new Date()` — pass explicit `timestamp` parameter if needed
- `setTimeout`, `setInterval` — engine is tick-based, not timer-based
- `fetch`, network calls — engine is pure, no I/O
- Global mutable singletons — all state flows through function parameters
- In-place mutation of `EngineState` — always return new immutable objects

### REQUIRED Determinism Guarantees

1. **Seeded PRNG:** All randomness flows from explicit integer `seed` via `mulberry32(seed): () => number`
   ```typescript
   function mulberry32(seed: number): () => number {
     return () => {
       let t = (seed += 0x6D2B79F5);
       t = Math.imul(t ^ (t >>> 15), t | 1);
       t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
       return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
     };
   }
   ```

2. **Cycle Detection & Round Advancement:** Every cycle/back-edge traversal in `CompiledMachine` MUST increment `state.round` by `+1`

3. **Bounded Termination:** `state.stepCount` MUST be bounded by `maxSteps = maxRounds * (nodes.length + 2)` to prevent infinite loops

4. **Deterministic Tie-Breaking:** Vote ties resolve via explicit `tieResolution` config:
   - `no_elimination` — no player eliminated
   - `seeded_random` — seeded PRNG picks from tied candidates
   - `curse_all` — all tied players cursed simultaneously

5. **AFK Timeout Resolution:** Players who time out resolve via `auto_random` or `auto_abstain` config (never skip phase)

6. **Immutable State Transitions:** `stepGame(compiled, state, event)` MUST return a NEW `EngineState` object, never mutate input `state`

### Property-Based Testing Requirements

All `tests/properties/*.property.test.ts` files MUST:

1. Use `fc.assert()` from `fast-check` with explicit `numRuns` (minimum 100, recommended 250)
2. Include shrinking-friendly arbitraries (e.g., `fc.integer({ min: 3, max: 8 })` for player count)
3. Test cross-products of valid inputs (player counts 3-8, graph structures, event sequences)
4. Verify invariants hold for ALL generated inputs, not just happy-path examples

### Example Property Test Structure

```typescript
import { describe, it } from 'vitest';
import * as fc from 'fast-check';
import { compileGraph, stepGame } from '../src/engine';

describe('Property: Deterministic Replay Equivalence', () => {
  it('produces identical state across two runs with same inputs', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 3, max: 8 }), // playerCount
        fc.integer({ min: 1, max: 1000000 }), // seed
        (playerCount, seed) => {
          const graph = /* ... */;
          const compiled = compileGraph(graph);
          const events = /* generate event sequence */;

          const state1 = events.reduce((s, e) => stepGame(compiled, s, e), initialState);
          const state2 = events.reduce((s, e) => stepGame(compiled, s, e), initialState);

          expect(state1).toEqual(state2);
        }
      ),
      { numRuns: 250 }
    );
  });
});
```

### Verification Report Schema

`verifyRuleGraph(graph: RuleGraph): VerificationReport` MUST return:

```typescript
{
  graph: RuleGraph;
  compileResult: CompiledMachine | CompileError;
  properties: Array<{
    name: string; // e.g., "Bounded Termination"
    passed: boolean;
    counterexample?: unknown; // shrunk counterexample if failed
    runs: number; // number of test runs
  }>;
  overallPassed: boolean;
}
```

### Live Verification in Browser

`src/client/VerificationDrawer.tsx` MUST:
- Run `verifyRuleGraph()` in a Web Worker to avoid blocking UI
- Display shrunk counterexample with replay controls
- Provide "💥 Inject Deadlock" button that mutates graph to intentionally trigger Property 2 failure (bounded termination)
