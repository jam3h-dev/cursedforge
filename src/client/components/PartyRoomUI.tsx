/**
 * src/client/components/PartyRoomUI.tsx
 * Candlelit Circular Ouija & Holographic 3D Tarot Séance Stage.
 *
 * Combines:
 *  - Left Column (Private Sanctum): Pointer-tilting gold-foil 3D Tarot Card +
 *    MiniLiveGraph real-time execution mirror + untruncated Séance Roster.
 *  - Right Column (Séance Stage): SeanceTableStage circular Ouija & carved-brass
 *    alchemy table (pocket-watch dial, spring-gliding brass planchette, crimson
 *    accusation beam, finale shockwave) + high-contrast Parchment Testimony Scrolls.
 *  - Fixes stale `roomError` banner on active/finished seated games & full
 *    untruncated `Mortal-NNN` handles across all viewports.
 */

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import PartySocket from 'partysocket';
import {
  Users,
  Send,
  Scale,
  RefreshCw,
  Copy,
  Check,
  Compass,
  Sparkles,
  Flame,
  Skull,
  Crown,
  ArrowLeft,
  AlertTriangle,
  Hourglass,
  X,
  Feather,
  ScrollText,
  ShieldAlert,
} from 'lucide-react';
import type {
  ClientRoomSnapshot,
  ClientToServerMessage,
  ServerToClientMessage,
  BotPersona,
} from '../../shared/index.js';
import type { RuleGraph } from '../../shared/index.js';
import {
  playPhaseAdvanceSfx,
  playVoteCastSfx,
  playCurseAppliedSfx,
} from '../audio/sfx.js';
import {
  getStoredPlayerName,
  setStoredPlayerName,
  cleanRitualLabel,
  BOT_PERSONA_META,
  getPlayerCrestIcon,
  getSecretRoleArcana,
} from '../utils/ritualUI.js';
import { SeanceTableStage } from './SeanceTableStage.js';
import { MiniLiveGraph } from './MiniLiveGraph.js';
import type { AmbientMood } from './AmbientCandleCanvas.js';

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface PartyRoomUIProps {
  roomCode: string;
  initialGraph?: RuleGraph;
  autoStart?: boolean;
  playerName?: string;
  onPlayerNameChange?: (name: string) => void;
  onPlayAgain?: () => void;
  onReturnToLab: () => void;
  onMoodChange?: (mood: AmbientMood) => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function sessionKey(roomCode: string) {
  return `cf_token_${roomCode}`;
}

/** Strip a leading "[Round N] " prefix injected by the Specter bot persona. */
function stripRoundPrefix(text: string): string {
  return text.replace(/^\[Round \d+\]\s*/, '');
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

// ---------------------------------------------------------------------------
// Pointer-Tilting Gold-Foil Holographic 3D Tarot Card
// ---------------------------------------------------------------------------

function SecretRoleTarotCard({
  secretRole,
  isCursed,
  isLobby,
  flipped,
  onToggleFlip,
}: {
  secretRole: string | null | undefined;
  isCursed: boolean;
  isLobby: boolean;
  flipped: boolean;
  onToggleFlip: () => void;
}) {
  const [tilt, setTilt] = useState<{ rx: number; ry: number; foilX: number }>({
    rx: 0,
    ry: 0,
    foilX: 50,
  });

  const arcana = getSecretRoleArcana(secretRole);
  const RoleIcon = arcana.Icon;

  const frontAccent =
    arcana.alignmentTone === 'crimson'
      ? 'border-[#e11d48]/65 from-[#230e16] via-[#141219] to-[#0b0a0e]'
      : arcana.alignmentTone === 'emerald'
        ? 'border-[#34d399]/55 from-[#0e201b] via-[#141219] to-[#0b0a0e]'
        : 'border-[#c8a253]/65 from-[#211b12] via-[#141219] to-[#0b0a0e]';

  const iconTone =
    arcana.alignmentTone === 'crimson'
      ? 'text-[#e11d48] border-[#e11d48]/45 bg-[#e11d48]/10'
      : arcana.alignmentTone === 'emerald'
        ? 'text-[#34d399] border-[#34d399]/45 bg-[#34d399]/10'
        : 'text-[#c8a253] border-[#c8a253]/45 bg-[#c8a253]/10';

  const handleMouseMove = (ev: React.MouseEvent<HTMLButtonElement>) => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rect = ev.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = (ev.clientX - rect.left) / rect.width - 0.5;
    const ny = (ev.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: clamp(-ny * 18, -10, 10),
      ry: clamp(nx * 18, -10, 10),
      foilX: Math.round(clamp((nx + 0.5) * 100, 10, 90)),
    });
  };

  const handleMouseLeave = () => {
    setTilt({ rx: 0, ry: 0, foilX: 50 });
  };

  return (
    <button
      type="button"
      onClick={onToggleFlip}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      aria-pressed={flipped}
      aria-label={
        flipped
          ? `Secret Role: ${secretRole ?? 'Pending Deal'}. Activate to conceal card.`
          : 'Sealed Arcana Tarot Card. Activate to peek at your secret role.'
      }
      data-flipped={flipped ? 'true' : 'false'}
      className="w-full text-left perspective-1000 group focus:outline-none focus-visible:ring-2 focus-visible:ring-[#c8a253] rounded-lg cursor-pointer"
    >
      {/* Outer wrapper owns smooth ±10deg pointer tilt; inner wrapper owns 180deg flip */}
      <div
        className="tarot-tilt-shell w-full"
        style={
          {
            transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
            '--foil-x': `${tilt.foilX}%`,
          } as React.CSSProperties
        }
      >
        <div className={`relative w-full h-56 preserve-3d ${flipped ? 'rotate-y-180' : ''}`}>
          {/* CARD BACK — Ornate Brass Sealed Arcana */}
          <div className="brass-corners backface-hidden pointer-events-none absolute inset-0 rounded-lg border border-[#c8a253]/60 bg-gradient-to-b from-[#1b1822] via-[#141219] to-[#0b0a0e] p-4 flex flex-col items-center justify-between shadow-[0_14px_32px_rgba(0,0,0,0.7)] group-hover:border-[#dfc079] transition-colors overflow-hidden">
            <div className="tarot-foil-sheen pointer-events-none absolute inset-0 rounded-lg" />

            <div className="relative z-10 w-full flex items-center justify-between text-[10px] font-mono uppercase tracking-widest text-[#a8a093]">
              <span>Arcana I</span>
              <span>Private Sanctum</span>
            </div>

            <div className="relative z-10 flex flex-col items-center text-center my-auto">
              <div className="w-14 h-14 rounded-full border border-[#c8a253]/55 bg-[#0b0a0e]/85 flex items-center justify-center mb-3 shadow-[0_0_24px_rgba(200,162,83,0.22)]">
                <Compass size={26} className="text-[#c8a253]" />
              </div>
              <div className="font-display font-bold text-sm tracking-[0.18em] text-[#f3ead8]">
                SEALED ARCANA
              </div>
              <div className="text-xs text-[#c8a253] mt-1 font-medium">
                {isLobby ? 'Dealt at Ritual Start · Tap to Peek' : 'Tap to Peek'}
              </div>
            </div>

            <div className="relative z-10 w-full flex items-center justify-center gap-1.5 text-[10px] font-mono text-[#a8a093]">
              <Sparkles size={11} className="text-[#c8a253]" />
              <span>Concealed from rival mortals</span>
            </div>
          </div>

          {/* CARD FRONT — Revealed Role Front with Gold-Foil Sheen */}
          <div
            className={`brass-corners backface-hidden rotate-y-180 pointer-events-none absolute inset-0 rounded-lg border bg-gradient-to-b ${frontAccent} p-4 flex flex-col items-center justify-between shadow-[0_14px_32px_rgba(0,0,0,0.75)] overflow-hidden`}
          >
            <div className="tarot-foil-sheen pointer-events-none absolute inset-0 rounded-lg" />

            <div className="relative z-10 w-full flex items-center justify-between text-[10px] font-mono uppercase tracking-widest text-[#a8a093]">
              <span>Your Secret Role</span>
              {isCursed ? (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#e11d48]/20 border border-[#e11d48]/50 text-[#fda4af]">
                  <Skull size={10} />
                  CURSED
                </span>
              ) : (
                <span className="text-[#34d399]">ALIVE</span>
              )}
            </div>

            <div className="relative z-10 flex flex-col items-center text-center my-auto px-2">
              <div
                className={`w-12 h-12 rounded-full border flex items-center justify-center mb-2.5 ${iconTone}`}
              >
                <RoleIcon size={24} />
              </div>
              <div className="font-display font-bold text-lg tracking-wider text-[#f3ead8]">
                {secretRole ?? 'Unassigned Vessel'}
              </div>
              <p className="text-xs text-[#a8a093] leading-snug mt-1.5 max-w-[230px]">
                {arcana.objective}
              </p>
            </div>

            <div className="relative z-10 text-[10px] font-mono text-[#c8a253] tracking-wider uppercase">
              Tap to Seal Card
            </div>
          </div>
        </div>
      </div>
    </button>
  );
}

// ---------------------------------------------------------------------------
// PartyRoomUI
// ---------------------------------------------------------------------------

export function PartyRoomUI({
  roomCode,
  initialGraph,
  autoStart,
  playerName,
  onPlayerNameChange,
  onPlayAgain,
  onReturnToLab,
  onMoodChange,
}: PartyRoomUIProps) {
  const [snapshot, setSnapshot] = useState<ClientRoomSnapshot | null>(null);
  const [myPlayerId, setMyPlayerId] = useState<string | null>(null);
  const [submitText, setSubmitText] = useState('');
  const [status, setStatus] = useState<'connecting' | 'connected' | 'error'>('connecting');
  const [copied, setCopied] = useState(false);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [connTimedOut, setConnTimedOut] = useState(false);
  const [nicknameDraft, setNicknameDraft] = useState<string>(
    () => playerName?.trim() || getStoredPlayerName(),
  );
  const [aliasSaved, setAliasSaved] = useState(false);
  const [tarotFlipped, setTarotFlipped] = useState(false);
  const [hoveredTargetId, setHoveredTargetId] = useState<string | null>(null);
  const [accusedTargetId, setAccusedTargetId] = useState<string | null>(null);

  const myPlayerIdRef = useRef<string | null>(null);
  const snapshotRef = useRef<ClientRoomSnapshot | null>(null);
  const socketRef = useRef<PartySocket | null>(null);
  const prevPhaseRef = useRef<string | null>(null);
  const prevCursedRef = useRef<number>(0);
  const startSentRef = useRef(false);
  const mobileScrollRef = useRef<HTMLDivElement | null>(null);
  const rightPaneScrollRef = useRef<HTMLElement | null>(null);

  const send = useCallback((msg: ClientToServerMessage) => {
    socketRef.current?.send(JSON.stringify(msg));
  }, []);

  const attachSocketHandlers = useCallback(
    (ws: PartySocket, existingToken: string | null) => {
      ws.addEventListener('open', () => {
        setStatus('connected');
        const activeHandle = getStoredPlayerName();
        const latestToken = sessionStorage.getItem(sessionKey(roomCode)) ?? existingToken;
        send({
          type: 'JOIN',
          playerName: activeHandle,
          sessionToken: latestToken ?? undefined,
        });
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
          const snap = msg.snapshot;
          snapshotRef.current = snap;
          setSnapshot(snap);

          // Fix 2: Always clear transient roomError on valid seated snapshot or finished game
          const pid = myPlayerIdRef.current;
          if (
            snap.phase === 'finished' ||
            (pid !== null && snap.players.some((p) => p.id === pid)) ||
            snap.phase === 'lobby'
          ) {
            setRoomError(null);
          }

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
          const snap = snapshotRef.current;
          const pid = myPlayerIdRef.current;
          const isSeatedInActiveOrFinished =
            snap !== null &&
            (snap.phase === 'finished' ||
              (snap.phase === 'active' && pid !== null && snap.players.some((p) => p.id === pid)));
          // Suppress stale reconnect/join race errors when already seated in an active/finished game
          if (isSeatedInActiveOrFinished && msg.code === 'ROOM_LOCKED') {
            return;
          }
          setRoomError(msg.message);
        }
      });

      ws.addEventListener('error', () => setStatus('error'));
    },
    [roomCode, send],
  );

  // WebSocket lifecycle — StrictMode-safe cleanup
  useEffect(() => {
    const existing = sessionStorage.getItem(sessionKey(roomCode));
    const ws = new PartySocket({
      host: window.location.host,
      party: 'forge-room-server',
      room: roomCode,
    });
    socketRef.current = ws;
    attachSocketHandlers(ws, existing);

    return () => {
      ws.close();
      socketRef.current = null;
    };
  }, [roomCode, attachSocketHandlers]);

  // Fix 2: Clear stale roomError whenever game finishes or valid seated snapshot arrives
  useEffect(() => {
    if (!snapshot) return;
    const amSeated = myPlayerId !== null && snapshot.players.some((p) => p.id === myPlayerId);
    if (snapshot.phase === 'finished' || (snapshot.phase === 'active' && amSeated)) {
      setRoomError(null);
    }
  }, [snapshot, myPlayerId]);

  // Sync AmbientCandleCanvas mood with game state
  useEffect(() => {
    if (!snapshot) return;
    if (snapshot.phase === 'finished') {
      if (snapshot.winnerGroup === 'innocent_win') onMoodChange?.('verified');
      else if (snapshot.winnerGroup === 'cursed_win') onMoodChange?.('cursed');
      else onMoodChange?.('neutral');
      return;
    }
    const me = snapshot.players.find((p) => p.id === myPlayerId);
    if (me?.isCursed || snapshot.currentNodeType === 'curse_gate') {
      onMoodChange?.('cursed');
    } else {
      onMoodChange?.('neutral');
    }
  }, [snapshot, myPlayerId, onMoodChange]);

  // Reset stage scroll position to top whenever phase or active ritual node advances
  useEffect(() => {
    if (!snapshot) return;
    rightPaneScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    mobileScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [snapshot?.currentNodeId, snapshot?.phase]);

  // Solo Play auto-start once host identity & lobby snapshot arrive
  useEffect(() => {
    if (
      autoStart &&
      !startSentRef.current &&
      snapshot?.phase === 'lobby' &&
      myPlayerId !== null &&
      snapshot.hostPlayerId === myPlayerId
    ) {
      const t = setTimeout(() => {
        startSentRef.current = true;
        send({
          type: 'START_GAME',
          seed: Math.floor(Math.random() * 2_000_000) + 1,
          botCount: 3,
          ...(initialGraph !== undefined ? { graph: initialGraph } : {}),
        } as ClientToServerMessage);
      }, 380);
      return () => clearTimeout(t);
    }
  }, [autoStart, snapshot, myPlayerId, initialGraph, send]);

  // 6-second connection timeout fallback
  useEffect(() => {
    if (snapshot !== null) return;
    const id = setTimeout(() => setConnTimedOut(true), 6000);
    return () => clearTimeout(id);
  }, [snapshot]);

  // Clear per-round accusation seal & hover whenever round or node changes
  useEffect(() => {
    setAccusedTargetId(null);
    setHoveredTargetId(null);
  }, [snapshot?.round, snapshot?.currentNodeId]);

  // Auto-reveal Tarot card on Verdict Finale so player sees full arcana summary
  useEffect(() => {
    if (snapshot?.phase === 'finished') {
      setTarotFlipped(true);
    }
  }, [snapshot?.phase]);

  const copyCode = () => {
    void navigator.clipboard.writeText(roomCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const myPlayer = snapshot?.players.find((p) => p.id === myPlayerId);

  // Preserve voteTargets fallback so curse_all ties never leave 0 buttons
  const voteTargets = useMemo(() => {
    if (!snapshot) return [];
    const uncursedRivals = snapshot.players.filter(
      (p) => p.isActive && !p.isCursed && p.id !== myPlayerId,
    );
    return uncursedRivals.length > 0
      ? uncursedRivals
      : snapshot.players.filter((p) => p.isActive);
  }, [snapshot, myPlayerId]);

  const voteTargetIdSet = useMemo(
    () => new Set(voteTargets.map((p) => p.id)),
    [voteTargets],
  );

  const handleCastAccusation = useCallback(
    (targetId: string) => {
      if (!snapshot || !snapshot.canVote || accusedTargetId !== null) return;
      const isSelfBlocked = targetId === myPlayerId && voteTargets.length > 1;
      if (isSelfBlocked || !voteTargetIdSet.has(targetId)) return;
      setAccusedTargetId(targetId);
      setHoveredTargetId(null);
      send({ type: 'CAST_VOTE', targetId });
      playVoteCastSfx();
    },
    [snapshot, accusedTargetId, myPlayerId, voteTargets.length, voteTargetIdSet, send],
  );

  const errorBanner =
    roomError !== null ? (
      <div
        role="alert"
        className="shrink-0 flex items-center gap-2 px-4 py-2 bg-[#250d15] border-b border-[#e11d48]/45 text-xs text-[#fda4af]"
      >
        <AlertTriangle size={14} className="text-[#e11d48] shrink-0" />
        <span className="flex-1">{roomError}</span>
        <button
          type="button"
          onClick={() => setRoomError(null)}
          className="p-0.5 rounded text-[#fda4af] hover:text-[#f3ead8]"
          aria-label="Dismiss room error"
        >
          <X size={14} />
        </button>
      </div>
    ) : null;

  // -------------------------------------------------------------------------
  // Summoning / Connection Error States
  // -------------------------------------------------------------------------

  if (status === 'connecting' || !snapshot) {
    return (
      <div className="flex flex-col items-center justify-center h-full px-6 gap-4 bg-transparent text-[#f3ead8]">
        {errorBanner}
        {!connTimedOut ? (
          <>
            <div className="w-14 h-14 rounded-full border border-[#c8a253]/50 bg-[#141219] flex items-center justify-center shadow-[0_0_28px_rgba(200,162,83,0.18)]">
              <Compass size={26} className="text-[#c8a253] animate-spin" />
            </div>
            <div className="text-center">
              <h2 className="font-display font-bold text-lg tracking-wider text-[#f3ead8]">
                Summoning Room <span className="font-mono text-[#c8a253]">{roomCode}</span>...
              </h2>
              <p className="text-xs text-[#a8a093] mt-1">
                Binding Durable Object state and lighting the séance ledger
              </p>
            </div>
          </>
        ) : (
          <div className="brass-corners max-w-md w-full bg-[#141219] border border-[rgba(200,162,83,0.35)] rounded-lg p-6 text-center space-y-4">
            <div className="w-12 h-12 mx-auto rounded-full bg-[#0b0a0e] border border-[#c8a253]/40 flex items-center justify-center">
              <Hourglass size={22} className="text-[#c8a253]" />
            </div>
            <div>
              <div className="font-display font-semibold text-base text-[#f3ead8]">
                Summoning Taking Longer Than Expected
              </div>
              <p className="text-xs text-[#a8a093] mt-1">
                The WebSocket conduit may be warming up or blocked by your network.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  setConnTimedOut(false);
                  socketRef.current?.close();
                  const existing = sessionStorage.getItem(sessionKey(roomCode));
                  const ws = new PartySocket({
                    host: window.location.host,
                    party: 'forge-room-server',
                    room: roomCode,
                  });
                  socketRef.current = ws;
                  attachSocketHandlers(ws, existing);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded bg-[#c8a253] hover:bg-[#dfc079] text-[#0b0a0e] text-xs font-bold border border-[#dfc079] transition-colors"
              >
                <RefreshCw size={13} />
                <span>Retry Connection</span>
              </button>
              <button
                type="button"
                onClick={onReturnToLab}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#0b0a0e] hover:bg-[#1b1822] text-[#f3ead8] text-xs border border-[rgba(200,162,83,0.3)] transition-colors"
              >
                <ArrowLeft size={13} className="text-[#c8a253]" />
                <span>Back to Lab</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="flex flex-col items-center justify-center h-full px-6 gap-4 bg-transparent">
        <div className="w-12 h-12 rounded-full bg-[#250d15] border border-[#e11d48]/50 flex items-center justify-center">
          <Skull size={22} className="text-[#e11d48]" />
        </div>
        <div className="text-center">
          <div className="font-display font-bold text-base text-[#f3ead8]">
            Séance Conduit Severed
          </div>
          <p className="text-xs text-[#a8a093] mt-1">
            Could not maintain WebSocket link to room {roomCode}.
          </p>
        </div>
        <button
          type="button"
          onClick={onReturnToLab}
          className="inline-flex items-center gap-2 px-4 py-2 rounded bg-[#141219] hover:bg-[#1b1822] text-[#f3ead8] text-xs border border-[rgba(200,162,83,0.35)] transition-colors"
        >
          <ArrowLeft size={13} className="text-[#c8a253]" />
          <span>Return to Lab</span>
        </button>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Derived Phase State
  // -------------------------------------------------------------------------

  const isLobby = snapshot.phase === 'lobby';
  const isFinished = snapshot.phase === 'finished';
  const isActive = snapshot.phase === 'active';
  const isHost = snapshot.hostPlayerId === myPlayerId;
  const isPrompt = isActive && snapshot.currentNodeType === 'prompt_phase';
  const isVote = isActive && snapshot.currentNodeType === 'vote_tally';
  const isBoundByCurse =
    Boolean(myPlayer?.isCursed) && !snapshot.canVote && accusedTargetId === null;

  const stageTitle = isLobby
    ? 'The Summoning Circle'
    : isFinished
      ? 'The Ritual Concludes'
      : cleanRitualLabel(snapshot.currentNodeLabel) || 'Active Ritual';

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-transparent overflow-hidden">
      {errorBanner}

      {/* Two-Column Candlelit Séance Split (md:grid-cols-[330px_1fr], single scrollable column on mobile) */}
      <div
        ref={mobileScrollRef}
        className="flex-1 min-h-0 overflow-y-auto md:overflow-hidden grid grid-cols-1 md:grid-cols-[330px_1fr]"
      >
        {/* =================================================================
            LEFT COLUMN — Private Sanctum, Live Rule-Graph & Séance Roster
        ================================================================== */}
        <aside className="md:h-full md:overflow-y-auto bg-[#141219]/88 border-b md:border-b-0 md:border-r border-[rgba(200,162,83,0.24)] p-4 sm:p-5 space-y-4 backdrop-blur">
          {/* Private Sanctum: Holographic Pointer-Tilting 3D Tarot Card */}
          <section aria-label="Private Sanctum">
            <div className="flex items-center justify-between mb-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#a8a093]">
                Private Sanctum
              </span>
              <span className="font-mono text-[10px] text-[#c8a253]">
                {tarotFlipped ? 'Revealed' : 'Sealed'}
              </span>
            </div>

            <SecretRoleTarotCard
              secretRole={myPlayer?.secretRole}
              isCursed={Boolean(myPlayer?.isCursed)}
              isLobby={isLobby}
              flipped={tarotFlipped}
              onToggleFlip={() => setTarotFlipped((f) => !f)}
            />
          </section>

          {/* MiniLiveGraph — Live Rule-Graph Execution Mirror */}
          <MiniLiveGraph
            graph={initialGraph}
            currentNodeId={snapshot.currentNodeId}
            currentNodeLabel={snapshot.currentNodeLabel}
            currentNodeType={snapshot.currentNodeType}
            round={snapshot.round}
            stepCount={snapshot.stepCount}
            phase={snapshot.phase}
          />

          {/* Séance Roster — Two-row cards so Mortal-NNN handles NEVER truncate */}
          <section aria-label="Séance Roster">
            <div className="flex items-center justify-between mb-2.5">
              <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-[#a8a093]">
                <Users size={12} className="text-[#c8a253]" />
                <span>Séance Circle ({snapshot.players.length})</span>
              </div>
              {!isLobby && (
                <span className="font-mono text-[10px] text-[#34d399]">
                  {snapshot.players.filter((p) => !p.isCursed).length} alive
                </span>
              )}
            </div>

            <div className="space-y-2">
              {snapshot.players.map((p) => {
                const CrestIcon = getPlayerCrestIcon(
                  p.id,
                  p.isBot,
                  p.botPersona as BotPersona | null,
                );
                const isMe = p.id === myPlayerId;
                const isPlayerHost = p.id === snapshot.hostPlayerId;

                const ringStyle = p.isCursed
                  ? 'border-[#e11d48] bg-[#e11d48]/15 text-[#fda4af]'
                  : isLobby
                    ? 'border-[#c8a253]/55 bg-[#0b0a0e] text-[#c8a253]'
                    : 'border-[#34d399]/75 bg-[#34d399]/10 text-[#34d399]';

                const cardBorder = p.isCursed
                  ? 'border-[#e11d48]/40 bg-[#250d15]/45'
                  : isMe
                    ? 'border-[#c8a253]/45 bg-[#1b1822]/90'
                    : 'border-[rgba(200,162,83,0.18)] bg-[#0b0a0e]/65';

                return (
                  <div
                    key={p.id}
                    className={`flex items-start gap-2.5 px-3 py-2.5 rounded-md border transition-colors ${cardBorder}`}
                  >
                    <div
                      className={`w-8 h-8 rounded-full border flex items-center justify-center shrink-0 mt-0.5 ${ringStyle}`}
                    >
                      <CrestIcon size={15} />
                    </div>

                    <div className="flex-1 min-w-0">
                      {/* Row 1: Full untruncated player handle + (you) + Host crown */}
                      <div className="flex flex-wrap items-center gap-1.5 leading-snug">
                        <span className="font-mono text-xs font-medium text-[#f3ead8] break-words">
                          {p.name}
                        </span>
                        {isMe && (
                          <span className="px-1.5 py-0.5 rounded bg-[#c8a253]/18 border border-[#c8a253]/45 font-mono text-[10px] text-[#dfc079] shrink-0">
                            (you)
                          </span>
                        )}
                        {isPlayerHost && (
                          <span
                            className="p-0.5 rounded bg-[#c8a253]/12 border border-[#c8a253]/30 text-[#c8a253] shrink-0"
                            title="Room Host"
                          >
                            <Crown size={10} />
                          </span>
                        )}
                      </div>

                      {/* Row 2: Status badge (Alive / Cursed) + persona or unveiled role */}
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#a8a093]">
                        {p.isCursed ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-[#e11d48]/20 border border-[#e11d48]/50 text-[10px] text-[#fda4af]">
                            <Skull size={10} />
                            <span>Cursed</span>
                          </span>
                        ) : !isLobby ? (
                          <span className="text-[10px] text-[#34d399]">Alive</span>
                        ) : null}

                        <span>
                          {isFinished && p.secretRole
                            ? `Role: ${p.secretRole}`
                            : p.isBot && p.botPersona
                              ? `${p.botPersona} automaton`
                              : 'Mortal'}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </aside>

        {/* =================================================================
            RIGHT COLUMN — Ouija Séance Table, Scrolls & Verdict Finale
        ================================================================== */}
        <section ref={rightPaneScrollRef} className="md:h-full md:overflow-y-auto flex flex-col">
          {/* Atmospheric Phase Header */}
          <header className="shrink-0 px-4 sm:px-7 py-3.5 border-b border-[rgba(200,162,83,0.22)] bg-[#141219]/75 backdrop-blur">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-widest text-[#c8a253]">
                  {isLobby ? (
                    <span>Preparation Phase</span>
                  ) : isFinished ? (
                    <span>Final Judgment</span>
                  ) : (
                    <span>Round {snapshot.round}</span>
                  )}
                  <span className="text-[#a8a093]/50">·</span>
                  <span className="text-[#a8a093]">Room {roomCode}</span>
                </div>
                <h1 className="font-display font-bold text-lg sm:text-xl tracking-wide text-[#f3ead8] mt-0.5">
                  {stageTitle}
                </h1>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={copyCode}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-[#141219] hover:bg-[#1b1822] border border-[rgba(200,162,83,0.3)] hover:border-[#c8a253] text-xs font-mono text-[#f3ead8] transition-colors"
                  title="Copy room code"
                >
                  <span>{roomCode}</span>
                  {copied ? (
                    <Check size={12} className="text-[#34d399]" />
                  ) : (
                    <Copy size={12} className="text-[#c8a253]" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={onReturnToLab}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-[#141219] hover:bg-[#1b1822] border border-[rgba(200,162,83,0.25)] hover:border-[#c8a253] text-xs text-[#a8a093] hover:text-[#f3ead8] transition-colors"
                >
                  <ArrowLeft size={13} className="text-[#c8a253]" />
                  <span>Forge</span>
                </button>
              </div>
            </div>
          </header>

          {/* Stage Body */}
          <div className="flex-1 p-4 sm:p-6 max-w-4xl w-full mx-auto space-y-5">
            {/* -------------------------------------------------------------
                LOBBY STAGE
            -------------------------------------------------------------- */}
            {isLobby && (
              <>
                <div className="brass-corners rounded-lg bg-[#141219]/92 border border-[rgba(200,162,83,0.34)] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="font-mono text-[11px] uppercase tracking-widest text-[#a8a093]">
                      Summoning Sigil
                    </div>
                    <div className="font-mono font-bold text-3xl tracking-[0.25em] text-[#c8a253] mt-1">
                      {roomCode}
                    </div>
                    <p className="text-xs text-[#a8a093] mt-1">
                      Share this 4-letter code so fellow mortals can join from the top bar.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={copyCode}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-[#1b1822] hover:bg-[#c8a253]/20 border border-[#c8a253]/45 text-xs font-medium text-[#f3ead8] transition-colors shrink-0"
                  >
                    {copied ? (
                      <>
                        <Check size={14} className="text-[#34d399]" />
                        <span>Sigil Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy size={14} className="text-[#c8a253]" />
                        <span>Copy Room Code</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Live Lobby Nickname Form */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const trimmed = nicknameDraft.trim().slice(0, 32);
                    if (!trimmed) return;
                    const saved = setStoredPlayerName(trimmed);
                    setNicknameDraft(saved);
                    onPlayerNameChange?.(saved);
                    const tok = sessionStorage.getItem(sessionKey(roomCode)) ?? undefined;
                    send({ type: 'JOIN', playerName: saved, sessionToken: tok });
                    setAliasSaved(true);
                    setTimeout(() => setAliasSaved(false), 1500);
                  }}
                  className="rounded-lg bg-[#141219]/92 border border-[rgba(200,162,83,0.25)] p-4 flex flex-wrap items-center gap-3"
                >
                  <div className="flex items-center gap-1.5 text-xs text-[#a8a093] shrink-0">
                    <Feather size={13} className="text-[#c8a253]" />
                    <span>Your Alias</span>
                  </div>
                  <input
                    aria-label="Lobby player handle"
                    value={nicknameDraft}
                    onChange={(e) => setNicknameDraft(e.target.value)}
                    maxLength={32}
                    placeholder="Mortal-101"
                    className="flex-1 min-w-[150px] px-3 py-1.5 rounded bg-[#0b0a0e] border border-[rgba(200,162,83,0.3)] text-xs font-mono text-[#f3ead8] focus:outline-none focus:border-[#c8a253]"
                  />
                  <button
                    type="submit"
                    disabled={!nicknameDraft.trim()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-[#1b1822] hover:bg-[#c8a253]/20 disabled:opacity-40 text-xs font-medium text-[#f3ead8] border border-[rgba(200,162,83,0.35)] transition-colors"
                  >
                    {aliasSaved ? (
                      <>
                        <Check size={12} className="text-[#34d399]" />
                        <span>Updated</span>
                      </>
                    ) : (
                      <span>Update Alias</span>
                    )}
                  </button>
                </form>

                {/* Host Automaton Summoning Controls */}
                {isHost && snapshot.players.length < 8 && (
                  <div className="rounded-lg bg-[#141219]/92 border border-[rgba(200,162,83,0.22)] p-4 space-y-3">
                    <div className="font-mono text-[11px] uppercase tracking-widest text-[#a8a093]">
                      Bind Haunted Automatons ({snapshot.players.length}/8 Seats)
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(['wraith', 'ghoul', 'specter', 'phantom'] as BotPersona[]).map(
                        (persona) => {
                          const meta = BOT_PERSONA_META[persona];
                          const PersonaIcon = meta.Icon;
                          return (
                            <button
                              key={persona}
                              type="button"
                              onClick={() => send({ type: 'ADD_BOT', persona })}
                              className="flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-[#0b0a0e] hover:bg-[#1b1822] text-xs font-mono text-[#f3ead8] border border-[rgba(200,162,83,0.28)] hover:border-[#c8a253] transition-colors"
                            >
                              <PersonaIcon size={13} className={meta.accentClass} />
                              <span>+ {persona}</span>
                            </button>
                          );
                        },
                      )}
                    </div>
                  </div>
                )}

                {/* Start Ritual CTA */}
                <div className="pt-1 flex flex-col sm:flex-row items-center gap-3">
                  {isHost ? (
                    <button
                      type="button"
                      onClick={() => {
                        startSentRef.current = true;
                        send({
                          type: 'START_GAME',
                          seed: Math.floor(Math.random() * 2_000_000) + 1,
                          botCount: 0,
                          ...(initialGraph !== undefined ? { graph: initialGraph } : {}),
                        } as ClientToServerMessage);
                      }}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3 rounded bg-[#c8a253] hover:bg-[#dfc079] text-[#0b0a0e] font-bold text-sm border border-[#dfc079] transition-colors shadow-[0_6px_24px_rgba(200,162,83,0.3)]"
                    >
                      <Flame size={16} className="text-[#0b0a0e]" />
                      <span>Start Ritual</span>
                    </button>
                  ) : (
                    <div className="text-xs font-mono text-[#a8a093] py-2">
                      Awaiting the Host to kindle the séance…
                    </div>
                  )}
                </div>
              </>
            )}

            {/* -------------------------------------------------------------
                CENTERPIECE: CANDLELIT OUIJA SÉANCE TABLE (Active & Finished)
            -------------------------------------------------------------- */}
            {(isActive || isFinished) && (
              <SeanceTableStage
                players={snapshot.players}
                myPlayerId={myPlayerId}
                hostPlayerId={snapshot.hostPlayerId}
                phase={snapshot.phase}
                isVote={isVote}
                canVote={snapshot.canVote}
                voteTargetIds={voteTargetIdSet}
                hoveredTargetId={hoveredTargetId}
                accusedTargetId={accusedTargetId}
                onHoverTarget={setHoveredTargetId}
                onSelectAccuse={handleCastAccusation}
                deadlineMs={snapshot.deadlineMs}
                winnerGroup={snapshot.winnerGroup}
                onPlayAgain={onPlayAgain}
                onReturnToLab={onReturnToLab}
              />
            )}

            {/* -------------------------------------------------------------
                ACTIVE STAGE — PROMPT PHASE
            -------------------------------------------------------------- */}
            {isPrompt && (
              <div className="brass-corners rounded-lg bg-[#141219]/95 border border-[rgba(200,162,83,0.35)] p-5 sm:p-6 space-y-4 shadow-[0_14px_36px_rgba(0,0,0,0.6)]">
                <div className="flex items-center gap-2 text-[#c8a253]">
                  <ScrollText size={16} />
                  <span className="font-display font-bold text-sm tracking-wider uppercase text-[#f3ead8]">
                    Testimony Ledger
                  </span>
                </div>

                <blockquote className="border-l-2 border-[#c8a253] pl-3.5 py-1 text-sm sm:text-base text-[#f3ead8] italic leading-relaxed">
                  {snapshot.promptText ?? cleanRitualLabel(snapshot.currentNodeLabel)}
                </blockquote>

                {snapshot.canSubmit ? (
                  <div className="space-y-3 pt-1">
                    <textarea
                      aria-label="Your testimony"
                      value={submitText}
                      onChange={(e) => setSubmitText(e.target.value)}
                      placeholder="Inscribe your testimony for the séance circle…"
                      maxLength={500}
                      rows={3}
                      className="w-full px-3.5 py-2.5 rounded bg-[#0b0a0e] border border-[rgba(200,162,83,0.32)] text-sm text-[#f3ead8] placeholder-[#a8a093]/55 resize-none focus:outline-none focus:border-[#c8a253]"
                    />
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs text-[#a8a093]">
                        {submitText.length}/500
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (!submitText.trim()) return;
                          send({ type: 'SUBMIT_PROMPT', content: submitText.trim() });
                          setSubmitText('');
                        }}
                        disabled={!submitText.trim()}
                        className="inline-flex items-center gap-2 px-5 py-2 rounded bg-[#c8a253] hover:bg-[#dfc079] disabled:opacity-35 text-xs sm:text-sm text-[#0b0a0e] font-bold border border-[#dfc079] transition-colors"
                      >
                        <Send size={13} />
                        <span>Seal Testimony</span>
                      </button>
                    </div>
                  </div>
                ) : myPlayer?.isCursed ? (
                  <div className="flex items-center justify-center gap-1.5 rounded bg-[#250d15]/60 border border-[#e11d48]/40 px-4 py-3 text-xs font-mono text-[#fda4af] text-center">
                    <Skull size={12} className="text-[#e11d48] shrink-0" />
                    <span>
                      Bound by the Curse — awaiting the living circle’s testimonies (
                      {snapshot.submissions.length}/
                      {snapshot.players.filter((p) => !p.isCursed).length})…
                    </span>
                  </div>
                ) : (
                  <div className="rounded bg-[#0b0a0e]/80 border border-[rgba(200,162,83,0.2)] px-4 py-3 text-xs font-mono text-[#a8a093] text-center">
                    {snapshot.submissions.length}/
                    {snapshot.players.filter((p) => !p.isCursed).length} testimonies sealed in
                    the ledger…
                  </div>
                )}
              </div>
            )}

            {/* -------------------------------------------------------------
                ACTIVE STAGE — VOTE TALLY PHASE (High-Contrast Scrolls + Accuse)
            -------------------------------------------------------------- */}
            {isVote && (
              <div className="space-y-5">
                {snapshot.submissions.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-widest text-[#a8a093]">
                      <ScrollText size={13} className="text-[#c8a253]" />
                      <span>Unsealed Testimony Scrolls</span>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5">
                      {snapshot.submissions.map((sub, idx) => {
                        const cleaned = stripRoundPrefix(sub.content).trim();
                        return (
                          <div
                            key={sub.submissionId}
                            className="brass-corners rounded-md bg-[#1a161f] border border-[rgba(200,162,83,0.28)] border-l-2 border-l-[#c8a253] px-4 py-3 shadow-[0_8px_22px_rgba(0,0,0,0.5)]"
                          >
                            <div className="font-mono text-[11px] text-[#c8a253] mb-1">
                              Testimony #{idx + 1}
                            </div>
                            <div className="text-sm text-[#f3ead8] italic leading-relaxed">
                              {cleaned.length > 0 ? (
                                <>&ldquo;{cleaned}&rdquo;</>
                              ) : (
                                <span className="text-[#a8a093] not-italic">
                                  [Remained silent as the candle burned down]
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Tactile Accusation Cards — synced 1:1 with Ouija Planchette */}
                <div className="brass-corners rounded-lg bg-[#141219]/95 border border-[rgba(200,162,83,0.34)] p-5 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Scale size={15} className="text-[#e11d48]" />
                      <span className="font-display font-bold text-sm tracking-wider uppercase text-[#f3ead8]">
                        Cast Your Accusation
                      </span>
                    </div>
                    <span
                      className={`font-mono text-[11px] ${
                        isBoundByCurse ? 'text-[#fda4af]' : 'text-[#a8a093]'
                      }`}
                    >
                      {snapshot.canVote && accusedTargetId === null
                        ? 'Hover or click to aim planchette'
                        : isBoundByCurse
                          ? 'Bound by the Curse'
                          : 'Judgment wax-sealed'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {voteTargets.map((p) => {
                      const CrestIcon = getPlayerCrestIcon(
                        p.id,
                        p.isBot,
                        p.botPersona as BotPersona | null,
                      );
                      const isSelfBlocked = p.id === myPlayerId && voteTargets.length > 1;
                      const isAccused = accusedTargetId === p.id;
                      const isHovered = hoveredTargetId === p.id;
                      const votingLocked = !snapshot.canVote || accusedTargetId !== null;

                      return (
                        <button
                          key={p.id}
                          type="button"
                          onMouseEnter={() => {
                            if (!votingLocked && !isSelfBlocked) setHoveredTargetId(p.id);
                          }}
                          onMouseLeave={() => setHoveredTargetId(null)}
                          onFocus={() => {
                            if (!votingLocked && !isSelfBlocked) setHoveredTargetId(p.id);
                          }}
                          onBlur={() => setHoveredTargetId(null)}
                          onClick={() => handleCastAccusation(p.id)}
                          disabled={isSelfBlocked || (votingLocked && !isAccused)}
                          className={`flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-md border text-left transition-colors ${
                            isAccused
                              ? 'bg-[#e11d48]/22 border-[#e11d48] text-[#f3ead8] shadow-[0_0_18px_rgba(225,29,72,0.4)]'
                              : isHovered
                                ? 'bg-[#250d15]/80 border-[#e11d48]/80 text-[#f3ead8]'
                                : 'bg-[#0b0a0e] hover:bg-[#250d15]/60 border-[rgba(200,162,83,0.28)] hover:border-[#e11d48]/70 text-[#f3ead8] disabled:opacity-40'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`w-7 h-7 rounded-full border flex items-center justify-center shrink-0 ${
                                isAccused || isHovered
                                  ? 'border-[#e11d48] bg-[#e11d48]/25 text-[#fda4af]'
                                  : 'border-[rgba(200,162,83,0.35)] bg-[#141219] text-[#c8a253]'
                              }`}
                            >
                              <CrestIcon size={13} />
                            </span>
                            <span className="font-mono text-xs font-medium break-words">
                              {p.name}
                            </span>
                          </div>

                          {isAccused ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#e11d48] text-[#f3ead8] font-mono font-bold text-[10px] tracking-wider uppercase shrink-0">
                              <ShieldAlert size={10} />
                              <span>ACCUSED</span>
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded border border-[#e11d48]/45 text-[#fda4af] font-mono text-[10px] uppercase tracking-wider shrink-0">
                              Accuse
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {(!snapshot.canVote || accusedTargetId !== null) &&
                    (isBoundByCurse ? (
                      <div className="flex items-center justify-center gap-1.5 text-xs font-mono text-[#fda4af] text-center pt-1">
                        <Skull size={12} className="text-[#e11d48] shrink-0" />
                        <span>
                          Bound by the Curse — only uncursed mortals may cast judgment this round.
                        </span>
                      </div>
                    ) : (
                      <div className="text-xs font-mono text-[#a8a093] text-center pt-1">
                        Accusation wax-sealed — awaiting the circle’s tally…
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* Active Transitional Gate */}
            {isActive && !isPrompt && !isVote && (
              <div className="brass-corners rounded-lg bg-[#141219]/92 border border-[rgba(200,162,83,0.3)] p-5 text-center space-y-1.5">
                <Sparkles size={18} className="text-[#c8a253] mx-auto" />
                <div className="font-display font-semibold text-base text-[#f3ead8]">
                  {cleanRitualLabel(snapshot.currentNodeLabel)}
                </div>
                <p className="text-xs font-mono text-[#a8a093]">
                  Evaluating ritual gate invariants…
                </p>
              </div>
            )}

            {/* -------------------------------------------------------------
                VERDICT FINALE DETAILS (Full Role Cards + Unsealed Scrolls)
            -------------------------------------------------------------- */}
            {isFinished && (
              <div className="space-y-5">
                {/* Full Secret-Role Reveal Cards (Staggered Entrance + Untruncated Handles) */}
                <div className="space-y-2.5">
                  <div className="font-mono text-[11px] uppercase tracking-widest text-[#a8a093]">
                    Unveiled Arcana — Full Circle Reveal
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {snapshot.players.map((p, idx) => {
                      const arcana = getSecretRoleArcana(p.secretRole);
                      const RoleIcon = arcana.Icon;
                      const isMe = p.id === myPlayerId;
                      return (
                        <div
                          key={p.id}
                          style={{ animationDelay: `${idx * 90}ms` }}
                          className={`reveal-stagger-in rounded-md border p-3.5 flex items-start gap-3 ${
                            p.isCursed
                              ? 'bg-[#250d15]/65 border-[#e11d48]/45'
                              : 'bg-[#141219]/92 border-[rgba(200,162,83,0.3)]'
                          }`}
                        >
                          <div
                            className={`w-9 h-9 rounded-full border flex items-center justify-center shrink-0 mt-0.5 ${
                              p.isCursed
                                ? 'border-[#e11d48]/70 bg-[#e11d48]/15 text-[#fda4af]'
                                : 'border-[#c8a253]/55 bg-[#0b0a0e] text-[#c8a253]'
                            }`}
                          >
                            <RoleIcon size={16} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-xs font-medium text-[#f3ead8] break-words">
                                {p.name}
                              </span>
                              {isMe && (
                                <span className="px-1.5 py-0.5 rounded bg-[#c8a253]/18 border border-[#c8a253]/40 font-mono text-[10px] text-[#dfc079]">
                                  (you)
                                </span>
                              )}
                              {p.isCursed ? (
                                <span className="ml-auto inline-flex items-center gap-1 font-mono text-[10px] text-[#fda4af]">
                                  <Skull size={10} />
                                  Cursed
                                </span>
                              ) : (
                                <span className="ml-auto font-mono text-[10px] text-[#34d399]">
                                  Alive
                                </span>
                              )}
                            </div>
                            <div className="font-display font-bold text-sm text-[#c8a253] mt-0.5">
                              {p.secretRole ?? 'Unassigned'}
                            </div>
                            <div className="text-[11px] text-[#a8a093] leading-snug mt-0.5">
                              {arcana.objective}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Revealed Testimony Ledger */}
                {snapshot.submissions.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="font-mono text-[11px] uppercase tracking-widest text-[#a8a093]">
                      Testimony Authorship Unsealed
                    </div>
                    <div className="space-y-2">
                      {snapshot.submissions.map((sub, idx) => {
                        const author = snapshot.players.find(
                          (p) => p.id === sub.revealedAuthorId,
                        );
                        const cleaned = stripRoundPrefix(sub.content).trim();
                        return (
                          <div
                            key={sub.submissionId}
                            className="brass-corners rounded-md bg-[#1a161f] border border-[rgba(200,162,83,0.26)] border-l-2 border-l-[#c8a253] px-4 py-3"
                          >
                            <div className="flex items-center justify-between text-[11px] font-mono mb-1">
                              <span className="text-[#c8a253]">
                                {author?.name ?? 'Unknown Mortal'}
                              </span>
                              <span className="text-[#a8a093]">Scroll #{idx + 1}</span>
                            </div>
                            <div className="text-sm text-[#f3ead8] italic">
                              {cleaned.length > 0 ? (
                                <>&ldquo;{cleaned}&rdquo;</>
                              ) : (
                                <span className="text-[#a8a093] not-italic">
                                  [Remained silent as the candle burned down]
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
