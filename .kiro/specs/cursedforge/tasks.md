# CursedForge Implementation Tasks

## Milestone 1: Shared Layer + Starter Presets (Day 1)

- [x] 1. Create `src/shared/schemas.ts` with Zod schemas for `RuleGraph`, `RuleNode`, `RuleEdge`
  - [x] 1.1 Define `RuleGraphSchema` with min/max player count validation
  - [x] 1.2 Define discriminated union `RuleNodeSchema` for 6 node types
  - [x] 1.3 Define `RuleEdgeSchema` with optional `pass`/`fail` label validation
  - [x] 1.4 Export TypeScript types via `z.infer<typeof RuleGraphSchema>`

- [x] 2. Create `src/shared/presets.ts` with 3 starter presets
  - [x] 2.1 Define `PRESET_SEANCE_OF_SUSPECTS` (classic 2-curse-gate flow)
  - [x] 2.2 Define `PRESET_HEXED_BLUFF` (reverse psychology variant)
  - [x] 2.3 Define `PRESET_CAULDRON_ROULETTE` (high-chaos multi-elimination)
  - [x] 2.4 Validate all presets parse via `RuleGraphSchema.parse()`

- [x] 3. Create `tests/properties/preset-integrity.property.test.ts` (Property 7)
  - [x] 3.1 Verify all 3 presets parse without throwing
  - [x] 3.2 Verify JSON round-trip serialization is lossless
  - [x] 3.3 Run 250 fast-check iterations per preset

## Milestone 2: Engine Compiler + Deterministic Reducer (Day 1–2)

- [x] 4. Create `src/engine/compiler.ts` with `compileGraph()` and cycle analysis
  - [x] 4.1 Implement singleton `ritual_start` validation
  - [x] 4.2 Implement reachable `verdict_end` validation (BFS)
  - [x] 4.3 Implement exhaustive `curse_gate` outgoing edge validation
  - [x] 4.4 Implement cycle detection via Tarjan's SCC algorithm
  - [x] 4.5 Validate cycles contain at least one round-advancing node
  - [x] 4.6 Return `CompiledMachine` or `CompileError`

- [x] 5. Create `src/engine/prng.ts` with `mulberry32` seeded PRNG
  - [x] 5.1 Implement pure deterministic `mulberry32(seed)` function
  - [x] 5.2 Add unit tests verifying same seed produces same sequence

- [x] 6. Create `src/engine/reducer.ts` with `stepGame()` pure reducer
  - [x] 6.1 Implement `START_GAME` event handler (initialize state from compiled graph)
  - [x] 6.2 Implement `SUBMIT_PROMPT` event handler (store player submission)
  - [x] 6.3 Implement `CAST_VOTE` event handler (store player vote)
  - [x] 6.4 Implement `PHASE_TIMEOUT` event handler (apply AFK resolution)
  - [x] 6.5 Implement `ADVANCE_NODE` event handler (transition to next node)
  - [x] 6.6 Implement vote tie-breaking (`no_elimination`, `seeded_random`, `curse_all`)
  - [x] 6.7 Implement `curse_gate` condition evaluation (`cursed_majority`, `cursed_any`, `cursed_none`)
  - [x] 6.8 Enforce `maxSteps = maxRounds * (nodes.length + 2)` termination bound
  - [x] 6.9 Return NEW immutable `EngineState` (zero in-place mutations)

- [x] 7. Create `src/engine/verifier.ts` with `verifyRuleGraph()` PBT runner
  - [x] 7.1 Integrate `fast-check` to run all 7 properties
  - [x] 7.2 Return `VerificationReport` with shrunk counterexamples
  - [x] 7.3 Support optional `numRuns` parameter (default 250)

- [x] 8. Create `tests/properties/deterministic-replay.property.test.ts` (Property 1)
  - [x] 8.1 Generate valid event sequences via fast-check
  - [x] 8.2 Execute `stepGame` twice with identical inputs
  - [x] 8.3 Assert deeply equal final states

- [x] 9. Create `tests/properties/bounded-termination.property.test.ts` (Property 2)
  - [x] 9.1 Generate graphs with intentional cycles
  - [x] 9.2 Execute arbitrary event sequences up to `maxSteps`
  - [x] 9.3 Assert `phase === 'finished'` within bound

- [x] 10. Create `tests/properties/deadlock-freedom.property.test.ts` (Property 3)
  - [x] 10.1 Feed exclusively `PHASE_TIMEOUT` events from `START_GAME`
  - [x] 10.2 Assert monotonic progress without exceptions
  - [x] 10.3 Assert clean termination at `verdict_end`

- [x] 11. Create `tests/properties/curse-gate-totality.property.test.ts` (Property 4)
  - [x] 11.1 Generate arbitrary vote distributions (ties, abstentions)
  - [x] 11.2 Generate arbitrary `curse_gate` states
  - [x] 11.3 Assert `stepGame` resolves to valid next node ID

## Milestone 3: Bots + Secret Redaction (Day 2)

- [x] 12. Create `src/engine/bots.ts` with `chooseBotAction()` and 4 personas
  - [x] 12.1 Implement **Wraith** persona (aggressive, early voter)
  - [x] 12.2 Implement **Ghoul** persona (passive, frequent abstentions)
  - [x] 12.3 Implement **Specter** persona (strategic, late voter)
  - [x] 12.4 Implement **Phantom** persona (chaotic, random accusations)
  - [x] 12.5 Seed persona RNG from `hash(state.seed, botId, state.round)`
  - [x] 12.6 Ensure all bot actions complete in <20ms

- [x] 13. Create `src/engine/projection.ts` with `projectClientSnapshot()`
  - [x] 13.1 Redact other players' `secretRole` fields
  - [x] 13.2 Redact `revealedAuthorId` for submissions until `phase === 'finished'`
  - [x] 13.3 Return `ClientRoomSnapshot` with player-specific view

- [x] 14. Create `tests/properties/bot-action-validity.property.test.ts` (Property 6)
  - [x] 14.1 Generate arbitrary non-terminal states awaiting bot input
  - [x] 14.2 Invoke `chooseBotAction()` for each persona
  - [x] 14.3 Assert emitted event is legal via `stepGame`

- [x] 15. Create `tests/properties/secret-redaction.property.test.ts` (Property 5)
  - [x] 15.1 Generate arbitrary states with `phase !== 'finished'`
  - [x] 15.2 Invoke `projectClientSnapshot(state, playerA)`
  - [x] 15.3 Assert `playerB`'s secrets are null/undefined

## Milestone 4: Worker Layer + Durable Objects (Day 2–3)

- [x] 16. Create `src/worker/room-server.ts` with `ForgeRoomServer` Durable Object
  - [x] 16.1 Implement `partyserver` `Server` class interface
  - [x] 16.2 Initialize embedded SQLite schema for room persistence
  - [x] 16.3 Implement `onConnect()` with `sessionToken` authentication
  - [x] 16.4 Implement `onMessage()` with event validation and state updates
  - [x] 16.5 Implement `onAlarm()` for phase timeouts and bot turns
  - [x] 16.6 Broadcast `ClientRoomSnapshot` via `projectClientSnapshot()` before WebSocket send

- [x] 17. Create `src/worker/room-codes.ts` with 4-letter code generation
  - [x] 17.1 Generate collision-resistant uppercase codes (e.g., `GHST`)
  - [x] 17.2 Validate code format on join requests

- [x] 18. Create `src/worker/workers-ai.ts` with optional Tier 2 AI integration
  - [x] 18.1 Wrap `env.AI` calls with 1200ms timeout
  - [x] 18.2 Return flavor quip or fall back to Tier 1 on error/timeout
  - [x] 18.3 Ensure zero blocking of core game logic

- [x] 19. Create `tests/integration/room-lifecycle.test.ts`
  - [x] 19.1 Test room creation with solo + 3 bots
  - [x] 19.2 Test multi-player join via 4-letter code
  - [x] 19.3 Test tab reconnect via `sessionToken`
  - [x] 19.4 Test phase timeout auto-advancement

## Milestone 5: Client Layer + Laboratory Editor (Day 3)

- [x] 20. Create `src/client/components/LaboratoryEditor.tsx` with @xyflow/react
  - [x] 20.1 Render custom 6 node types with Gothic styling
  - [x] 20.2 Implement preset dropdown switcher
  - [x] 20.3 Implement "⚡ Verify Stitch" button triggering Web Worker verification
  - [x] 20.4 Highlight compile errors and failing nodes in red

- [x] 21. Create `src/client/components/VerificationDrawer.tsx`
  - [x] 21.1 Display `VerificationReport` with 7 property results
  - [x] 21.2 Render shrunk counterexample with replay controls
  - [x] 21.3 Implement "💥 Inject Deadlock" button (mutate graph to trigger Property 2 failure)
  - [x] 21.4 Use `lucide-react` icons for pass/fail indicators

- [x] 22. Create `src/client/components/PartyRoomUI.tsx`
  - [x] 22.1 Implement "👻 Solo Play + 3 Haunted Bots" button
  - [x] 22.2 Implement room code input and join flow
  - [x] 22.3 Render `ClientRoomSnapshot` with phase/round display
  - [x] 22.4 Implement submission and voting UI with phase-specific forms
  - [x] 22.5 Display player roster with bot personas and cursed status

- [x] 23. Create `src/client/audio/sfx.ts` with procedural Web Audio SFX
  - [x] 23.1 Generate "phase advance" tone (rising oscillator)
  - [x] 23.2 Generate "curse applied" tone (descending distorted oscillator)
  - [x] 23.3 Generate "vote cast" tone (short blip)
  - [x] 23.4 Seed audio parameters from game state for reproducibility

- [x] 24. Create `src/client/workers/verifier.worker.ts`
  - [x] 24.1 Import `verifyRuleGraph` from `src/engine`
  - [x] 24.2 Execute PBT in Web Worker to avoid blocking UI
  - [x] 24.3 Post `VerificationReport` back to main thread

## Milestone 6: Production Build + Deployment (Day 4)

- [ ] 25. Run production build validation
  - [ ] 25.1 Execute `npm run typecheck` (zero errors)
  - [ ] 25.2 Execute `npm test` (all properties pass)
  - [ ] 25.3 Execute `npm run build` (clean Vite + Worker build)

- [ ] 26. Deploy to Cloudflare Workers
  - [ ] 26.1 Configure custom domain `cursedforge.jam3h.dev` in Cloudflare dashboard
  - [ ] 26.2 Execute `npm run deploy` (Wrangler deploy)
  - [ ] 26.3 Verify `/api/health` returns `{ ok: true, service: "cursedforge" }`

- [ ] 27. End-to-end multi-tab smoke test
  - [ ] 27.1 Open tab A, create solo + 3 bots room
  - [ ] 27.2 Open tab B, join via 4-letter code
  - [ ] 27.3 Play through one full round with mixed human/bot players
  - [ ] 27.4 Verify secret roles remain hidden until `verdict_end`

- [ ] 28. Polish Devpost demo script
  - [ ] 28.1 Write 60-second narration script
  - [ ] 28.2 Record screen capture showing 10-second onboarding flow
  - [ ] 28.3 Record verification drawer with intentional deadlock injection
  - [ ] 28.4 Record multi-tab multiplayer with Haunted Bots

## Optional Gate: Kiro Crew Workflow (Day 3 Stretch ONLY)

- [ ] 29. If Milestones 1–5 deployed & green, create `.kiro/crew/forge-crew.md`
  - [ ] 29.1 Define 3-agent crew: GraphDesigner, PropertyVerifier, BotTuner
  - [ ] 29.2 Implement graph generation workflow via crew handoff
  - [ ] 29.3 Document crew invocation in README

---

**Task Completion Tracking:** Mark tasks `[x]` as completed via Kiro CLI or manual editing.
