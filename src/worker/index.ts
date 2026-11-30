/**
 * Server-authoritative ForgeRoomServer Durable Object
 * Embedded SQLite persistence, onAlarm() timers, secret redaction
 */

import type { Server, Connection } from 'partyserver';
import { routePartykitRequest } from 'partyserver';

export interface Env {
  ForgeRoomServer: DurableObjectNamespace;
  ASSETS: Fetcher;
  AI?: Fetcher;
}

export class ForgeRoomServer implements DurableObject {
  private state: DurableObjectState;
  private env: Env;

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    // Minimal stub - full implementation in Milestone 4
    return new Response('ForgeRoomServer stub', { status: 200 });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Health check
    if (url.pathname === '/api/health') {
      return Response.json({ ok: true, service: 'cursedforge' });
    }

    // Party room routing
    if (url.pathname.startsWith('/parties/')) {
      const response = await routePartykitRequest(request, env);
      if (response) return response;
    }

    // SPA fallback
    return env.ASSETS.fetch(request);
  },
};
