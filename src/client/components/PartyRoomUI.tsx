/**
 * src/client/components/PartyRoomUI.tsx  (Task 22)
 * WebSocket-connected party room view driven by ClientRoomSnapshot.
 *
 * Fix 1 changes:
 *  - myPlayerIdRef updated synchronously in SESSION_TOKEN before SNAPSHOT.
 *  - autoStart handled by useEffect watching [autoStart, snapshot, myPlayerId]
 *    so it uses current state, not a stale closure.
 *  - Clean useEffect cleanup: ws.close() removes duplicate StrictMode connections.
 *  - vote_tally: uncursedRivals fallback prevents 0 vote buttons after curse_all.
 *  - graph passed cleanly as RuleGraph (no "as unknown as undefined" cast).
 *
 * party: 'forge-room-server' matches the kebab-case of the DO binding
 * "ForgeRoomServer" as translated by partyserver's routePartykitRequest.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import PartySocket from 'partysocket';
import { Users, Eye, EyeOff, Send, Vote, Trophy, RefreshCw, Copy } from 'lucide-react';
import type {
  ClientRoomSnapshot,
  ClientToServerMessage,
  ServerToClientMessage,
  BotPersona,
} from '../../shared/index.js';
import type { RuleGraph } from '../../shared/index.js';
import { playPhaseAdvanceSfx, playVoteCastSfx, playCurseAppliedSfx } from '../audio/sfx.js';

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface PartyRoomUIProps {
  roomCode: string;
  initialGraph?: RuleGraph;
  autoStart?: boolean;
  onReturnToLab: () => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function sessionKey(roomCode: string) { return `cf_token_${roomCode}`; }
function nameKey() { return 'cf_player_name'; }

/** Retrieve or generate & persist a unique per-tab handle in sessionStorage. */
function getStoredName(): string {
  const existing = sessionStorage.getItem(nameKey());
  if (existing && existing.trim().length > 0) return existing;
  const generated = `Mortal-${Math.floor(100 + Math.random() * 900)}`;
  sessionStorage.setItem(nameKey(), generated);
  return generated;
}

/** Render a safe cross-platform avatar emoji for a player. */
function playerAvatar(isBot: boolean, botPersona?: BotPersona | null, name?: string): string {
  if (!isBot) return '🧑';
  // Avoid newer Unicode emojis (🌫️, 🫧, 🫥) that render as tofu on Windows
  const SAFE_PERSONA_EMOJI: Record<BotPersona, string> = {
    wraith: '👻',
    ghoul: '💀',
    specter: '👁️',
    phantom: '👻',
  };
  if (botPersona && botPersona in SAFE_PERSONA_EMOJI) return SAFE_PERSONA_EMOJI[botPersona]!;
  void name;
  return '🤖';
}

/** Strip a leading "[Round N] " prefix injected by the Specter bot persona. */
function stripRoundPrefix(text: string): string {
  return text.replace(/^\[Round \d+\]\s*/, '');
}

const PERSONA_COLORS: Record<BotPersona, string> = {
  wraith: 'text-red-400',
  ghoul:  'text-green-400',
  specter: 'text-blue-400',
  phantom: 'text-purple-400',
};

const PERSONA_EMOJI: Record<BotPersona, string> = {
  wraith: '👻', ghoul: '💀', specter: '👁️', phantom: '👻',
};

function CountdownBar({ deadlineMs }: { deadlineMs: number | null | undefined }) {
  const [remaining, setRemaining] = useState<number | null>(null);
  const [total, setTotal] = useState<number | null>(null);

  useEffect(() => {
    if (!deadlineMs) { setRemaining(null); return; }
    const now = Date.now();
    const diff = deadlineMs - now;
    if (diff <= 0) { setRemaining(0); return; }
    setTotal(diff);
    setRemaining(diff);
    const id = setInterval(() => {
      const r = deadlineMs - Date.now();
      setRemaining(Math.max(0, r));
      if (r <= 0) clearInterval(id);
    }, 200);
    return () => clearInterval(id);
  }, [deadlineMs]);

  if (remaining === null || total === null || total === 0) return null;
  const pct = (remaining / total) * 100;

  return (
    <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden mt-1">
      <div
        className={`h-full rounded-full transition-all duration-200 ${pct > 50 ? 'bg-emerald-500' : pct > 20 ? 'bg-yellow-500' : 'bg-red-500'}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// PartyRoomUI
// ---------------------------------------------------------------------------

export function PartyRoomUI({ roomCode, initialGraph, autoStart, onReturnToLab }: PartyRoomUIProps) {
  const [snapshot, setSnapshot] = useState<ClientRoomSnapshot | null>(null);
  const [myPlayerId, setMyPlayerId] = useState<string | null>(null);
  const [submitText, setSubmitText] = useState('');
  const [status, setStatus] = useState<'connecting' | 'connected' | 'error'>('connecting');
  const [copied, setCopied] = useState(false);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [connTimedOut, setConnTimedOut] = useState(false);
  const [nicknameDraft, setNicknameDraft] = useState(() => getStoredName());

  // Fix 1: ref updated synchronously in message handler (no stale closure)
  const myPlayerIdRef = useRef<string | null>(null);
  const socketRef = useRef<PartySocket | null>(null);
  const prevPhaseRef = useRef<string | null>(null);
  const prevCursedRef = useRef<number>(0);
  const startSentRef = useRef(false);

  const send = useCallback((msg: ClientToServerMessage) => {
    socketRef.current?.send(JSON.stringify(msg));
  }, []);

  // WebSocket lifecycle — clean close on unmount (StrictMode safe)
  useEffect(() => {
    const existing = sessionStorage.getItem(sessionKey(roomCode));

    const ws = new PartySocket({
      host: window.location.host,
      // 'forge-room-server' is the kebab-case of the DO binding "ForgeRoomServer"
      party: 'forge-room-server',
      room: roomCode,
    });
    socketRef.current = ws;

    ws.addEventListener('open', () => {
      setStatus('connected');
      const storedName = getStoredName();
      const defaultName = autoStart && !sessionStorage.getItem(sessionKey(roomCode)) ? storedName : storedName;
      send({ type: 'JOIN', playerName: defaultName, sessionToken: existing ?? undefined });
    });

    ws.addEventListener('message', (ev: MessageEvent<string>) => {
      const msg = JSON.parse(ev.data) as ServerToClientMessage;

      if (msg.type === 'SESSION_TOKEN') {
        // Fix 1: update ref synchronously BEFORE any snapshot logic
        sessionStorage.setItem(sessionKey(roomCode), msg.token);
        myPlayerIdRef.current = msg.playerId;
        setMyPlayerId(msg.playerId);
        return;
      }

      if (msg.type === 'SNAPSHOT') {
        const snap = msg.snapshot;
        setSnapshot(snap);
        // Clear transient errors on successful phase transitions
        setRoomError(null);

        if (prevPhaseRef.current !== null && prevPhaseRef.current !== snap.phase) {
          playPhaseAdvanceSfx(snap.round);
        }
        if (snap.cursedPlayerIds.length > prevCursedRef.current) {
          playCurseAppliedSfx();
        }
        prevPhaseRef.current = snap.phase;
        prevCursedRef.current = snap.cursedPlayerIds.length;
      }

      if (msg.type === 'ERROR') {
        console.warn('Room error:', msg.code, msg.message);
        setRoomError(msg.message);
      }
    });

    ws.addEventListener('error', () => setStatus('error'));

    // Fix 1: clean close — StrictMode double-mount won't leave zombie connections
    return () => {
      ws.close();
      socketRef.current = null;
    };
  // roomCode is stable for a mount; send is stable (useCallback with no deps)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomCode]);

  useEffect(() => {
    if (
      autoStart &&
      !startSentRef.current &&
      snapshot?.phase === 'lobby' &&
      myPlayerId !== null &&
      snapshot.hostPlayerId === myPlayerId
    ) {
      // Fix 2: set the lock INSIDE the timeout so a cleanup before the 400ms
      // fires doesn't leave startSentRef permanently true on a re-mount.
      const t = setTimeout(() => {
        startSentRef.current = true;
        send({
          type: 'START_GAME',
          seed: Math.floor(Math.random() * 2_000_000) + 1,
          botCount: 3,
          ...(initialGraph !== undefined ? { graph: initialGraph } : {}),
        } as ClientToServerMessage);
      }, 400);
      return () => clearTimeout(t);
    }
  }, [autoStart, snapshot, myPlayerId, initialGraph, send]);

  // Fix 4: 6-second connection timeout — show retry UI if still no snapshot
  useEffect(() => {
    if (snapshot !== null) return; // already connected
    const id = setTimeout(() => setConnTimedOut(true), 6000);
    return () => clearTimeout(id);
  }, [snapshot]);

  const copyCode = () => {
    void navigator.clipboard.writeText(roomCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const myPlayer = snapshot?.players.find((p) => p.id === myPlayerId);

  // Compact dismissible error banner rendered at the top of lobby/active views
  const errorBanner = roomError !== null ? (
    <div className="shrink-0 flex items-center gap-2 px-4 py-2 bg-red-950/60 border-b border-red-800/40 text-xs text-red-300">
      <span className="flex-1">⚠ {roomError}</span>
      <button onClick={() => setRoomError(null)} className="text-red-500 hover:text-red-300 font-bold leading-none">×</button>
    </div>
  ) : null;

  // -------------------------------------------------------------------------
  // Connecting / error states
  // -------------------------------------------------------------------------

  if (status === 'connecting' || !snapshot) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4 text-zinc-400">
        {!connTimedOut ? (
          <>
            <div className="text-2xl animate-spin">⚡</div>
            <div>Connecting to room <span className="font-mono text-zinc-200">{roomCode}</span>…</div>
          </>
        ) : (
          <>
            <div className="text-2xl">⏳</div>
            <div className="text-center max-w-xs">
              <div className="text-zinc-200 font-medium mb-1">Connection taking longer than expected</div>
              <div className="text-xs text-zinc-500">WebSocket may be blocked or the server is still warming up.</div>
            </div>
            <div className="flex gap-3 mt-2">
              <button
                onClick={() => {
                  setConnTimedOut(false);
                  socketRef.current?.close();
                  // remount by toggling — parent holds roomCode so a re-key would work;
                  // simplest approach: reload the socket directly
                  const existing = sessionStorage.getItem(sessionKey(roomCode));
                  const ws = new PartySocket({ host: window.location.host, party: 'forge-room-server', room: roomCode });
                  socketRef.current = ws;
                  ws.addEventListener('open', () => {
                    setStatus('connected');
                    const defaultName = getStoredName();
                    send({ type: 'JOIN', playerName: defaultName, sessionToken: existing ?? undefined });
                  });
                  ws.addEventListener('message', (ev: MessageEvent<string>) => {
                    const msg = JSON.parse(ev.data) as ServerToClientMessage;
                    if (msg.type === 'SESSION_TOKEN') {
                      sessionStorage.setItem(sessionKey(roomCode), msg.token);
                      myPlayerIdRef.current = msg.playerId;
                      setMyPlayerId(msg.playerId);
                      return;
                    }
                    if (msg.type === 'SNAPSHOT') {
                      setSnapshot(msg.snapshot);
                      setRoomError(null);
                    }
                    if (msg.type === 'ERROR') setRoomError(msg.message);
                  });
                  ws.addEventListener('error', () => setStatus('error'));
                }}
                className="px-4 py-2 rounded-lg bg-violet-700 hover:bg-violet-600 text-white text-sm font-medium border border-violet-500 transition-colors"
              >
                🔄 Retry Connection
              </button>
              <button onClick={onReturnToLab}
                className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-sm border border-zinc-700 transition-colors">
                ← Back to Lab
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4 text-red-400">
        <div className="text-2xl">💀</div>
        <div>Connection failed</div>
        <button onClick={onReturnToLab} className="px-4 py-2 rounded-lg bg-zinc-800 text-zinc-200 hover:bg-zinc-700">
          Return to Lab
        </button>
      </div>
    );
  }

  // =========================================================================
  // LOBBY
  // =========================================================================
  if (snapshot.phase === 'lobby') {
    const isHost = snapshot.hostPlayerId === myPlayerId;
    return (
      <div className="flex flex-col items-center gap-6 p-6 max-w-lg mx-auto pt-10 overflow-y-auto h-full">
        {errorBanner}
        <div className="flex flex-col items-center gap-2">
          <div className="text-sm text-zinc-500">Room Code</div>
          <button onClick={copyCode}
            className="flex items-center gap-2 px-6 py-3 rounded-xl bg-zinc-800 border border-zinc-700 hover:border-violet-600 transition-colors group">
            <span className="text-3xl font-mono font-bold tracking-widest text-violet-300">{roomCode}</span>
            <Copy size={16} className="text-zinc-500 group-hover:text-violet-400 transition-colors" />
          </button>
          {copied && <span className="text-xs text-emerald-400">Copied!</span>}
        </div>

        {/* Compact inline nickname editor */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = nicknameDraft.trim().slice(0, 32);
            if (!trimmed) return;
            sessionStorage.setItem(nameKey(), trimmed);
            const tok = sessionStorage.getItem(sessionKey(roomCode)) ?? undefined;
            send({ type: 'JOIN', playerName: trimmed, sessionToken: tok });
          }}
          className="flex items-center gap-2 w-full"
        >
          <span className="text-xs text-zinc-500 shrink-0">Your Name</span>
          <input
            value={nicknameDraft}
            onChange={(e) => setNicknameDraft(e.target.value)}
            maxLength={32}
            placeholder="Mortal-101"
            className="flex-1 px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-xs text-zinc-200 focus:outline-none focus:border-violet-500"
          />
          <button
            type="submit"
            disabled={!nicknameDraft.trim()}
            className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-xs text-zinc-200 border border-zinc-700 transition-colors"
          >
            Save
          </button>
        </form>

        <div className="w-full bg-zinc-900 rounded-xl border border-zinc-800 overflow-hidden">
          <div className="px-4 py-2 border-b border-zinc-800 text-xs font-semibold text-zinc-500 uppercase tracking-wider flex items-center gap-2">
            <Users size={12} /> Players ({snapshot.players.length})
          </div>
          {snapshot.players.map((p) => (
            <div key={p.id} className="flex items-center gap-3 px-4 py-2.5 border-b border-zinc-800/50 last:border-0">
              <div className="w-7 h-7 rounded-full bg-zinc-800 flex items-center justify-center text-sm">
                {playerAvatar(p.isBot, p.botPersona as BotPersona | null)}
              </div>
              <div className="flex-1">
                <div className="text-sm text-zinc-200">{p.name}</div>
                {p.isBot && p.botPersona && (
                  <div className={`text-xs ${PERSONA_COLORS[p.botPersona as BotPersona] ?? 'text-zinc-500'}`}>
                    {p.botPersona} bot
                  </div>
                )}
              </div>
              {p.id === snapshot.hostPlayerId && <span className="text-xs text-amber-400 font-medium">Host</span>}
              {p.id === myPlayerId && <span className="text-xs text-emerald-400 font-medium">You</span>}
            </div>
          ))}
        </div>

        {isHost && snapshot.players.length < 8 && (
          <div className="flex flex-wrap gap-2 justify-center">
            {(['wraith', 'ghoul', 'specter', 'phantom'] as BotPersona[]).map((p) => (
              <button key={p} onClick={() => send({ type: 'ADD_BOT', persona: p })}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-300 border border-zinc-700 transition-colors">
                {PERSONA_EMOJI[p]} + {p}
              </button>
            ))}
          </div>
        )}

        {isHost ? (
          <button
            onClick={() => {
              startSentRef.current = true;
              send({
                type: 'START_GAME',
                seed: Math.floor(Math.random() * 2_000_000) + 1,
                botCount: 0,
                ...(initialGraph !== undefined ? { graph: initialGraph } : {}),
              } as ClientToServerMessage);
            }}
            className="px-8 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-semibold text-sm border border-emerald-500 transition-colors shadow-lg shadow-emerald-900/30">
            🕯 Start Ritual
          </button>
        ) : (
          <div className="text-sm text-zinc-500">Waiting for host to start…</div>
        )}

        <button onClick={onReturnToLab} className="text-xs text-zinc-600 hover:text-zinc-400 transition-colors">
          ← Return to Laboratory
        </button>
      </div>
    );
  }

  // =========================================================================
  // FINISHED
  // =========================================================================
  if (snapshot.phase === 'finished') {
    return (
      <div className="flex flex-col items-center gap-6 p-6 max-w-2xl mx-auto pt-8 overflow-y-auto h-full">
        <div className="text-center">
          <div className="text-5xl mb-2">🏆</div>
          <h2 className="text-2xl font-bold text-zinc-100 mb-1">Verdict</h2>
          <div className="text-lg font-semibold text-emerald-400 capitalize">
            {snapshot.winnerGroup?.replace(/_/g, ' ') ?? 'chaos_draw'}
          </div>
        </div>

        <div className="w-full bg-zinc-900 rounded-xl border border-zinc-800 overflow-hidden">
          <div className="px-4 py-2 border-b border-zinc-800 text-xs font-semibold text-zinc-500 uppercase tracking-wider flex items-center gap-2">
            <Trophy size={12} /> Secret Reveal
          </div>
          {snapshot.players.map((p) => (
            <div key={p.id} className="flex items-center gap-3 px-4 py-3 border-b border-zinc-800/50 last:border-0">
              <div className="w-7 h-7 rounded-full bg-zinc-800 flex items-center justify-center text-sm">
                {playerAvatar(p.isBot, p.botPersona as BotPersona | null)}
              </div>
              <div className="flex-1">
                <div className="text-sm text-zinc-200">{p.name}</div>
                <div className="text-xs text-violet-300 font-medium">{p.secretRole ?? '—'}</div>
              </div>
              {p.isCursed && <span className="text-xs text-red-400 font-medium">☠ Cursed</span>}
              {p.id === myPlayerId && <span className="text-xs text-emerald-400 font-medium">You</span>}
            </div>
          ))}
        </div>

        {snapshot.submissions.length > 0 && (
          <div className="w-full bg-zinc-900 rounded-xl border border-zinc-800 overflow-hidden">
            <div className="px-4 py-2 border-b border-zinc-800 text-xs font-semibold text-zinc-500 uppercase tracking-wider">
              Testimonies Revealed
            </div>
            {snapshot.submissions.map((sub) => {
              const author = snapshot.players.find((p) => p.id === sub.revealedAuthorId);
              return (
                <div key={sub.submissionId} className="px-4 py-3 border-b border-zinc-800/50 last:border-0">
                  <div className="text-xs text-zinc-500 mb-1">{author?.name ?? 'Unknown'}</div>
                  <div className="text-sm text-zinc-300 italic">"{sub.content}"</div>
                </div>
              );
            })}
          </div>
        )}

        <button onClick={onReturnToLab}
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-violet-700 hover:bg-violet-600 text-white text-sm font-medium border border-violet-500 transition-colors">
          <RefreshCw size={14} /> 🔁 Return to Forge
        </button>
      </div>
    );
  }

  // =========================================================================
  // ACTIVE
  // =========================================================================
  const isPrompt = snapshot.currentNodeType === 'prompt_phase';
  const isVote   = snapshot.currentNodeType === 'vote_tally';

  // Fix 1: vote target list falls back to all active if no uncursed rivals remain
  const uncursedRivals = snapshot.players.filter(
    (p) => p.isActive && !p.isCursed && p.id !== myPlayerId,
  );
  const voteTargets =
    uncursedRivals.length > 0
      ? uncursedRivals
      : snapshot.players.filter((p) => p.isActive);

  return (
    <div className="flex flex-col h-full max-w-2xl mx-auto">
      {/* Header */}
      <div className="shrink-0 flex items-center gap-3 px-4 py-3 border-b border-zinc-800 bg-zinc-900/50">        <div className="flex-1">
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-500">Round {snapshot.round}</span>
            <span className="text-xs text-zinc-700">·</span>
            <span className="text-xs font-medium text-violet-300">{snapshot.currentNodeLabel}</span>
          </div>
          <CountdownBar deadlineMs={snapshot.deadlineMs} />
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-zinc-500">{roomCode}</span>
          <button onClick={copyCode} className="text-zinc-600 hover:text-zinc-400"><Copy size={12} /></button>
        </div>
        <button onClick={onReturnToLab} className="text-xs text-zinc-600 hover:text-zinc-400 transition-colors">
          ← Lab
        </button>
      </div>

      {errorBanner}

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Secret Role Tarot Card */}
        {myPlayer && (
          <div className="rounded-xl bg-gradient-to-br from-zinc-900 to-violet-950/30 border border-violet-800/30 p-4 flex items-center gap-3">
            <div className="text-2xl">{myPlayer.isBot ? '🤖' : '🧑'}</div>
            <div className="flex-1">
              <div className="text-xs text-zinc-500 mb-0.5">Your Secret Role</div>
              <div className="text-lg font-bold text-violet-300">
                {myPlayer.secretRole ?? <span className="text-zinc-600 text-sm">Not yet revealed</span>}
              </div>
            </div>
            {myPlayer.isCursed && <div className="text-red-400 text-sm font-medium">☠ Cursed</div>}
          </div>
        )}

        {/* Player roster */}
        <div className="grid grid-cols-2 gap-2">
          {snapshot.players.map((p) => (
            <div key={p.id}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs ${
                p.isCursed
                  ? 'bg-red-950/20 border-red-800/30 text-red-300'
                  : 'bg-zinc-900/60 border-zinc-800/50 text-zinc-300'
              }`}>
              <span>{playerAvatar(p.isBot, p.botPersona as BotPersona | null)}</span>
              <div className="flex-1 min-w-0">
                <div className="truncate">{p.name}</div>
                <div className={`text-[10px] ${p.id === myPlayerId ? 'text-emerald-400' : 'text-zinc-600'}`}>
                  {p.id === myPlayerId ? 'you' : p.isBot ? p.botPersona : '—'}
                </div>
              </div>
              {p.id !== myPlayerId && (
                p.secretRole !== null
                  ? <Eye size={10} className="text-zinc-400 shrink-0" />
                  : <EyeOff size={10} className="text-zinc-700 shrink-0" />
              )}
              {p.isCursed && <span className="shrink-0 text-red-500">☠</span>}
            </div>
          ))}
        </div>

        {/* Prompt Phase */}
        {isPrompt && (
          <div className="bg-zinc-900 rounded-xl border border-violet-800/30 p-4">
            <div className="flex items-center gap-2 mb-3">
              <Send size={14} className="text-violet-400" />
              <span className="text-sm font-semibold text-violet-300">Testimony Phase</span>
            </div>
            <p className="text-sm text-zinc-300 mb-4 italic">{snapshot.promptText ?? snapshot.currentNodeLabel}</p>

            {snapshot.canSubmit ? (
              <div className="space-y-2">
                <textarea
                  value={submitText}
                  onChange={(e) => setSubmitText(e.target.value)}
                  placeholder="Your testimony…"
                  maxLength={500}
                  rows={3}
                  className="w-full px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700 text-sm text-zinc-200 placeholder-zinc-600 resize-none focus:outline-none focus:border-violet-500"
                />
                <div className="flex items-center justify-between">
                  <span className="text-xs text-zinc-600">{submitText.length}/500</span>
                  <button
                    onClick={() => {
                      if (!submitText.trim()) return;
                      send({ type: 'SUBMIT_PROMPT', content: submitText.trim() });
                      setSubmitText('');
                    }}
                    disabled={!submitText.trim()}
                    className="px-4 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-600 disabled:opacity-30 text-xs text-white font-medium border border-violet-500 transition-colors"
                  >
                    Submit
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-sm text-zinc-500 text-center py-3">
                {snapshot.submissions.length}/{snapshot.players.filter((p) => !p.isCursed).length} testimonies submitted…
              </div>
            )}
          </div>
        )}

        {/* Vote Tally Phase */}
        {isVote && (
          <div className="bg-zinc-900 rounded-xl border border-blue-800/30 p-4">
            <div className="flex items-center gap-2 mb-3">
              <Vote size={14} className="text-blue-400" />
              <span className="text-sm font-semibold text-blue-300">Accusation Vote</span>
            </div>

            {snapshot.submissions.length > 0 && (
              <div className="space-y-2 mb-4">
                {snapshot.submissions.map((sub, idx) => (
                  <div key={sub.submissionId} className="px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700">
                    <div className="text-xs text-zinc-500 mb-0.5">Testimony #{idx + 1}</div>
                    <div className="text-sm text-zinc-300 italic">"{stripRoundPrefix(sub.content)}"</div>
                  </div>
                ))}
              </div>
            )}

            {snapshot.canVote ? (
              <div className="space-y-2">
                <div className="text-xs text-zinc-500 mb-2">Who do you accuse?</div>
                <div className="grid grid-cols-2 gap-2">
                  {/* Fix 1: voteTargets fallback ensures buttons always show */}
                  {voteTargets.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => {
                        send({ type: 'CAST_VOTE', targetId: p.id });
                        playVoteCastSfx();
                      }}
                      // Only disable self-vote when there are other targets
                      disabled={p.id === myPlayerId && voteTargets.length > 1}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg bg-zinc-800 hover:bg-blue-900/40 disabled:opacity-30 border border-zinc-700 hover:border-blue-700 text-xs text-zinc-300 transition-colors text-left"
                    >
                      <span>{playerAvatar(p.isBot, p.botPersona as BotPersona | null)}</span>
                      <span className="truncate">{p.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="text-sm text-zinc-500 text-center py-3">Votes being cast…</div>
            )}
          </div>
        )}

        {!isPrompt && !isVote && (
          <div className="text-sm text-zinc-500 text-center py-6">{snapshot.currentNodeLabel}…</div>
        )}
      </div>
    </div>
  );
}
