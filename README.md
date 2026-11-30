# CursedForge

> **Gothic Arcane Laboratory for Live Multiplayer Party Games with Formal Verification**  
> Built for Kiroween 2026 (Frankenstein Category + Best Startup Project)  
> By **JAM3H** ([jam3h.dev](https://jam3h.dev))

## Overview

**CursedForge** is a live multiplayer party-game laboratory that stitches together:

1. **Constrained 6-Node Visual Rule-Graph Editor** with 3 spooky one-click starter presets (`Séance of Suspects`, `Hexed Bluff`, `Cauldron Roulette`)
2. **In-Browser + CI Formal Verifier** powered by `fast-check` property-based testing with shrunk counterexample traces
3. **Zero-Login Multiplayer WebSocket Rooms** with 1-click Haunted AI Bots

Judges can go from landing page → verified preset → playable room with 3 Haunted Bots in **under 10 seconds** with zero login.

## Architecture (Frankenstein Category)

CursedForge demonstrates the **Frankenstein** pattern by combining:

- **React 19** + **Tailwind CSS v4** + **@xyflow/react** (visual rule-graph editor)
- **Zod** (schema validation) + **fast-check** (property-based testing)
- **Cloudflare Workers** + **SQLite Durable Objects** (stateful edge multiplayer)
- **partyserver** + **partysocket** (WebSocket rooms)
- **Web Audio API** (procedural SFX, zero external audio files)

All game logic is **pure, deterministic, and formally verified** to prevent infinite loops, deadlocks, and information leaks.

## Tech Stack

- **Frontend:** React 19, Tailwind CSS v4, @xyflow/react, lucide-react
- **Engine:** Zod schemas, fast-check PBT, pure deterministic reducer
- **Backend:** Cloudflare Workers, Durable Objects (SQLite), partyserver
- **Tooling:** Vite, TypeScript (strict), Vitest, Wrangler

## Haunted AI Bots

**Tier 1:** Deterministic seeded persona heuristics (<20ms, $0 forever)  
**Tier 2 (Optional):** Cloudflare Workers AI with 1200ms timeout fallback to Tier 1

Four distinct spooky personas playable solo in 1 click or mixed with human players in multi-tab/multi-device rooms.

## Aesthetic

**Gothic Arcane Laboratory:**
- Obsidian slate (`#09090b`)
- Ectoplasm emerald (`#10b981`) for verified properties
- Blood crimson (`#ef4444`) for shrunk counterexamples
- Arcane violet (`#8b5cf6`) for stitches
- WCAG AA contrast compliance

## Development

```bash
npm install
npm run dev          # Start local dev server
npm run typecheck    # Type checking
npm test             # Run all tests
npm test:pbt         # Run property-based tests only
npm run build        # Production build
npm run deploy       # Deploy to Cloudflare Workers
```

## Project Structure

```
src/
├── shared/      # Zod schemas, types, starter presets (zero imports)
├── engine/      # Pure deterministic compiler, reducer, bots, verifier
├── worker/      # ForgeRoomServer Durable Object, SQLite, onAlarm() timers
└── client/      # React Flow editor, verification drawer, party room UI
```

## Formal Verification

All game logic is verified with 7 explicit correctness properties:

1. **Deterministic Replay Equivalence**
2. **Bounded Termination (Zero Infinite Loops)**
3. **Deadlock Freedom Under Total Player Inactivity**
4. **Exhaustive curse_gate & Tie-Vote Totality**
5. **Information-Hiding / Secret Redaction Invariant**
6. **Haunted Bot Action Validity**
7. **RuleGraph Serialization & Preset Integrity**

## License

MIT License - Copyright (c) 2026 JAM3H (jam3h.dev)

## Kiroween 2026

**Category:** Frankenstein (Stitching Together Disparate Technologies)  
**Startup:** JAM3H / jam3h.dev  
**Demo:** [cursedforge.jam3h.dev](https://cursedforge.jam3h.dev) (post-deployment)
