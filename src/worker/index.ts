/**
 * src/worker/index.ts
 * Cloudflare Worker entry point.
 *
 * Routes:
 *   GET  /api/health  → { ok: true, service: 'cursedforge' }
 *   POST /api/rooms   → { roomCode: string }
 *   /parties/*        → routePartykitRequest → ForgeRoomServer Durable Object
 *   *                 → env.ASSETS.fetch (SPA fallback)
 */

import { routePartykitRequest } from 'partyserver';
import { generateRoomCode } from './room-codes.js';
import type { AiBinding } from './workers-ai.js';

export { ForgeRoomServer } from './room-server.js';

export interface Env {
  ForgeRoomServer: DurableObjectNamespace;
  ASSETS: Fetcher;
  AI?: AiBinding;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Health check
    if (request.method === 'GET' && url.pathname === '/api/health') {
      return Response.json({ ok: true, service: 'cursedforge' });
    }

    // Room creation — returns a fresh 4-letter code
    if (request.method === 'POST' && url.pathname === '/api/rooms') {
      const roomCode = generateRoomCode();
      return Response.json({ roomCode });
    }

    // Party room routing → ForgeRoomServer Durable Object
    if (url.pathname.startsWith('/parties/')) {
      const response = await routePartykitRequest(request, env as unknown as Record<string, unknown>);
      if (response) return response;
    }

    // SPA fallback
    return env.ASSETS.fetch(request);
  },
};
