# CursedForge Requirements (EARS Notation)

## Requirement 1: Constrained 6-Node Visual Rule-Graph Editor & 3 Spooky Starter Presets

**WHEN** the user opens the Laboratory Editor, **THE SYSTEM SHALL** render a @xyflow/react canvas pre-loaded with the default "Séance of Suspects" preset graph.

**WHERE** the graph contains nodes, **THE SYSTEM SHALL** restrict the node palette to exactly 6 canonical node types:
1. `ritual_start` — Entry point (singleton, zero incoming edges)
2. `role_deal` — Secret role assignment phase
3. `prompt_phase` — Submission collection phase
4. `vote_tally` — Voting phase with configurable tie resolution
5. `curse_gate` — Binary pass/fail conditional branch
6. `verdict_end` — Terminal phase (zero outgoing edges)

**WHERE** the user selects a preset dropdown, **THE SYSTEM SHALL** provide 3 one-click starter templates:
- **Séance of Suspects** — Classic social deduction flow with 2 curse gates
- **Hexed Bluff** — Reverse psychology variant with early elimination
- **Cauldron Roulette** — High-chaos multi-elimination scenario

## Requirement 2: Structural & Cycle Compiler Validation

**WHEN** the user triggers "⚡ Verify Stitch", **THE SYSTEM SHALL** invoke `compileGraph(graph)` and validate:

1. **Singleton `ritual_start`:** Exactly one `ritual_start` node with zero incoming edges
2. **Reachable `verdict_end`:** At least one `verdict_end` node reachable from `ritual_start`
3. **Exhaustive `curse_gate` Handles:** Every `curse_gate` node has exactly 2 outgoing edges labeled `pass` and `fail`
4. **Cycle Round-Advancement Validation:** Any cycle (back-edge) MUST traverse at least one node configured to increment `state.round` (typically `prompt_phase` or `vote_tally`)

**IF** validation fails, **THEN THE SYSTEM SHALL** display a human-readable `CompileError` in the Verification Drawer with the offending node/edge highlighted in the canvas.

## Requirement 3: Live `fast-check` Property-Based Verification & Shrunk Counterexample Reporting

**WHEN** the user triggers "⚡ Verify Stitch", **THE SYSTEM SHALL** execute `verifyRuleGraph(graph)` via Web Worker, running 7 formal correctness properties with `numRuns: 250`.

**IF** any property fails, **THEN THE SYSTEM SHALL**:
1. Display the shrunk counterexample in the Verification Drawer
2. Provide replay controls to step through the failing execution trace
3. Highlight the failing state transition in the canvas

**WHERE** the user clicks "💥 Inject Deadlock", **THE SYSTEM SHALL** intentionally mutate the graph to create a non-round-advancing cycle and re-run Property 2 (Bounded Termination), demonstrating a live verification failure with shrunk trace.

## Requirement 4: Pure Deterministic Game-State Execution, Seeded PRNG, AFK Timeout Resolution

**WHILE** executing `stepGame(compiled, state, event)`, **THE SYSTEM SHALL**:
1. Derive all randomness exclusively from the integer `seed` parameter via `mulberry32(seed)`
2. NEVER invoke `Math.random()`, `Date.now()`, `setTimeout`, or any non-deterministic API
3. Return a NEW immutable `EngineState` object (zero in-place mutations)

**WHEN** a player times out during a phase awaiting input, **THE SYSTEM SHALL** resolve via configured AFK policy:
- `auto_random` — Seeded PRNG selects a valid random action
- `auto_abstain` — Player submits null/abstain action

**WHERE** a vote results in a tie, **THE SYSTEM SHALL** resolve via configured `tieResolution`:
- `no_elimination` — No player eliminated, phase advances
- `seeded_random` — Seeded PRNG selects one tied candidate
- `curse_all` — All tied candidates cursed simultaneously

## Requirement 5: Stateful Edge Multiplayer Rooms (ForgeRoomServer Durable Object)

**WHEN** a user clicks "👻 Solo Play + 3 Haunted Bots", **THE SYSTEM SHALL**:
1. Generate a unique 4-letter uppercase room code (e.g., `GHST`)
2. Instantiate a `ForgeRoomServer` Durable Object via Cloudflare Workers
3. Connect the user's browser via WebSocket using `partysocket`
4. Add 3 Haunted AI Bots (randomly selected personas) to the room roster

**WHERE** a user joins an existing room via 4-letter code, **THE SYSTEM SHALL**:
1. Issue a unique `sessionToken` stored in `localStorage`
2. Persist the mapping `sessionToken → playerId` in Durable Object SQLite
3. Allow seamless tab reconnect without losing player identity

**WHEN** the room enters a new phase, **THE SYSTEM SHALL** schedule an `onAlarm()` callback for the phase timeout duration, auto-advancing if all players AFK.

## Requirement 6: Per-Player Secret Role & Submission Author Redaction

**WHILE** `state.phase !== 'finished'`, **THE SYSTEM SHALL** invoke `projectClientSnapshot(state, playerId)` before broadcasting WebSocket messages, ensuring:

1. Each player receives ONLY their own `secretRole`
2. Each player sees `null` for other players' `secretRole` values
3. Submission authors remain hidden (`revealedAuthorId === null`) until `verdict_end`

**IF** a WebSocket client inspects raw frames, **THEN THE SYSTEM SHALL** guarantee no secret leakage occurs (verified by Property 5: Information-Hiding Invariant).

## Requirement 7: 1-Click Haunted AI Bots (4 Distinct Spooky Personas)

**WHEN** a Haunted AI Bot's turn arrives, **THE SYSTEM SHALL** invoke `chooseBotAction(compiled, state, botId)` and emit a valid `EngineEvent` within 20ms.

**WHERE** the room is configured with optional Cloudflare Workers AI (`env.AI`), **THE SYSTEM SHALL**:
1. Attempt a Tier 2 Workers AI quip request with a strict 1200ms timeout
2. Fall back silently to Tier 1 deterministic persona on timeout/error
3. NEVER block core game logic waiting for AI response

**THE SYSTEM SHALL** provide exactly 4 personas with distinct heuristics:
1. **Wraith** — Paranoid, votes aggressively, accuses early
2. **Ghoul** — Passive, abstains frequently, bluffs poorly
3. **Specter** — Strategic, analyzes patterns, votes late
4. **Phantom** — Chaotic, random accusations, unpredictable

All bot actions MUST pass Property 6 (Haunted Bot Action Validity).
