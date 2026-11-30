# CursedForge Design Document

## Architecture Diagram

```mermaid
flowchart LR
    Client[src/client/<br/>React Flow Editor<br/>Verification Drawer<br/>Party Room UI]
    Shared[src/shared/<br/>Zod Schemas<br/>3 Starter Presets]
    Engine[src/engine/<br/>Pure Deterministic<br/>Compiler + Reducer<br/>Bots + Verifier]
    Worker[src/worker/<br/>ForgeRoomServer<br/>Durable Object<br/>SQLite + onAlarm]

    Client -->|imports| Shared
    Client -->|imports| Engine
    Client -->|WebSocket via partysocket| Worker

    Engine -->|imports| Shared
    Worker -->|imports| Shared
    Worker -->|imports| Engine

    Engine -.->|runs in Web Worker| Client
    Engine -.->|runs in Durable Object| Worker
    Engine -.->|runs in Vitest| PBT[tests/properties/<br/>fast-check PBT]

    style Shared fill:#8b5cf6,color:#fff
    style Engine fill:#10b981,color:#000
    style Worker fill:#ef4444,color:#fff
    style Client fill:#06b6d4,color:#000
```

## Core TypeScript Interfaces

## Core TypeScript Interfaces

### `RuleGraph` (src/shared/)

```typescript
// From src/shared/schemas.ts (source of truth — always check there first)

type RuleGraph = {
  id: string;
  name: string;
  tagline: string; // added in Milestone 1
  nodes: RuleNode[]; // min 2
  edges: RuleEdge[]; // min 1
  config: RuleGraphConfig;
};

type RuleGraphConfig = {
  minPlayers: number; // 3..8
  maxPlayers: number; // 3..8, >= minPlayers
  maxRounds: number;  // 1..20
};

type Position = { x: number; y: number }; // required by @xyflow/react v13

type RuleNode =
  | { type: 'ritual_start'; id: string; label: string; position: Position }
  | { type: 'role_deal'; id: string; label: string; position: Position;
      roles: string[]; secretPrompt?: string }
  | { type: 'prompt_phase'; id: string; label: string; position: Position;
      prompt: string; timeoutSec: number; afkPolicy: AfkPolicy;
      advancesRound: boolean } // default true
  | { type: 'vote_tally'; id: string; label: string; position: Position;
      tieResolution: TieResolution; timeoutSec: number; afkPolicy: AfkPolicy;
      advancesRound: boolean } // default false
  | { type: 'curse_gate'; id: string; label: string; position: Position;
      condition: CurseCondition }
  | { type: 'verdict_end'; id: string; label: string; position: Position;
      winCondition: WinCondition };

type AfkPolicy      = 'auto_random' | 'auto_abstain';
type TieResolution  = 'no_elimination' | 'seeded_random' | 'curse_all';
// Round-advancing guard conditions added so AFK-only games terminate:
type CurseCondition = 'cursed_majority' | 'cursed_any' | 'cursed_none'
                    | 'round_gte_max'   | 'alive_lte_two';
type WinCondition   = 'cursed_win' | 'innocent_win' | 'highest_score' | 'chaos_draw';
type BotPersona     = 'wraith' | 'ghoul' | 'specter' | 'phantom';

type RuleEdge = {
  id: string;
  source: string; // node id
  target: string; // node id
  label?: 'pass' | 'fail'; // required for curse_gate outgoing edges
};
```

### `CompiledMachine` (src/engine/)

```typescript
type CompiledMachine = {
  graph: RuleGraph;
  nodeMap: Map<string, RuleNode>;
  edgeMap: Map<string, RuleEdge[]>; // source node id -> outgoing edges
  startNodeId: string;
  endNodeIds: Set<string>;
  cycleMetadata: {
    hasCycles: boolean;
    roundAdvancingNodes: Set<string>; // nodes that increment state.round
  };
};

type CompileError = {
  type: 'missing_start' | 'multiple_starts' | 'unreachable_end' | 'incomplete_curse_gate' | 'non_advancing_cycle';
  nodeId?: string;
  edgeId?: string;
  message: string;
};
```

### `EngineState` (src/engine/)

```typescript
type EngineState = {
  phase: 'lobby' | 'active' | 'finished';
  currentNodeId: string;
  round: number; // increments on cycle traversal
  stepCount: number; // bounded by maxSteps
  players: Player[];
  cursedPlayers: Set<string>; // player ids
  submissions: Map<string, Submission>; // phase-specific submissions
  votes: Map<string, string>; // voterId -> targetId
  history: EngineEvent[]; // full event log for replay
  seed: number; // deterministic PRNG seed
  timestamp: number; // logical time (not Date.now())
};

type Player = {
  id: string;
  name: string;
  isBot: boolean;
  botPersona?: 'wraith' | 'ghoul' | 'specter' | 'phantom';
  secretRole?: string; // hidden from other players
  isActive: boolean; // false if eliminated/AFK
};

type Submission = {
  playerId: string;
  content: string;
  revealedAuthorId: string | null; // null until verdict_end
};
```

### `EngineEvent` (src/engine/)

```typescript
type EngineEvent =
  | { type: 'START_GAME'; seed: number; timestamp: number }
  | { type: 'SUBMIT_PROMPT'; playerId: string; content: string; timestamp: number }
  | { type: 'CAST_VOTE'; playerId: string; targetId: string; timestamp: number }
  | { type: 'PHASE_TIMEOUT'; timestamp: number }
  | { type: 'ADVANCE_NODE'; targetNodeId: string; timestamp: number };
```

### `VerificationReport` (src/engine/)

```typescript
type VerificationReport = {
  graph: RuleGraph;
  compileResult: CompiledMachine | CompileError;
  properties: PropertyResult[];
  overallPassed: boolean;
  durationMs: number;
};

type PropertyResult = {
  name: string; // e.g., "Property 2: Bounded Termination"
  passed: boolean;
  counterexample?: unknown; // shrunk counterexample if failed
  runs: number; // number of fast-check runs
  seed?: number; // failing seed for reproduction
};
```

### `ClientRoomSnapshot` (src/engine/ projection, wire-safe)

```typescript
// Wire-safe: no Set or Map — arrays only for JSON serialisation
type ClientRoomSnapshot = {
  roomCode: string;        // 4-letter uppercase code
  phase: 'lobby' | 'active' | 'finished';
  currentNodeId: string;
  currentNodeLabel: string;
  currentNodeType: 'ritual_start' | 'role_deal' | 'prompt_phase'
                 | 'vote_tally' | 'curse_gate' | 'verdict_end';
  round: number;
  stepCount: number;
  players: WirePlayer[];
  cursedPlayerIds: string[]; // NEVER Set on the wire
  submissions: WireSubmission[];
  canSubmit: boolean;
  canVote: boolean;
  winnerGroup: string | null;
};

type WirePlayer = {
  id: string;
  name: string;
  isBot: boolean;
  botPersona?: BotPersona;
  secretRole: string | null; // null for other players (redacted by server)
  isActive: boolean;
  isCursed: boolean;
};

type WireSubmission = {
  submissionId: string;
  content: string;
  revealedAuthorId: string | null; // null until phase === 'finished'
};
```

## 7 Explicit Correctness Properties (Mapped to Requirements)

### Property 1: Deterministic Replay Equivalence
**Validates:** Requirement 4 (Pure Deterministic Execution)

For any valid compiled `RuleGraph`, initial `seed`, player roster (3..8), and valid `EngineEvent[]` sequence, executing `stepGame` twice produces deeply identical `EngineState` outputs.

**fast-check Arbitrary:**
```typescript
fc.record({
  graph: fc.constantFrom(...STARTER_PRESETS),
  playerCount: fc.integer({ min: 3, max: 8 }),
  seed: fc.integer({ min: 1, max: 1000000 }),
  events: fc.array(validEventArbitrary, { minLength: 5, maxLength: 50 })
});
```

### Property 2: Bounded Termination (Zero Infinite Loops)
**Validates:** Requirements 2 (Cycle Validation), 3 (Live Verification)

For any graph that passes `compileGraph()`, and any arbitrary sequence of player actions or `PHASE_TIMEOUT` events across 3..8 players, the machine reaches `phase === 'finished'` within `<= maxRounds * (nodes.length + 2)` transitions.

**fast-check Arbitrary:**
```typescript
fc.record({
  graph: validGraphArbitrary, // includes intentional cycles
  playerCount: fc.integer({ min: 3, max: 8 }),
  seed: fc.integer({ min: 1, max: 1000000 }),
  eventStrategy: fc.constantFrom('timeouts_only', 'random_actions', 'mixed')
});
```

### Property 3: Deadlock Freedom Under Total Player Inactivity
**Validates:** Requirements 3 (Verification), 4 (AFK Timeout Resolution)

For any compiled graph and player count (3..8), feeding exclusively `PHASE_TIMEOUT` events from `START_GAME` advances monotonically without throwing and terminates cleanly at `verdict_end`.

**fast-check Arbitrary:**
```typescript
fc.record({
  graph: fc.constantFrom(...STARTER_PRESETS),
  playerCount: fc.integer({ min: 3, max: 8 }),
  seed: fc.integer({ min: 1, max: 1000000 })
});
```

### Property 4: Exhaustive `curse_gate` & Tie-Vote Totality
**Validates:** Requirements 2 (Exhaustive curse_gate Handles), 4 (Tie-Breaking)

For any voting distribution (including N-way ties and 0-vote abstentions) and any `curse_gate` state, `stepGame` resolves to a valid next `currentNodeId` present in `RuleGraph.nodes`.

**fast-check Arbitrary:**
```typescript
fc.record({
  graph: fc.constantFrom(...STARTER_PRESETS),
  playerCount: fc.integer({ min: 3, max: 8 }),
  voteDistribution: fc.array(fc.tuple(fc.nat(), fc.nat())), // (voterId, targetId) pairs
  cursedCount: fc.integer({ min: 0, max: 8 }),
  seed: fc.integer({ min: 1, max: 1000000 })
});
```

### Property 5: Information-Hiding / Secret Redaction Invariant
**Validates:** Requirement 6 (Secret Redaction)

For any `EngineState` where `phase !== 'finished'` and any two distinct players `A !== B`, `projectClientSnapshot(state, A)` contains `null`/undefined for `B`'s `secretRole`, `B`'s `secretPrompt`, and unrevealed `publicSubmissions[].revealedAuthorId`.

**fast-check Arbitrary:**
```typescript
fc.record({
  state: engineStateArbitrary, // phase !== 'finished'
  playerA: fc.integer({ min: 0, max: 7 }),
  playerB: fc.integer({ min: 0, max: 7 }).filter(b => b !== playerA)
});
```

### Property 6: Haunted Bot Action Validity
**Validates:** Requirement 7 (Haunted AI Bots)

For any active non-terminal `EngineState` awaiting input from bot `B`, `chooseBotAction(compiled, state, B)` emits an `EngineEvent` accepted by `stepGame` as a legal state transition.

**fast-check Arbitrary:**
```typescript
fc.record({
  graph: fc.constantFrom(...STARTER_PRESETS),
  playerCount: fc.integer({ min: 3, max: 8 }),
  botPersona: fc.constantFrom('wraith', 'ghoul', 'specter', 'phantom'),
  seed: fc.integer({ min: 1, max: 1000000 }),
  turnIndex: fc.integer({ min: 0, max: 20 })
});
```

### Property 7: RuleGraph Serialization & Preset Integrity
**Validates:** Requirements 1 (Starter Presets), 3 (Verification)

All 3 starter presets pass `RuleGraphSchema.parse()`, `compileGraph()`, and `verifyRuleGraph()` with 0 counterexamples across 250 `fast-check` runs, and round-trip losslessly through JSON serialization.

**fast-check Arbitrary:**
```typescript
fc.constantFrom(
  PRESET_SEANCE_OF_SUSPECTS,
  PRESET_HEXED_BLUFF,
  PRESET_CAULDRON_ROULETTE
);
```

## Deterministic PRNG: `mulberry32`

```typescript
export function mulberry32(seed: number): () => number {
  return () => {
    let t = (seed += 0x6D2B79F5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
```

**Usage:**
```typescript
const rng = mulberry32(state.seed);
const randomIndex = Math.floor(rng() * array.length);
```

## Haunted Bot Persona Heuristics (Tier 1)

| Persona | Submission Strategy | Voting Strategy | Bluff Tendency |
|---------|---------------------|-----------------|----------------|
| **Wraith** | Aggressive accusations | Votes early, rarely abstains | Low (plays direct) |
| **Ghoul** | Passive deflections | Abstains frequently | High (bluffs poorly) |
| **Specter** | Analytical observations | Votes late, strategic | Medium (calculated lies) |
| **Phantom** | Chaotic non-sequiturs | Random accusations | Very High (unpredictable) |

All personas seed their internal RNG from `hash(state.seed, botId, state.round)` for reproducibility.
