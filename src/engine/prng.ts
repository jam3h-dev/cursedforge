/**
 * src/engine/prng.ts
 * Pure deterministic PRNG utilities.
 * FORBIDDEN: Math.random(), Date.now(), global mutable state.
 */

// ---------------------------------------------------------------------------
// mulberry32 — fast, high-quality 32-bit seeded PRNG
// ---------------------------------------------------------------------------

/**
 * Returns a new PRNG function seeded at `seed`.
 * Each call to the returned function advances internal state via closure,
 * so the caller must NEVER share one instance across two independent streams;
 * use `hashSeed` to derive distinct per-purpose seeds instead.
 */
export function mulberry32(seed: number): () => number {
  let s = seed >>> 0; // ensure unsigned 32-bit
  return (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1) >>> 0;
    t = (t ^ (t + (Math.imul(t ^ (t >>> 7), t | 61) >>> 0))) >>> 0;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// hashSeed — deterministic 32-bit seed derivation (FNV-1a mix)
// Accepts any combination of numbers and strings so callers can write:
//   hashSeed(state.seed, state.stepCount, 'roles')
// and get a reproducible, well-distributed 32-bit integer.
// ---------------------------------------------------------------------------

export function hashSeed(...parts: Array<number | string>): number {
  // FNV-1a 32-bit basis
  let hash = 0x811c9dc5 >>> 0;
  for (const part of parts) {
    const str = typeof part === 'number' ? String(part) : part;
    for (let i = 0; i < str.length; i++) {
      hash = Math.imul(hash ^ str.charCodeAt(i), 0x01000193) >>> 0;
    }
    // Mix between parts to prevent commutative collisions
    hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b) >>> 0;
  }
  // Final avalanche
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x45d9f3b) >>> 0;
  hash ^= hash >>> 16;
  return hash >>> 0;
}

// ---------------------------------------------------------------------------
// Utility: shuffle an array in-place using mulberry32 (Fisher-Yates)
// ---------------------------------------------------------------------------

export function shuffleArray<T>(arr: T[], rng: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    // safe: j is always in [0, i]
    const tmp = arr[i] as T;
    arr[i] = arr[j] as T;
    arr[j] = tmp;
  }
  return arr;
}

// ---------------------------------------------------------------------------
// Utility: pick one element uniformly from a non-empty array
// Returns undefined for empty arrays; callers must guard.
// ---------------------------------------------------------------------------

export function pickOne<T>(arr: readonly T[], rng: () => number): T | undefined {
  if (arr.length === 0) return undefined;
  const idx = Math.floor(rng() * arr.length);
  return arr[idx];
}
