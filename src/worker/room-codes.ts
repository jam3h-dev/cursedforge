/**
 * src/worker/room-codes.ts
 * 4-letter room code generation and validation.
 * No ambiguous characters: I and O omitted to prevent confusion.
 *
 * Layer firewall: no Cloudflare/partyserver runtime imports.
 */

/** Unambiguous uppercase letters — no I or O. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

/**
 * Generates a 4-character room code from ROOM_CODE_ALPHABET.
 *
 * @param seedOrRandom - Optional seeded PRNG function (returns 0..1). When
 *   omitted the function uses crypto.getRandomValues for real randomness.
 *   Pass a seeded PRNG in tests for deterministic output.
 */
export function generateRoomCode(seedOrRandom?: () => number): string {
  const rng: () => number =
    seedOrRandom ??
    (() => {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      return (buf[0] ?? 0) / 0x100000000;
    });

  let code = '';
  for (let i = 0; i < 4; i++) {
    const idx = Math.floor(rng() * ROOM_CODE_ALPHABET.length) % ROOM_CODE_ALPHABET.length;
    code += ROOM_CODE_ALPHABET[idx] ?? ROOM_CODE_ALPHABET[0];
  }
  return code;
}

/** Returns true iff `code` is exactly 4 characters all drawn from ROOM_CODE_ALPHABET (no I or O). */
export function isValidRoomCode(code: string): boolean {
  return /^[ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/.test(code);
}
