---
inclusion: always
---

# Module Structure & Import Firewall

Enforce strict 4-layer module isolation inside `src/`:

## Layer 1: `src/shared/`

**Purpose:** Zod schemas, TypeScript types, 3 starter `RuleGraph` presets

**Allowed Imports:** `zod` only

**Forbidden:** DOM APIs, Cloudflare APIs, React, partyserver, fast-check, Vitest

**Exports:**
- `RuleGraphSchema`, `RuleNodeSchema`, `RuleEdgeSchema`
- TypeScript types: `RuleGraph`, `RuleNode`, `RuleEdge`
- Starter presets: `PRESET_SEANCE_OF_SUSPECTS`, `PRESET_HEXED_BLUFF`, `PRESET_CAULDRON_ROULETTE`

## Layer 2: `src/engine/`

**Purpose:** Pure deterministic compiler, reducer, bot logic, verifier

**Allowed Imports:** `src/shared`, `zod`, `fast-check` (for `verifyRuleGraph` only)

**Forbidden:** DOM APIs, Cloudflare APIs, React, partyserver, `Math.random()`, `Date.now()`, `setTimeout`, `fetch`, global mutable singletons

**Exports:**
- `compileGraph(graph: RuleGraph): CompiledMachine | CompileError`
- `stepGame(compiled: CompiledMachine, state: EngineState, event: EngineEvent): EngineState`
- `chooseBotAction(compiled: CompiledMachine, state: EngineState, botId: string): EngineEvent`
- `verifyRuleGraph(graph: RuleGraph): VerificationReport`
- `projectClientSnapshot(state: EngineState, playerId: string): ClientRoomSnapshot`
- `mulberry32(seed: number): () => number` (pure deterministic PRNG)

**Critical Determinism Rules:**
- All randomness flows from explicit integer `seed` parameter
- Every cycle/back-edge increments `state.round` by `+1`
- `state.stepCount` bounded by `maxSteps = maxRounds * (nodes.length + 2)`
- No in-place mutation of `EngineState` — always return new immutable objects

## Layer 3: `src/worker/`

**Purpose:** Server-authoritative `ForgeRoomServer` Durable Object

**Allowed Imports:** `src/shared`, `src/engine`, `partyserver`, `partysocket`, Cloudflare types

**Exports:**
- `ForgeRoomServer` Durable Object class implementing `partyserver` interface
- `Env` interface with `ForgeRoomServer`, `ASSETS`, optional `AI` bindings

**Responsibilities:**
- Embedded SQLite persistence for room state
- WebSocket message routing and player authentication via `sessionToken`
- `onAlarm()` scheduled timers for phase timeouts and bot turns
- Per-player secret redaction via `projectClientSnapshot` before broadcast

## Layer 4: `src/client/`

**Purpose:** React UI for Laboratory Editor, Verification Drawer, Party Room

**Allowed Imports:** `src/shared`, `src/engine`, `react`, `react-dom`, `@xyflow/react`, `partysocket`, `lucide-react`, Web APIs

**Forbidden:** `src/worker` (client never imports server code), direct Cloudflare APIs

**Components:**
- **LaboratoryEditor:** @xyflow/react custom 6 nodes, preset switcher, graph validation
- **VerificationDrawer:** Live `fast-check` runner, shrunk counterexample visualizer, "💥 Inject Deadlock" demo button
- **PartyRoomUI:** 1-click "👻 Solo Play + 3 Haunted Bots", multi-tab room join, 4-letter room code share
- **WebAudioSFX:** Procedural sound effect generator

## Import Validation

**Automated Check (future CI hook):**
```bash
# src/shared/ MUST NOT import from src/engine, src/worker, src/client
# src/engine/ MUST NOT import from src/worker, src/client
# src/worker/ MUST NOT import from src/client
# src/client/ MUST NOT import from src/worker
```

**Manual Review:** Kiro steering enforces this during code review and task execution.
