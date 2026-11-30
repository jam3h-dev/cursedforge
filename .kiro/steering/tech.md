---
inclusion: always
---

# Tech Stack & Architecture Constraints

## Locked Stack

- **Frontend:** React 19, Tailwind CSS v4, @xyflow/react, lucide-react
- **Validation:** Zod (runtime schema validation)
- **Verification:** fast-check (property-based testing), Vitest
- **Backend:** Cloudflare Workers + SQLite Durable Objects
- **Multiplayer:** partyserver + partysocket (WebSocket rooms)
- **Audio:** Web Audio API (procedural SFX, zero external audio files)
- **Build:** Vite, TypeScript (strict mode), Wrangler

## Haunted AI Bots

**Tier 1: Deterministic Seeded Persona Heuristics**
- Zero external API dependency
- <20ms response time
- $0 cost forever (runs through Jan 29, 2027 and beyond)
- Pure deterministic logic seeded by room + player + round state

**Tier 2 (Optional): Cloudflare Workers AI**
- Accessed via `env.AI` binding
- Strict 1200ms timeout
- Falls back silently to Tier 1 on timeout/error
- Used for flavor text quips only, never core game logic

## Bot Personas (4 Distinct Archetypes)

1. **Wraith** — Paranoid, votes aggressively, accuses early
2. **Ghoul** — Passive, abstains frequently, bluffs poorly
3. **Specter** — Strategic, analyzes patterns, votes late
4. **Phantom** — Chaotic, random accusations, unpredictable

All personas use the same deterministic seeded PRNG (`mulberry32`) for reproducibility and testing.

## Cloudflare Workers Architecture

- **Worker Entry:** `src/worker/index.ts` routes `/parties/*` to Durable Object, `/api/health` to health check, all else to SPA assets
- **ForgeRoomServer:** Durable Object class using `partyserver` + embedded SQLite for room persistence
- **onAlarm():** Scheduled timers for phase timeouts and bot turn execution
- **Secret Redaction:** Per-player `ClientRoomSnapshot` projection hides roles/submissions until `verdict_end`

## TypeScript Strictness

- `strict: true`
- `noUncheckedIndexedAccess: true`
- `noEmit: true` (Vite handles bundling)
- Zero `@ts-ignore` or `any` types in production code

## Zero External Audio Files

All SFX generated procedurally via Web Audio API:
- Oscillator nodes for tones
- Gain envelopes for volume shaping
- Filters for timbre modification
- Seeded parameters for reproducible "spooky" sounds
