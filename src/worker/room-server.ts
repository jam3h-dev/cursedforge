/**
 * src/worker/room-server.ts
 * ForgeRoomServer — thin partyserver Durable Object adapter.
 *
 * This file IS allowed to import partyserver and cloudflare:workers because
 * it is never imported by Vitest tests. All testable logic lives in
 * RoomCoordinator (room-coordinator.ts).
 *
 * static options = { hibernate: true } — connection state survives restarts.
 */

import { Server, type Connection } from 'partyserver';
import { RoomCoordinator, type RoomStore, type AlarmScheduler, type ClientConnection } from './room-coordinator.js';
import type { AiBinding } from './workers-ai.js';

// ---------------------------------------------------------------------------
// Env
// ---------------------------------------------------------------------------

export interface Env {
  ForgeRoomServer: DurableObjectNamespace<ForgeRoomServer>;
  ASSETS: Fetcher;
  AI?: AiBinding;
}

// ---------------------------------------------------------------------------
// partyserver sql-backed RoomStore
// partyserver exposes sql as a tagged template method, not an object.
// We store everything as a single JSON blob keyed by roomCode for simplicity.
// ---------------------------------------------------------------------------

type SqlFn = <T = Record<string, string | number | boolean | null>>(
  strings: TemplateStringsArray,
  ...values: (string | number | boolean | null)[]
) => T[];

class SqliteRoomStore implements RoomStore {
  private sql: SqlFn;

  constructor(sql: SqlFn) {
    this.sql = sql;
    // Ensure the KV table exists
    this.sql`
      CREATE TABLE IF NOT EXISTS room_kv (
        key   TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      )
    `;
  }

  get(key: string): string | null {
    const rows = this.sql<{ value: string }>`
      SELECT value FROM room_kv WHERE key = ${key}
    `;
    return rows[0]?.value ?? null;
  }

  set(key: string, value: string): void {
    this.sql`
      INSERT INTO room_kv (key, value) VALUES (${key}, ${value})
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `;
  }

  delete(key: string): void {
    this.sql`DELETE FROM room_kv WHERE key = ${key}`;
  }
}

// ---------------------------------------------------------------------------
// DurableObjectStorage-backed AlarmScheduler
// ---------------------------------------------------------------------------

class DurableObjectAlarmScheduler implements AlarmScheduler {
  private storage: DurableObjectStorage;

  constructor(storage: DurableObjectStorage) {
    this.storage = storage;
  }

  setAlarm(timestampMs: number): void {
    void this.storage.setAlarm(timestampMs);
  }

  cancelAlarm(): void {
    void this.storage.deleteAlarm();
  }
}

// ---------------------------------------------------------------------------
// partyserver Connection → ClientConnection adapter
// Wires conn.state for per-connection playerId survival across DO hibernation.
// ---------------------------------------------------------------------------

function adaptConnection(conn: Connection): ClientConnection {
  return {
    id: conn.id,
    send(msg: string): void {
      conn.send(msg);
    },
    getPlayerId(): string | null {
      const state = conn.state as { playerId?: string } | null;
      return state?.playerId ?? null;
    },
    setPlayerId(id: string): void {
      conn.setState({ ...(conn.state as object ?? {}), playerId: id });
    },
  };
}

// ---------------------------------------------------------------------------
// ForgeRoomServer
// ---------------------------------------------------------------------------

export class ForgeRoomServer extends Server<Env> {
  static options = { hibernate: true };

  private coordinator!: RoomCoordinator;

  onStart(): void {
    const store = new SqliteRoomStore(this.sql.bind(this) as SqlFn);
    const scheduler = new DurableObjectAlarmScheduler(this.ctx.storage);
    this.coordinator = new RoomCoordinator(store, scheduler, this.env.AI);
  }

  get roomCode(): string {
    // The DO name is the room code (set via routePartykitRequest)
    return this.name ?? 'UNKN';
  }

  private allClientConnections(): ClientConnection[] {
    return [...this.getConnections()].map(adaptConnection);
  }

  onConnect(conn: Connection): void {
    this.coordinator.handleConnect(
      adaptConnection(conn),
      this.allClientConnections(),
      this.roomCode,
    );
  }

  onMessage(conn: Connection, message: string): void {
    this.coordinator.handleMessage(
      adaptConnection(conn),
      message,
      this.allClientConnections(),
      this.roomCode,
    );
  }

  onClose(_conn: Connection): void {
    // Connection gone — coordinator handles reconnects via sessionToken.
  }

  async onAlarm(): Promise<void> {
    await this.coordinator.handleAlarm(
      Date.now(),
      this.allClientConnections(),
      this.roomCode,
    );
  }
}
