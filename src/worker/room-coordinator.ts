/**
 * src/worker/room-coordinator.ts
 * Server-authoritative room state machine — zero "cloudflare:workers" or
 * "partyserver" runtime imports so this module runs cleanly in Vitest Node.
 *
 * Layer firewall: imports only src/shared, src/engine, and src/worker peer
 * modules (room-codes, workers-ai). No DOM, no Cloudflare, no partyserver.
 *
 * Fix 1 (Hibernation Amnesia): connIdToPlayerId is persisted to RoomStore
 *   under 'connBindings' and restored on loadRoom. ClientConnection optionally
 *   exposes getPlayerId()/setPlayerId() so the DO adapter can read/write
 *   per-connection state (conn.state) for even faster access after hibernation.
 *
 * Fix 2 (deadlineMs / eligibility): deadlineMs is computed and stored when
 *   entering ANY new interactive node — BEFORE the hasEligibleBot fast-path
 *   returns. eligibleBots in handleAlarm and _scheduleNextAlarm mirror
 *   reducer.ts eligibleActors: if no uncursed-active players exist, cursed
 *   active bots remain eligible.
 */

import {
  PRESET_SEANCE_OF_SUSPECTS,
  RuleGraphSchema,
  ClientToServerMessageSchema,
  type RuleGraph,
  type ClientRoomSnapshot,
  type ServerToClientMessage,
  type ClientToServerMessage,
  type BotPersona,
} from '../shared/index.js';

import {
  compileGraph,
  isCompileError,
  createInitialState,
  stepGame,
  chooseBotAction,
  projectClientSnapshot,
  BOT_PERSONAS,
  type CompiledMachine,
  type EngineState,
  type Player,
} from '../engine/index.js';

import { enhanceBotPromptWithWorkersAi, type AiBinding } from './workers-ai.js';

// ---------------------------------------------------------------------------
// Injected interfaces
// ---------------------------------------------------------------------------

export interface RoomStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  delete(key: string): void;
}

export interface ClientConnection {
  id: string;
  send(msg: string): void;
  /** Optional: read playerId from per-connection state (DO hibernate survival). */
  getPlayerId?: () => string | null;
  /** Optional: write playerId to per-connection state (DO hibernate survival). */
  setPlayerId?: (id: string) => void;
}

export interface AlarmScheduler {
  setAlarm(timestampMs: number): void;
  cancelAlarm(): void;
}

// ---------------------------------------------------------------------------
// Persistence helpers — EngineState ↔ JSON
// ---------------------------------------------------------------------------

interface SerializedEngineState {
  phase: EngineState['phase'];
  currentNodeId: string;
  round: number;
  stepCount: number;
  cursedPlayers: string[];
  players: EngineState['players'];
  submissions: [string, { playerId: string; content: string; revealedAuthorId: string | null }][];
  votes: [string, string][];
  history: EngineState['history'];
  seed: number;
  logicalTime: number;
  winnerGroup: string | null;
}

function serializeState(state: EngineState): string {
  const s: SerializedEngineState = {
    phase: state.phase,
    currentNodeId: state.currentNodeId,
    round: state.round,
    stepCount: state.stepCount,
    cursedPlayers: [...state.cursedPlayers],
    players: state.players,
    submissions: [...state.submissions.entries()].map(([k, v]) => [k, v]),
    votes: [...state.votes.entries()],
    history: state.history,
    seed: state.seed,
    logicalTime: state.logicalTime,
    winnerGroup: state.winnerGroup,
  };
  return JSON.stringify(s);
}

function deserializeState(json: string): EngineState {
  const s = JSON.parse(json) as SerializedEngineState;
  return {
    phase: s.phase,
    currentNodeId: s.currentNodeId,
    round: s.round,
    stepCount: s.stepCount,
    cursedPlayers: new Set(s.cursedPlayers),
    players: s.players,
    submissions: new Map(s.submissions),
    votes: new Map(s.votes),
    history: s.history,
    seed: s.seed,
    logicalTime: s.logicalTime,
    winnerGroup: s.winnerGroup,
  };
}

// ---------------------------------------------------------------------------
// In-memory room state shape
// ---------------------------------------------------------------------------

interface RoomData {
  roomCode: string;
  ruleGraph: RuleGraph;
  compiled: CompiledMachine | null;
  engineState: EngineState | null;
  hostPlayerId: string | null;
  deadlineMs: number | null;
  sessions: Map<string, string>;        // sessionToken → playerId
  lobbyPlayers: Map<string, Player>;    // playerId → Player
}

// ---------------------------------------------------------------------------
// Spooky bot names
// ---------------------------------------------------------------------------

const BOT_NAMES: Record<BotPersona, string> = {
  wraith: 'Baron Wraith',
  ghoul: 'Lady Ghoul',
  specter: 'Lord Specter',
  phantom: 'Crypt Phantom',
};

function makeBotNameCounters(): Record<BotPersona, number> {
  return { wraith: 0, ghoul: 0, specter: 0, phantom: 0 };
}

// ---------------------------------------------------------------------------
// eligibleBots — mirrors reducer.ts eligibleActors logic for bots
// If no uncursed-active players exist, active cursed bots remain eligible.
// ---------------------------------------------------------------------------

function eligibleBotsForPhase(
  state: EngineState,
  nodeType: 'prompt_phase' | 'vote_tally',
): readonly Player[] {
  const uncursedActive = state.players.filter(
    (p) => p.isBot && p.isActive && !state.cursedPlayers.has(p.id),
  );
  const pool =
    uncursedActive.length > 0
      ? uncursedActive
      : state.players.filter((p) => p.isBot && p.isActive);

  return pool.filter((p) =>
    nodeType === 'prompt_phase'
      ? !state.submissions.has(p.id)
      : !state.votes.has(p.id),
  );
}

// ---------------------------------------------------------------------------
// RoomCoordinator
// ---------------------------------------------------------------------------

export class RoomCoordinator {
  private store: RoomStore;
  private alarm: AlarmScheduler;
  private ai: AiBinding | undefined;

  private room: RoomData | null = null;

  /**
   * FIX 1: connIdToPlayerId is BOTH kept in memory (fast) AND persisted to
   * RoomStore under 'connBindings'. On DO wake-from-hibernation a brand-new
   * RoomCoordinator hydrates it from the store, so connections that existed
   * before hibernation can still submit/vote without re-sending JOIN.
   */
  private connIdToPlayerId = new Map<string, string>();

  private botNameCounters = makeBotNameCounters();

  constructor(store: RoomStore, alarm: AlarmScheduler, ai?: AiBinding) {
    this.store = store;
    this.alarm = alarm;
    this.ai = ai;
  }

  // -------------------------------------------------------------------------
  // Bot name helper
  // -------------------------------------------------------------------------

  private botNameFor(persona: BotPersona): string {
    const count = this.botNameCounters[persona]++;
    return count === 0 ? BOT_NAMES[persona] : `${BOT_NAMES[persona]} ${count + 1}`;
  }

  // -------------------------------------------------------------------------
  // connIdToPlayerId resolution — tries (in order):
  //   1. in-memory map (fastest, always populated after JOIN in same lifetime)
  //   2. per-connection state (conn.getPlayerId) set by DO adapter after bind
  //   3. persisted 'connBindings' in store (survives DO hibernation)
  // -------------------------------------------------------------------------

  private resolvePlayerId(conn: ClientConnection): string | null {
    // 1. In-memory
    const mem = this.connIdToPlayerId.get(conn.id);
    if (mem) return mem;

    // 2. Per-connection state (DO hibernate survival via conn.state)
    const fromState = conn.getPlayerId?.();
    if (fromState) {
      this.connIdToPlayerId.set(conn.id, fromState); // repopulate memory
      return fromState;
    }

    // 3. Persisted connBindings
    const raw = this.store.get('connBindings');
    if (raw) {
      const bindings = JSON.parse(raw) as [string, string][];
      for (const [cid, pid] of bindings) {
        if (cid === conn.id) {
          this.connIdToPlayerId.set(conn.id, pid);
          return pid;
        }
      }
    }

    return null;
  }

  private bindConn(conn: ClientConnection, playerId: string): void {
    this.connIdToPlayerId.set(conn.id, playerId);
    conn.setPlayerId?.(playerId);
    // Persist connBindings (merge with existing to support multiple connections)
    const existing = new Map(
      (() => {
        const raw = this.store.get('connBindings');
        return raw ? (JSON.parse(raw) as [string, string][]) : [];
      })(),
    );
    existing.set(conn.id, playerId);
    this.store.set('connBindings', JSON.stringify([...existing.entries()]));
  }

  // -------------------------------------------------------------------------
  // Persistence
  // -------------------------------------------------------------------------

  private saveRoom(): void {
    if (!this.room) return;
    this.store.set('roomCode', this.room.roomCode);
    this.store.set('ruleGraph', JSON.stringify(this.room.ruleGraph));
    this.store.set('hostPlayerId', this.room.hostPlayerId ?? '');
    this.store.set('deadlineMs', this.room.deadlineMs != null ? String(this.room.deadlineMs) : '');
    this.store.set('sessions', JSON.stringify([...this.room.sessions.entries()]));
    this.store.set('lobbyPlayers', JSON.stringify([...this.room.lobbyPlayers.values()]));
    if (this.room.engineState !== null) {
      this.store.set('engineState', serializeState(this.room.engineState));
    } else {
      this.store.delete('engineState');
    }
  }

  private loadRoom(roomCode: string): RoomData {
    if (this.room) return this.room;

    const rawGraph = this.store.get('ruleGraph');
    const ruleGraph: RuleGraph = rawGraph
      ? (JSON.parse(rawGraph) as RuleGraph)
      : PRESET_SEANCE_OF_SUSPECTS;

    const rawSessions = this.store.get('sessions');
    const sessions: Map<string, string> = rawSessions
      ? new Map(JSON.parse(rawSessions) as [string, string][])
      : new Map();

    const rawLobbyPlayers = this.store.get('lobbyPlayers');
    const lobbyPlayers: Map<string, Player> = rawLobbyPlayers
      ? new Map((JSON.parse(rawLobbyPlayers) as Player[]).map((p) => [p.id, p]))
      : new Map();

    const rawEngineState = this.store.get('engineState');
    const engineState: EngineState | null = rawEngineState
      ? deserializeState(rawEngineState)
      : null;

    const rawDeadlineMs = this.store.get('deadlineMs');
    const deadlineMs = rawDeadlineMs && rawDeadlineMs !== '' ? Number(rawDeadlineMs) : null;

    const rawHost = this.store.get('hostPlayerId');
    const hostPlayerId = rawHost && rawHost !== '' ? rawHost : null;

    let compiled: CompiledMachine | null = null;
    if (engineState !== null) {
      const result = compileGraph(ruleGraph);
      compiled = isCompileError(result) ? null : result;
    }

    // FIX 1: hydrate connIdToPlayerId from persisted connBindings
    const rawBindings = this.store.get('connBindings');
    if (rawBindings) {
      for (const [cid, pid] of JSON.parse(rawBindings) as [string, string][]) {
        this.connIdToPlayerId.set(cid, pid);
      }
    }

    this.room = { roomCode, ruleGraph, compiled, engineState, hostPlayerId, deadlineMs, sessions, lobbyPlayers };
    return this.room;
  }

  // -------------------------------------------------------------------------
  // Snapshot broadcasting
  // -------------------------------------------------------------------------

  private sendSnapshot(connections: readonly ClientConnection[], roomCode: string): void {
    if (!this.room) return;
    const { engineState, compiled, lobbyPlayers, hostPlayerId, deadlineMs } = this.room;

    if (engineState === null || compiled === null) {
      const players = [...lobbyPlayers.values()].map((p) => ({
        id: p.id, name: p.name, isBot: p.isBot, botPersona: p.botPersona,
        secretRole: null, isActive: p.isActive, isCursed: false,
      }));
      const lobbySnapshot: ClientRoomSnapshot = {
        roomCode, phase: 'lobby', currentNodeId: 'lobby',
        currentNodeLabel: 'Lobby', currentNodeType: 'ritual_start',
        round: 0, stepCount: 0, players, cursedPlayerIds: [],
        submissions: [], canSubmit: false, canVote: false,
        winnerGroup: null, promptText: null, deadlineMs: null, hostPlayerId,
      };
      const msg = JSON.stringify({ type: 'SNAPSHOT', snapshot: lobbySnapshot } satisfies ServerToClientMessage);
      for (const conn of connections) conn.send(msg);
      return;
    }

    for (const conn of connections) {
      const playerId = this.resolvePlayerId(conn);
      if (!playerId) continue;
      const base = projectClientSnapshot(compiled, engineState, playerId, roomCode);
      const snapshot: ClientRoomSnapshot = { ...base, deadlineMs, hostPlayerId };
      conn.send(JSON.stringify({ type: 'SNAPSHOT', snapshot } satisfies ServerToClientMessage));
    }
  }

  // -------------------------------------------------------------------------
  // handleConnect
  // -------------------------------------------------------------------------

  handleConnect(conn: ClientConnection, connections: readonly ClientConnection[], roomCode: string): void {
    this.loadRoom(roomCode);
    this.sendSnapshot(connections, roomCode);
  }

  // -------------------------------------------------------------------------
  // handleMessage
  // -------------------------------------------------------------------------

  handleMessage(
    conn: ClientConnection,
    rawMsg: string,
    connections: readonly ClientConnection[],
    roomCode: string,
  ): void {
    const room = this.loadRoom(roomCode);

    let parsed: ClientToServerMessage;
    try {
      const raw: unknown = JSON.parse(rawMsg);
      const result = ClientToServerMessageSchema.safeParse(raw);
      if (!result.success) {
        conn.send(JSON.stringify({ type: 'ERROR', code: 'INVALID_MESSAGE', message: 'Invalid message format' } satisfies ServerToClientMessage));
        return;
      }
      parsed = result.data;
    } catch {
      conn.send(JSON.stringify({ type: 'ERROR', code: 'INVALID_JSON', message: 'Malformed JSON' } satisfies ServerToClientMessage));
      return;
    }

    switch (parsed.type) {
      case 'JOIN':
        this._handleJoin(conn, parsed.playerName, parsed.sessionToken, connections, roomCode, room);
        break;
      case 'ADD_BOT':
        this._handleAddBot(conn, parsed.persona, connections, roomCode, room);
        break;
      case 'START_GAME':
        this._handleStartGame(conn, parsed.seed, parsed.botCount, parsed.graph as RuleGraph | undefined, connections, roomCode, room);
        break;
      case 'SUBMIT_PROMPT':
        this._handleSubmitPrompt(conn, parsed.content, connections, roomCode, room);
        break;
      case 'CAST_VOTE':
        this._handleCastVote(conn, parsed.targetId, connections, roomCode, room);
        break;
    }
  }

  // -------------------------------------------------------------------------
  // JOIN
  // -------------------------------------------------------------------------

  private _handleJoin(
    conn: ClientConnection, playerName: string, sessionToken: string | undefined,
    connections: readonly ClientConnection[], roomCode: string, room: RoomData,
  ): void {
    if (sessionToken) {
      const existingPlayerId = room.sessions.get(sessionToken);
      if (existingPlayerId) {
        const existingLobbyPlayer = room.lobbyPlayers.get(existingPlayerId);
        if (existingLobbyPlayer && (room.engineState?.phase ?? 'lobby') === 'lobby' && playerName.trim()) {
          room.lobbyPlayers.set(existingPlayerId, { ...existingLobbyPlayer, name: playerName.trim() });
          this.saveRoom();
        }
        this.bindConn(conn, existingPlayerId);
        conn.send(JSON.stringify({ type: 'SESSION_TOKEN', token: sessionToken, playerId: existingPlayerId } satisfies ServerToClientMessage));
        this.sendSnapshot(connections, roomCode);
        return;
      }
    }

    const phase = room.engineState?.phase ?? 'lobby';
    if (phase !== 'lobby') {
      conn.send(JSON.stringify({ type: 'ERROR', code: 'ROOM_LOCKED', message: 'Game already in progress. Rejoin with a session token.' } satisfies ServerToClientMessage));
      return;
    }

    const currentPlayers = [...room.lobbyPlayers.values()];
    if (currentPlayers.length >= room.ruleGraph.config.maxPlayers) {
      conn.send(JSON.stringify({ type: 'ERROR', code: 'ROOM_LOCKED', message: 'Room is full.' } satisfies ServerToClientMessage));
      return;
    }

    const playerId = `player-${crypto.randomUUID()}`;
    const newToken = crypto.randomUUID();
    const isFirst = currentPlayers.length === 0;

    room.lobbyPlayers.set(playerId, { id: playerId, name: playerName, isBot: false, isActive: true });
    room.sessions.set(newToken, playerId);
    if (isFirst) room.hostPlayerId = playerId;

    this.bindConn(conn, playerId);
    this.saveRoom();

    conn.send(JSON.stringify({ type: 'SESSION_TOKEN', token: newToken, playerId } satisfies ServerToClientMessage));
    this.sendSnapshot(connections, roomCode);
  }

  // -------------------------------------------------------------------------
  // ADD_BOT
  // -------------------------------------------------------------------------

  private _handleAddBot(
    conn: ClientConnection, persona: BotPersona,
    connections: readonly ClientConnection[], roomCode: string, room: RoomData,
  ): void {
    const phase = room.engineState?.phase ?? 'lobby';
    if (phase !== 'lobby') {
      conn.send(JSON.stringify({ type: 'ERROR', code: 'ROOM_LOCKED', message: 'Cannot add bots after game has started.' } satisfies ServerToClientMessage));
      return;
    }
    if ([...room.lobbyPlayers.values()].length >= room.ruleGraph.config.maxPlayers) {
      conn.send(JSON.stringify({ type: 'ERROR', code: 'ROOM_FULL', message: 'Room is full.' } satisfies ServerToClientMessage));
      return;
    }
    const botId = `bot-${crypto.randomUUID()}`;
    room.lobbyPlayers.set(botId, { id: botId, name: this.botNameFor(persona), isBot: true, botPersona: persona, isActive: true });
    this.saveRoom();
    this.sendSnapshot(connections, roomCode);
  }

  // -------------------------------------------------------------------------
  // START_GAME
  // -------------------------------------------------------------------------

  private _handleStartGame(
    conn: ClientConnection, seed: number, botCount: number, customGraph: unknown,
    connections: readonly ClientConnection[], roomCode: string, room: RoomData,
  ): void {
    if ((room.engineState?.phase ?? 'lobby') !== 'lobby') {
      conn.send(JSON.stringify({ type: 'ERROR', code: 'GAME_ALREADY_STARTED', message: 'Game is already in progress.' } satisfies ServerToClientMessage));
      return;
    }

    let ruleGraph = room.ruleGraph;
    if (customGraph !== undefined && customGraph !== null) {
      const graphParse = RuleGraphSchema.safeParse(customGraph);
      if (!graphParse.success) {
        conn.send(JSON.stringify({ type: 'ERROR', code: 'INVALID_GRAPH', message: 'Provided graph failed schema validation.' } satisfies ServerToClientMessage));
        return;
      }
      const compileResult = compileGraph(graphParse.data);
      if (isCompileError(compileResult)) {
        conn.send(JSON.stringify({ type: 'ERROR', code: 'INVALID_GRAPH', message: `Graph compile error: ${compileResult.message}` } satisfies ServerToClientMessage));
        return;
      }
      ruleGraph = graphParse.data;
      room.ruleGraph = ruleGraph;
    }

    const compileResult = compileGraph(ruleGraph);
    if (isCompileError(compileResult)) {
      conn.send(JSON.stringify({ type: 'ERROR', code: 'INVALID_GRAPH', message: compileResult.message } satisfies ServerToClientMessage));
      return;
    }
    const compiled = compileResult;

    this.botNameCounters = makeBotNameCounters();
    let personaIndex = 0;
    let botsAdded = 0;
    while (botsAdded < botCount && [...room.lobbyPlayers.values()].length < ruleGraph.config.maxPlayers) {
      const persona = BOT_PERSONAS[personaIndex % BOT_PERSONAS.length] ?? 'phantom';
      personaIndex++;
      const botId = `bot-${crypto.randomUUID()}`;
      room.lobbyPlayers.set(botId, { id: botId, name: this.botNameFor(persona), isBot: true, botPersona: persona, isActive: true });
      botsAdded++;
    }

    let allPlayers = [...room.lobbyPlayers.values()];
    if (allPlayers.length < ruleGraph.config.minPlayers) {
      if (botCount > 0) {
        while (allPlayers.length < ruleGraph.config.minPlayers) {
          const persona = BOT_PERSONAS[personaIndex % BOT_PERSONAS.length] ?? 'phantom';
          personaIndex++;
          const botId = `bot-${crypto.randomUUID()}`;
          const bot: Player = { id: botId, name: this.botNameFor(persona), isBot: true, botPersona: persona, isActive: true };
          room.lobbyPlayers.set(botId, bot);
          allPlayers.push(bot);
        }
      } else {
        conn.send(JSON.stringify({ type: 'ERROR', code: 'NOT_ENOUGH_PLAYERS', message: `Need at least ${ruleGraph.config.minPlayers} players (have ${allPlayers.length}).` } satisfies ServerToClientMessage));
        return;
      }
    }

    allPlayers = [...room.lobbyPlayers.values()];
    const nowMs = Date.now();
    const engineState = stepGame(compiled, createInitialState(compiled, allPlayers, seed), { type: 'START_GAME', seed, logicalTime: nowMs });

    room.compiled = compiled;
    room.engineState = engineState;
    room.ruleGraph = ruleGraph;

    this._scheduleNextAlarm(room, engineState, compiled, nowMs);
    this.saveRoom();
    this.sendSnapshot(connections, roomCode);
  }

  // -------------------------------------------------------------------------
  // SUBMIT_PROMPT
  // -------------------------------------------------------------------------

  private _handleSubmitPrompt(
    conn: ClientConnection, content: string,
    connections: readonly ClientConnection[], roomCode: string, room: RoomData,
  ): void {
    if (!room.engineState || !room.compiled || room.engineState.phase !== 'active') return;
    const playerId = this.resolvePlayerId(conn);
    if (!playerId) return;

    const prevState = room.engineState;
    const nowMs = Date.now();
    const newState = stepGame(room.compiled, prevState, { type: 'SUBMIT_PROMPT', playerId, content, logicalTime: nowMs });
    room.engineState = newState;

    if (newState.currentNodeId !== prevState.currentNodeId || newState.phase !== prevState.phase) {
      this._scheduleNextAlarm(room, newState, room.compiled, nowMs);
    }
    this.saveRoom();
    this.sendSnapshot(connections, roomCode);
  }

  // -------------------------------------------------------------------------
  // CAST_VOTE
  // -------------------------------------------------------------------------

  private _handleCastVote(
    conn: ClientConnection, targetId: string,
    connections: readonly ClientConnection[], roomCode: string, room: RoomData,
  ): void {
    if (!room.engineState || !room.compiled || room.engineState.phase !== 'active') return;
    const playerId = this.resolvePlayerId(conn);
    if (!playerId) return;

    const prevState = room.engineState;
    const nowMs = Date.now();
    const newState = stepGame(room.compiled, prevState, { type: 'CAST_VOTE', playerId, targetId, logicalTime: nowMs });
    room.engineState = newState;

    if (newState.currentNodeId !== prevState.currentNodeId || newState.phase !== prevState.phase) {
      this._scheduleNextAlarm(room, newState, room.compiled, nowMs);
    }
    this.saveRoom();
    this.sendSnapshot(connections, roomCode);
  }

  // -------------------------------------------------------------------------
  // handleAlarm
  // -------------------------------------------------------------------------

  async handleAlarm(nowMs: number, connections: readonly ClientConnection[], roomCode: string): Promise<void> {
    const room = this.loadRoom(roomCode);
    if (!room.engineState || !room.compiled) return;
    if (room.engineState.phase !== 'active') { this.alarm.cancelAlarm(); return; }

    const state = room.engineState;
    const compiled = room.compiled;
    const currentNode = compiled.nodeMap.get(state.currentNodeId);
    if (!currentNode) return;

    const isInteractive = currentNode.type === 'prompt_phase' || currentNode.type === 'vote_tally';
    if (!isInteractive) return;

    // FIX 2: use eligibleBotsForPhase which mirrors reducer eligibleActors
    const eligibleBots = eligibleBotsForPhase(state, currentNode.type);

    if (eligibleBots.length > 0) {
      const bot = eligibleBots[0]!;
      const botAction = chooseBotAction(compiled, state, bot.id);
      if (botAction !== null) {
        let finalAction = botAction;
        if (botAction.type === 'SUBMIT_PROMPT' && currentNode.type === 'prompt_phase') {
          const enhanced = await enhanceBotPromptWithWorkersAi(this.ai, {
            persona: (bot.botPersona as BotPersona) ?? 'phantom',
            fallbackText: botAction.content,
            round: state.round,
            promptText: currentNode.prompt,
            timeoutMs: 1200,
          });
          finalAction = { ...botAction, content: enhanced };
        }

        const newState = stepGame(compiled, state, finalAction);
        room.engineState = newState;

        const nextNode = compiled.nodeMap.get(newState.currentNodeId);
        const moreBotsWaiting =
          newState.phase === 'active' &&
          nextNode !== undefined &&
          (nextNode.type === 'prompt_phase' || nextNode.type === 'vote_tally') &&
          eligibleBotsForPhase(newState, nextNode.type).length > 0;

        if (moreBotsWaiting) {
          this.alarm.setAlarm(nowMs + 400);
        } else {
          this._scheduleNextAlarm(room, newState, compiled, nowMs);
        }

        this.saveRoom();
        this.sendSnapshot(connections, roomCode);
      }
      return;
    }

    // No eligible bots — fire phase timeout if deadline reached
    if (room.deadlineMs !== null && nowMs >= room.deadlineMs) {
      const newState = stepGame(compiled, state, { type: 'PHASE_TIMEOUT', logicalTime: nowMs });
      room.engineState = newState;

      if (newState.phase === 'finished') {
        room.deadlineMs = null;
        this.alarm.cancelAlarm();
      } else {
        this._scheduleNextAlarm(room, newState, compiled, nowMs);
      }
      this.saveRoom();
      this.sendSnapshot(connections, roomCode);
    }
  }

  // -------------------------------------------------------------------------
  // FIX 2: _scheduleNextAlarm — compute deadlineMs BEFORE bot fast-path
  // -------------------------------------------------------------------------

  private _scheduleNextAlarm(
    room: RoomData, state: EngineState, compiled: CompiledMachine, nowMs: number,
  ): void {
    if (state.phase === 'finished') {
      room.deadlineMs = null;
      this.alarm.cancelAlarm();
      return;
    }

    const currentNode = compiled.nodeMap.get(state.currentNodeId);
    if (!currentNode) return;

    const isInteractive = currentNode.type === 'prompt_phase' || currentNode.type === 'vote_tally';
    if (!isInteractive) {
      room.deadlineMs = null;
      return;
    }

    // FIX 2: always compute & store deadlineMs when entering a new interactive
    // node, BEFORE checking for bots. This way deadlineMs is always correct
    // even if bots act first and the DO hibernates between bot turns.
    const deadlineMs = nowMs + currentNode.timeoutSec * 1000;
    room.deadlineMs = deadlineMs;

    // FIX 2: use eligibleBotsForPhase (mirrors reducer eligibleActors)
    const hasEligibleBot = eligibleBotsForPhase(state, currentNode.type).length > 0;

    if (hasEligibleBot) {
      // Schedule fast bot-turn alarm; deadline is already stored above
      this.alarm.setAlarm(nowMs + 500);
      return;
    }

    // Human turn — alarm fires at the phase deadline
    this.alarm.setAlarm(deadlineMs);
  }

  // -------------------------------------------------------------------------
  // Public accessor for tests
  // -------------------------------------------------------------------------

  getRoomData(roomCode: string): RoomData {
    return this.loadRoom(roomCode);
  }
}
