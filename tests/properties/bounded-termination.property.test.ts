/**
 * tests/properties/bounded-termination.property.test.ts
 * Property 2 — Bounded Termination (Zero Infinite Loops)
 *
 * For any graph passing compileGraph(), any sequence of PHASE_TIMEOUT events
 * drives the machine to phase==='finished' within maxRounds*(nodes+2) steps.
 *
 * Also asserts that injectDeadlockMutation produces a real fast-check
 * counterexample (Property 2 fails on the mutated graph).
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';

import { STARTER_PRESETS } from '../../src/shared/index.js';
import {
  compileGraph,
  buildUncheckedMachine,
  isCompileError,
  createInitialState,
  stepGame,
  injectDeadlockMutation,
  verifyRuleGraph,
  type Player,
  type EngineState,
  type EngineEvent,
  type ShrunkCounterexample,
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

function driveToFinish(
  compiled: Awaited<ReturnType<typeof compileGraph>> extends infer C
    ? C extends { nodeMap: unknown }
      ? C
      : never
    : never,
  state: EngineState,
  capSteps: number,
): EngineState {
  let s = state;
  let iters = 0;
  while (s.phase !== 'finished' && iters <= capSteps) {
    s = stepGame(compiled, s, { type: 'PHASE_TIMEOUT', logicalTime: iters });
    iters++;
  }
  return s;
}

// ---------------------------------------------------------------------------
// Property 2 on all STARTER_PRESETS
// ---------------------------------------------------------------------------

describe('Property 2 — Bounded Termination', () => {
  for (const preset of STARTER_PRESETS) {
    it(`[${preset.name}] reaches phase=finished within maxSteps`, () => {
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
            const afterStart = stepGame(compiled, init, startEv);
            const final = driveToFinish(compiled, afterStart, cap);
            return final.phase === 'finished';
          },
        ),
        { numRuns: 250 },
      );
    });
  }

  it('stepCount never exceeds maxSteps for valid graphs', () => {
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
            s = stepGame(compiled, s, { type: 'PHASE_TIMEOUT', logicalTime: iters });
            iters++;
          }
          return s.stepCount <= ms;
        },
      ),
      { numRuns: 250 },
    );
  });
});

// ---------------------------------------------------------------------------
// injectDeadlockMutation on ALL 3 STARTER_PRESETS: structured trace assertions
// ---------------------------------------------------------------------------

describe('injectDeadlockMutation — structured ShrunkCounterexample on all 3 presets', () => {
  for (const preset of STARTER_PRESETS) {
    it(`[${preset.name}] P2 counterexample has non-empty trace and offendingNodeIds`, () => {
      const deadlocked = injectDeadlockMutation(preset);

      // Must fail compile
      const compileResult = compileGraph(deadlocked);
      expect(isCompileError(compileResult)).toBe(true);

      // verifyRuleGraph with numRuns:30 should run P2 via buildUncheckedMachine
      const report = verifyRuleGraph(deadlocked, { numRuns: 30 });
      expect(report.overallPassed).toBe(false);

      const p2 = report.properties.find((p) => p.name.includes('Property 2'));
      expect(p2).toBeDefined();
      expect(p2?.passed).toBe(false);
      expect(p2?.runs).toBeGreaterThan(0);

      // The counterexample must be a structured ShrunkCounterexample
      const ce = p2?.counterexample as ShrunkCounterexample | null | undefined;
      expect(ce).not.toBeNull();
      expect(ce).not.toBeUndefined();

      // Must have a non-empty trace
      expect(ce?.trace).toBeDefined();
      expect((ce?.trace ?? []).length).toBeGreaterThan(0);

      // Must have offending node ids (nodes visited >= 2 times)
      expect(ce?.offendingNodeIds).toBeDefined();
      expect((ce?.offendingNodeIds ?? []).length).toBeGreaterThan(0);

      // Summary must mention the cycle
      expect(ce?.summary).toContain('cycle');
    });
  }
});

// ---------------------------------------------------------------------------
// injectDeadlockMutation: verifyRuleGraph must detect failure on P2
// ---------------------------------------------------------------------------

describe('injectDeadlockMutation — Property 2 fails on deadlock graph', () => {
  it('verifyRuleGraph reports overallPassed=false with P2 counterexample', () => {
    const base = STARTER_PRESETS[0]!; // Séance of Suspects
    const deadlocked = injectDeadlockMutation(base);

    // The mutated graph should fail compileGraph (non_advancing_cycle)
    const compileResult = compileGraph(deadlocked);
    expect(isCompileError(compileResult)).toBe(true);
    if (!isCompileError(compileResult)) return;
    expect(compileResult.type).toBe('non_advancing_cycle');

    // verifyRuleGraph with numRuns:50 should still run P2 via buildUncheckedMachine
    const report = verifyRuleGraph(deadlocked, { numRuns: 50 });

    expect(report.overallPassed).toBe(false);

    const p2 = report.properties.find((p) =>
      p.name.includes('Property 2'),
    );
    expect(p2).toBeDefined();
    expect(p2?.passed).toBe(false);
    // fast-check should have found a shrunk counterexample
    expect(p2?.counterexample).not.toBeNull();
    expect(p2?.runs).toBeGreaterThan(0);
  });

  it('buildUncheckedMachine can traverse the deadlocked graph topology', () => {
    const base = STARTER_PRESETS[0]!;
    const deadlocked = injectDeadlockMutation(base);
    const machine = buildUncheckedMachine(deadlocked);
    expect(machine).not.toBeNull();
    if (!machine) return;
    expect(machine.endNodeIds.size).toBeGreaterThan(0);
    expect(machine.startNodeId.length).toBeGreaterThan(0);
  });

  it('deadlock-mutated graph terminates at maxSteps (not beyond)', () => {
    const base = STARTER_PRESETS[0]!;
    const deadlocked = injectDeadlockMutation(base);
    const machine = buildUncheckedMachine(deadlocked);
    expect(machine).not.toBeNull();
    if (!machine) return;

    const ms = deadlocked.config.maxRounds * (deadlocked.nodes.length + 2);
    const cap = ms + 2;

    fc.assert(
      fc.property(
        fc.integer({ min: deadlocked.config.minPlayers, max: deadlocked.config.maxPlayers }),
        fc.integer({ min: 1, max: 2_000_000 }),
        (playerCount, seed) => {
          const players = makePlayers(playerCount);
          const init = createInitialState(machine, players, seed);
          const startEv: EngineEvent = { type: 'START_GAME', seed, logicalTime: 0 };
          let s = stepGame(machine, init, startEv);
          let iters = 0;
          while (s.phase !== 'finished' && iters <= cap) {
            s = stepGame(machine, s, { type: 'PHASE_TIMEOUT', logicalTime: iters });
            iters++;
          }
          // Deadlocked graph: should NOT finish naturally; stepCount should hit cap
          // (this is the detection mechanism — phase stays 'active', stepCount = ms)
          return s.stepCount <= ms;
        },
      ),
      { numRuns: 50 },
    );
  });
});
