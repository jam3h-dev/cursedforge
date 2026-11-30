/**
 * tests/properties/preset-integrity.property.test.ts
 * Property 7 — RuleGraph Serialisation & Preset Integrity
 *
 * Covers:
 *   3.1  All 3 STARTER_PRESETS pass RuleGraphSchema.parse() without throwing.
 *   3.2  All 3 STARTER_PRESETS round-trip losslessly via JSON.parse(JSON.stringify()).
 *   3.3  fast-check numRuns:250 property tests:
 *        (a) Randomised valid RuleGraph configs/positions/labels parse + round-trip.
 *        (b) Randomised invalid mutations deterministically fail safeParse()
 *            with success===false and non-empty error.issues.
 *        (c) Structural completeness: singleton ritual_start, ≥1 verdict_end,
 *            every curse_gate has exact 'pass' + 'fail' edges.
 *   3.4  (Milestone 2) verifyRuleGraph(preset, { numRuns: 100 }).overallPassed === true
 *        for all 3 STARTER_PRESETS.
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';

import {
  RuleGraphSchema,
  type RuleGraph,
  type RuleNode,
  type RuleEdge,
  STARTER_PRESETS,
  PRESET_SEANCE_OF_SUSPECTS,
  PRESET_HEXED_BLUFF,
  PRESET_CAULDRON_ROULETTE,
} from '../../src/shared/index.js';
import { verifyRuleGraph } from '../../src/engine/index.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function countIncomingEdges(nodeId: string, edges: RuleEdge[]): number {
  return edges.filter((e) => e.target === nodeId).length;
}

function countOutgoingEdges(nodeId: string, edges: RuleEdge[]): number {
  return edges.filter((e) => e.source === nodeId).length;
}

function reachableNodeIds(startId: string, edges: RuleEdge[]): Set<string> {
  const visited = new Set<string>();
  const queue = [startId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const e of edges) {
      if (e.source === cur && !visited.has(e.target)) {
        queue.push(e.target);
      }
    }
  }
  return visited;
}

function assertStructuralCompleteness(graph: RuleGraph, label: string): void {
  const { nodes, edges } = graph;

  // 1. Singleton ritual_start with 0 incoming edges
  const starts = nodes.filter((n) => n.type === 'ritual_start');
  expect(starts.length, `${label}: must have exactly 1 ritual_start`).toBe(1);
  const startNode = starts[0]!;
  expect(
    countIncomingEdges(startNode.id, edges),
    `${label}: ritual_start must have 0 incoming edges`,
  ).toBe(0);

  // 2. ≥1 reachable verdict_end with 0 outgoing edges
  const reachable = reachableNodeIds(startNode.id, edges);
  const ends = nodes.filter(
    (n) => n.type === 'verdict_end' && reachable.has(n.id),
  );
  expect(ends.length, `${label}: must have ≥1 reachable verdict_end`).toBeGreaterThanOrEqual(1);
  for (const end of ends) {
    expect(
      countOutgoingEdges(end.id, edges),
      `${label}: verdict_end '${end.id}' must have 0 outgoing edges`,
    ).toBe(0);
  }

  // 3. Every curse_gate has exactly 1 'pass' and 1 'fail' outgoing edge
  const gates = nodes.filter((n) => n.type === 'curse_gate');
  for (const gate of gates) {
    const outEdges = edges.filter((e) => e.source === gate.id);
    const passEdges = outEdges.filter((e) => e.label === 'pass');
    const failEdges = outEdges.filter((e) => e.label === 'fail');
    expect(
      passEdges.length,
      `${label}: curse_gate '${gate.id}' must have exactly 1 'pass' edge`,
    ).toBe(1);
    expect(
      failEdges.length,
      `${label}: curse_gate '${gate.id}' must have exactly 1 'fail' edge`,
    ).toBe(1);
  }
}

// ---------------------------------------------------------------------------
// fast-check arbitraries
// ---------------------------------------------------------------------------

/**
 * Generates a finite, JSON-safe float.
 * Explicitly excludes -0, which JSON.stringify coerces to 0,
 * which would break deep-equality on round-trip.
 */
const safeFloat = (min: number, max: number): fc.Arbitrary<number> =>
  fc
    .float({ min, max, noNaN: true, noDefaultInfinity: true })
    .map((v): number => (Object.is(v, -0) ? 0 : v));

const positionArb: fc.Arbitrary<{ x: number; y: number }> = fc.record({
  x: safeFloat(-1000, 3000),
  y: safeFloat(-1000, 2000),
});

/**
 * Generates a non-empty printable-ASCII string safe for JSON round-trip.
 * Uses fc.array of explicit char constants (no fc.stringOf which doesn't
 * exist in fast-check v4) then joins — the return type is string.
 */
const LOWER = 'abcdefghijklmnopqrstuvwxyz'.split('');
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const DIGITS = '0123456789'.split('');
const LOWER_DIGITS = [...LOWER, ...DIGITS];
const ALPHANUM = [...LOWER, ...UPPER, ...DIGITS];

const safeLabel: fc.Arbitrary<string> = fc
  .array(fc.constantFrom(...ALPHANUM), { minLength: 2, maxLength: 20 })
  .map((chars): string => chars.join(''));

const safeId: fc.Arbitrary<string> = fc
  .array(fc.constantFrom(...LOWER_DIGITS), { minLength: 2, maxLength: 10 })
  .map((chars): string => chars.join(''));

/** A minimal structurally-valid RuleGraph (ritual_start → verdict_end). */
const minimalValidGraphArb: fc.Arbitrary<RuleGraph> = fc
  .record({
    id: safeId,
    name: safeLabel,
    tagline: safeLabel,
    minPlayers: fc.integer({ min: 3, max: 7 }),
    maxRounds: fc.integer({ min: 1, max: 20 }),
    posStart: positionArb,
    posEnd: positionArb,
    labelStart: safeLabel,
    labelEnd: safeLabel,
    winCond: fc.constantFrom(
      'cursed_win' as const,
      'innocent_win' as const,
      'highest_score' as const,
      'chaos_draw' as const,
    ),
  })
  .map(({
    id,
    name,
    tagline,
    minPlayers,
    maxRounds,
    posStart,
    posEnd,
    labelStart,
    labelEnd,
    winCond,
  }): RuleGraph => {
    const startId = `${id}s`;
    const endId = `${id}e`;
    const edgeId = `${id}1`;
    const nodes: RuleNode[] = [
      { type: 'ritual_start', id: startId, label: labelStart, position: posStart },
      {
        type: 'verdict_end',
        id: endId,
        label: labelEnd,
        position: posEnd,
        winCondition: winCond,
      },
    ];
    const edges: RuleEdge[] = [{ id: edgeId, source: startId, target: endId }];
    return {
      id,
      name,
      tagline,
      nodes,
      edges,
      config: {
        minPlayers,
        maxPlayers: Math.min(minPlayers + 1, 8),
        maxRounds,
      },
    };
  });

// ---------------------------------------------------------------------------
// Task 3.1 — Parse without throwing
// ---------------------------------------------------------------------------

describe('Task 3.1 — Starter presets parse via RuleGraphSchema.parse()', () => {
  it('PRESET_SEANCE_OF_SUSPECTS parses', () => {
    expect(() => RuleGraphSchema.parse(PRESET_SEANCE_OF_SUSPECTS)).not.toThrow();
  });

  it('PRESET_HEXED_BLUFF parses', () => {
    expect(() => RuleGraphSchema.parse(PRESET_HEXED_BLUFF)).not.toThrow();
  });

  it('PRESET_CAULDRON_ROULETTE parses', () => {
    expect(() => RuleGraphSchema.parse(PRESET_CAULDRON_ROULETTE)).not.toThrow();
  });

  it('STARTER_PRESETS tuple has exactly 3 items', () => {
    expect(STARTER_PRESETS.length).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Task 3.2 — JSON round-trip
// ---------------------------------------------------------------------------

describe('Task 3.2 — JSON round-trip is lossless', () => {
  for (const [index, preset] of STARTER_PRESETS.entries()) {
    it(`STARTER_PRESETS[${index}] (${preset.name}) round-trips`, () => {
      const serialised = JSON.stringify(preset);
      const deserialised = JSON.parse(serialised) as unknown;
      const reparsed = RuleGraphSchema.parse(deserialised);
      expect(reparsed).toEqual(preset);
    });
  }
});

// ---------------------------------------------------------------------------
// Task 3.3a — Structural completeness assertions across all presets
// ---------------------------------------------------------------------------

describe('Task 3.3a — Structural completeness of all 3 starter presets', () => {
  it('PRESET_SEANCE_OF_SUSPECTS is structurally complete', () => {
    assertStructuralCompleteness(PRESET_SEANCE_OF_SUSPECTS, 'Séance of Suspects');
  });

  it('PRESET_HEXED_BLUFF is structurally complete', () => {
    assertStructuralCompleteness(PRESET_HEXED_BLUFF, 'Hexed Bluff');
  });

  it('PRESET_CAULDRON_ROULETTE is structurally complete', () => {
    assertStructuralCompleteness(PRESET_CAULDRON_ROULETTE, 'Cauldron Roulette');
  });
});

// ---------------------------------------------------------------------------
// Task 3.3b — fast-check: valid minimal graphs always parse + round-trip (250)
// ---------------------------------------------------------------------------

describe('Task 3.3b — Property: valid minimal graphs always parse + round-trip', () => {
  it('any structurally-valid minimal graph parses and round-trips losslessly', () => {
    fc.assert(
      fc.property(minimalValidGraphArb, (graph): void => {
        const parsed = RuleGraphSchema.parse(graph);
        const reparsed = RuleGraphSchema.parse(JSON.parse(JSON.stringify(parsed)));
        expect(reparsed).toEqual(parsed);
      }),
      { numRuns: 250 },
    );
  });
});

// ---------------------------------------------------------------------------
// Task 3.3c — fast-check: invalid mutations are deterministically rejected (250)
// ---------------------------------------------------------------------------

describe('Task 3.3c — Property: invalid mutations fail safeParse() with issues', () => {
  it('minPlayers > maxPlayers is always rejected', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 4, max: 8 }),  // minPlayers
        fc.integer({ min: 3, max: 7 }),  // candidate maxPlayers (will be clamped below min)
        (minP, candidateMax): void => {
          const maxP = Math.min(candidateMax, minP - 1);
          if (maxP < 3) return; // skip if clamped below the allowed minimum
          const result = RuleGraphSchema.safeParse({
            id: 'bad',
            name: 'Bad',
            tagline: 'Bad',
            nodes: [
              { type: 'ritual_start', id: 'n1', label: 'S', position: { x: 0, y: 0 } },
              {
                type: 'verdict_end',
                id: 'n2',
                label: 'E',
                position: { x: 260, y: 0 },
                winCondition: 'chaos_draw',
              },
            ],
            edges: [{ id: 'e1', source: 'n1', target: 'n2' }],
            config: { minPlayers: minP, maxPlayers: maxP, maxRounds: 5 },
          });
          expect(result.success).toBe(false);
          if (!result.success) {
            expect(result.error.issues.length).toBeGreaterThan(0);
          }
        },
      ),
      { numRuns: 250 },
    );
  });

  it('duplicate node IDs are always rejected', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...LOWER_DIGITS), { minLength: 2, maxLength: 8 })
          .map((cs): string => cs.join('')),
        (dupId): void => {
          const result = RuleGraphSchema.safeParse({
            id: 'dup',
            name: 'Dup',
            tagline: 'Dup',
            nodes: [
              { type: 'ritual_start', id: dupId, label: 'S', position: { x: 0, y: 0 } },
              {
                type: 'verdict_end',
                id: dupId, // same id — must be rejected
                label: 'E',
                position: { x: 260, y: 0 },
                winCondition: 'chaos_draw',
              },
            ],
            edges: [{ id: 'e1', source: dupId, target: dupId }],
            config: { minPlayers: 3, maxPlayers: 4, maxRounds: 5 },
          });
          expect(result.success).toBe(false);
          if (!result.success) {
            expect(result.error.issues.length).toBeGreaterThan(0);
          }
        },
      ),
      { numRuns: 250 },
    );
  });

  it('dangling edge targets are always rejected', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...LOWER_DIGITS), { minLength: 2, maxLength: 8 })
          .map((cs): string => cs.join('')),
        (ghostSuffix): void => {
          const ghostId = `ghost-${ghostSuffix}`;
          // ghostId must differ from both real node ids
          if (ghostId === 'real-start' || ghostId === 'real-end') return;

          const result = RuleGraphSchema.safeParse({
            id: 'dangling',
            name: 'Dangling',
            tagline: 'Dangling',
            nodes: [
              { type: 'ritual_start', id: 'real-start', label: 'S', position: { x: 0, y: 0 } },
              {
                type: 'verdict_end',
                id: 'real-end',
                label: 'E',
                position: { x: 260, y: 0 },
                winCondition: 'chaos_draw',
              },
            ],
            edges: [
              { id: 'e1', source: 'real-start', target: ghostId }, // ghost target
            ],
            config: { minPlayers: 3, maxPlayers: 4, maxRounds: 5 },
          });
          expect(result.success).toBe(false);
          if (!result.success) {
            expect(result.error.issues.length).toBeGreaterThan(0);
          }
        },
      ),
      { numRuns: 250 },
    );
  });

  it('out-of-range player counts are always rejected', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.integer({ min: -100, max: 2 }), // below minimum of 3
          fc.integer({ min: 9, max: 100 }),   // above maximum of 8
        ),
        (badCount): void => {
          const result = RuleGraphSchema.safeParse({
            id: 'oob',
            name: 'OOB',
            tagline: 'OOB',
            nodes: [
              { type: 'ritual_start', id: 'n1', label: 'S', position: { x: 0, y: 0 } },
              {
                type: 'verdict_end',
                id: 'n2',
                label: 'E',
                position: { x: 260, y: 0 },
                winCondition: 'chaos_draw',
              },
            ],
            edges: [{ id: 'e1', source: 'n1', target: 'n2' }],
            config: { minPlayers: badCount, maxPlayers: badCount, maxRounds: 5 },
          });
          expect(result.success).toBe(false);
          if (!result.success) {
            expect(result.error.issues.length).toBeGreaterThan(0);
          }
        },
      ),
      { numRuns: 250 },
    );
  });
});

// ---------------------------------------------------------------------------
// Task 3.4 (Milestone 2) — verifyRuleGraph passes on all starter presets
// ---------------------------------------------------------------------------

describe('Task 3.4 — verifyRuleGraph passes for all 3 starter presets', () => {
  for (const preset of STARTER_PRESETS) {
    it(`[${preset.name}] verifyRuleGraph overallPassed === true`, () => {
      const report = verifyRuleGraph(preset, { numRuns: 100 });
      expect(report.overallPassed).toBe(true);
      for (const prop of report.properties) {
        expect(prop.passed, `${prop.name} failed`).toBe(true);
      }
    });
  }
});