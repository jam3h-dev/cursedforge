/**
 * src/worker/workers-ai.ts
 * Optional Tier 2 AI integration via Cloudflare Workers AI.
 *
 * Hard contract:
 *  - If `ai` is undefined, return `params.fallbackText` immediately.
 *  - Otherwise race ai.run() against a strict timeout (default 1200 ms).
 *  - Any error, timeout, or empty response silently returns fallbackText.
 *  - Output is trimmed and clamped to 1–240 characters.
 *  - NEVER throws — always returns a string.
 *  - NEVER blocks core game logic.
 *
 * Layer firewall: no Cloudflare runtime value imports (interface only).
 */

import type { BotPersona } from '../shared/index.js';

/** Minimal interface that matches env.AI from Workers AI binding. */
export interface AiBinding {
  run(
    model: string,
    input: Record<string, unknown>,
    options?: unknown,
  ): Promise<unknown>;
}

export interface EnhanceBotPromptParams {
  persona: BotPersona;
  fallbackText: string;
  round: number;
  promptText: string;
  timeoutMs?: number;
}

/**
 * Optionally enriches a bot's submission content with an AI-generated quip.
 * Falls back to `params.fallbackText` on any failure path.
 */
export async function enhanceBotPromptWithWorkersAi(
  ai: AiBinding | undefined,
  params: EnhanceBotPromptParams,
): Promise<string> {
  if (!ai) return params.fallbackText;

  const { persona, fallbackText, round, promptText, timeoutMs = 1200 } = params;

  const systemPrompt =
    `You are a ${persona} ghost in a gothic social deduction game called CursedForge. ` +
    `It is round ${round}. Respond in character with a single short, spooky sentence ` +
    `(max 240 characters). Do not explain yourself or break character.`;

  const userPrompt = `Game prompt: "${promptText}"\nWhat do you say?`;

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(() => reject(new Error('ai_timeout')), timeoutMs);
  });

  try {
    const result = await Promise.race([
      ai.run(
        '@cf/meta/llama-3.1-8b-instruct-fast',
        {
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          max_tokens: 80,
        },
        { gateway: { skipCache: false } },
      ),
      timeoutPromise,
    ]);

    clearTimeout(timeoutHandle);

    // Workers AI returns { response: string } for chat models
    const raw =
      typeof result === 'object' &&
      result !== null &&
      'response' in result &&
      typeof (result as { response: unknown }).response === 'string'
        ? ((result as { response: string }).response as string).trim()
        : '';

    if (raw.length === 0) return fallbackText;

    // Clamp to 240 chars max
    return raw.length > 240 ? raw.slice(0, 240) : raw;
  } catch {
    clearTimeout(timeoutHandle);
    return fallbackText;
  }
}
