/**
 * src/client/components/SeanceTableStage.tsx
 * Candlelit Circular Ouija & Carved-Brass Alchemy Table Stage.
 *
 * Features:
 *  - Smoked-walnut & carved-brass circular Ouija board with slowly rotating
 *    alchemy rune ring and 4 flickering corner candlelights.
 *  - Antique Brass Pocket-Watch Countdown Dial anchored top-right (`deadlineMs`).
 *  - Radial player medallions for 2–8 players with FULL untruncated handles,
 *    `(you)` tag, Host crown, and Alive (emerald) vs. Cursed (crimson) states.
 *  - Spring-animated Brass-and-Glass Ouija Planchette that glides & fires a
 *    luminous crimson accusation beam toward `hoveredTargetId ?? accusedTargetId`.
 *  - Verdict Finale radial shockwave + `THE RITUAL CONCLUDES` centerpiece with
 *    `Play Again` & `Return to Forge` CTAs and staggered role reveals.
 */

import { useState, useEffect } from 'react';
import { Crown, Skull, ShieldAlert, Flame, RefreshCw, Sparkles } from 'lucide-react';
import type { WirePlayer, BotPersona } from '../../shared/index.js';
import { getPlayerCrestIcon, formatVerdictHeadline } from '../utils/ritualUI.js';

interface SeanceTableStageProps {
  players: WirePlayer[];
  myPlayerId: string | null;
  hostPlayerId?: string | null;
  phase: 'lobby' | 'active' | 'finished';
  isVote: boolean;
  canVote: boolean;
  voteTargetIds: ReadonlySet<string>;
  hoveredTargetId: string | null;
  accusedTargetId: string | null;
  onHoverTarget: (playerId: string | null) => void;
  onSelectAccuse: (playerId: string) => void;
  deadlineMs?: number | null;
  winnerGroup?: string | null;
  onPlayAgain?: () => void;
  onReturnToLab: () => void;
}

// ---------------------------------------------------------------------------
// Antique Brass Pocket-Watch Countdown Dial
// ---------------------------------------------------------------------------

function PocketWatchDial({
  deadlineMs,
  phase,
}: {
  deadlineMs?: number | null;
  phase: 'lobby' | 'active' | 'finished';
}) {
  const [remainingMs, setRemainingMs] = useState<number | null>(null);
  const [totalMs, setTotalMs] = useState<number | null>(null);

  useEffect(() => {
    if (!deadlineMs || phase !== 'active') {
      setRemainingMs(null);
      setTotalMs(null);
      return;
    }
    const now = Date.now();
    const diff = Math.max(0, deadlineMs - now);
    setTotalMs(Math.max(1000, diff));
    setRemainingMs(diff);

    const id = window.setInterval(() => {
      const r = Math.max(0, deadlineMs - Date.now());
      setRemainingMs(r);
      if (r <= 0) window.clearInterval(id);
    }, 200);

    return () => window.clearInterval(id);
  }, [deadlineMs, phase]);

  const R = 20;
  const CIRC = 2 * Math.PI * R;
  const hasTimer = remainingMs !== null && totalMs !== null && totalMs > 0;
  const pct = hasTimer ? Math.max(0, Math.min(1, remainingMs / totalMs)) : phase === 'finished' ? 0 : 1;
  const secs = hasTimer ? Math.ceil(remainingMs / 1000) : null;
  const isUrgent = secs !== null && secs <= 10;

  const strokeColor =
    phase === 'finished'
      ? '#c8a253'
      : !hasTimer
        ? '#c8a253'
        : isUrgent
          ? '#e11d48'
          : pct > 0.5
            ? '#34d399'
            : '#c8a253';

  return (
    <div
      aria-label="Ritual Pocket-Watch Timer"
      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-full bg-[#141219]/95 border shadow-[0_8px_24px_rgba(0,0,0,0.65)] z-20 ${
        isUrgent
          ? 'border-[#e11d48]/80 deadlock-node-pulse'
          : 'border-[rgba(200,162,83,0.4)]'
      }`}
    >
      <div className="relative w-10 h-10 flex items-center justify-center shrink-0">
        <svg viewBox="0 0 52 52" className="w-10 h-10 overflow-visible" aria-hidden="true">
          {/* Pocket-watch crown loop */}
          <circle
            cx="26"
            cy="3"
            r="3"
            fill="none"
            stroke="#c8a253"
            strokeWidth="1.4"
          />
          {/* Outer brass case */}
          <circle
            cx="26"
            cy="27"
            r="22"
            fill="#0b0a0e"
            stroke="rgba(200, 162, 83, 0.55)"
            strokeWidth="1.5"
          />
          {/* Track */}
          <circle
            cx="26"
            cy="27"
            r={R}
            fill="none"
            stroke="rgba(200, 162, 83, 0.16)"
            strokeWidth="2.8"
          />
          {/* Animated arc */}
          <circle
            cx="26"
            cy="27"
            r={R}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeDasharray={CIRC}
            strokeDashoffset={CIRC * (1 - pct)}
            transform="rotate(-90 26 27)"
          />
        </svg>
        <span
          className={`absolute inset-0 top-[2px] flex items-center justify-center font-mono text-[10px] font-bold ${
            isUrgent ? 'text-[#fda4af]' : 'text-[#f3ead8]'
          }`}
        >
          {secs !== null ? `${secs}s` : phase === 'finished' ? 'END' : 'LIVE'}
        </span>
      </div>

      <div className="hidden sm:block pr-1">
        <div className="font-mono text-[9px] uppercase tracking-widest text-[#a8a093] leading-none">
          Chronometer
        </div>
        <div className="font-mono text-[11px] font-semibold text-[#f3ead8] leading-tight mt-0.5">
          {secs !== null ? `${secs}s left` : phase === 'finished' ? 'Toll Struck' : 'In Sync'}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// SeanceTableStage
// ---------------------------------------------------------------------------

export function SeanceTableStage({
  players,
  myPlayerId,
  hostPlayerId,
  phase,
  isVote,
  canVote,
  voteTargetIds,
  hoveredTargetId,
  accusedTargetId,
  onHoverTarget,
  onSelectAccuse,
  deadlineMs,
  winnerGroup,
  onPlayAgain,
  onReturnToLab,
}: SeanceTableStageProps) {
  const count = Math.max(1, players.length);
  const activeAimId = hoveredTargetId ?? accusedTargetId;
  const activeAimIndex = activeAimId ? players.findIndex((p) => p.id === activeAimId) : -1;

  // Radial seat geometry in 560x560 SVG space (1:1 with CSS % inside aspect-square)
  const SEAT_RADIUS_SVG = 192; // 192 / 560 = 34.2857%
  const SEAT_RADIUS_PCT = (SEAT_RADIUS_SVG / 560) * 100;
  const PLANCHETTE_GLIDE_SVG = 50;
  const PLANCHETTE_GLIDE_PCT = (PLANCHETTE_GLIDE_SVG / 560) * 100;

  const angleForIndex = (idx: number) => (2 * Math.PI * idx) / count - Math.PI / 2;

  const aimAngle = activeAimIndex >= 0 ? angleForIndex(activeAimIndex) : null;
  const planchetteDxPct = aimAngle !== null ? Math.cos(aimAngle) * PLANCHETTE_GLIDE_PCT : 0;
  const planchetteDyPct = aimAngle !== null ? Math.sin(aimAngle) * PLANCHETTE_GLIDE_PCT : 0;
  const planchetteRotDeg = aimAngle !== null ? (aimAngle * 180) / Math.PI + 90 : 0;

  const beamStart =
    aimAngle !== null
      ? {
          x: 280 + Math.cos(aimAngle) * PLANCHETTE_GLIDE_SVG,
          y: 280 + Math.sin(aimAngle) * PLANCHETTE_GLIDE_SVG,
        }
      : null;
  const beamEnd =
    aimAngle !== null
      ? {
          x: 280 + Math.cos(aimAngle) * SEAT_RADIUS_SVG,
          y: 280 + Math.sin(aimAngle) * SEAT_RADIUS_SVG,
        }
      : null;

  const isFinished = phase === 'finished';
  const verdictMeta = formatVerdictHeadline(winnerGroup);
  const shockwaveStroke =
    verdictMeta.tone === 'emerald'
      ? '#34d399'
      : verdictMeta.tone === 'crimson'
        ? '#e11d48'
        : '#c8a253';

  return (
    <div
      role="region"
      aria-label="Candlelit Ouija Séance Table"
      className="brass-corners relative rounded-xl bg-gradient-to-b from-[#15121b]/95 via-[#100e15]/95 to-[#0b0a0e]/95 border border-[rgba(200,162,83,0.34)] px-3 pt-3 pb-4 sm:p-5 shadow-[0_22px_55px_rgba(0,0,0,0.8)] overflow-hidden"
    >
      {/* 4 Warm Flickering Candlelight Corner Glows (strictly non-interactive) */}
      <div
        aria-hidden="true"
        className="candle-flicker pointer-events-none absolute -top-6 -left-6 w-36 h-36 rounded-full"
        style={{
          background:
            'radial-gradient(circle, rgba(245,158,11,0.22) 0%, rgba(200,162,83,0.08) 45%, transparent 72%)',
        }}
      />
      <div
        aria-hidden="true"
        className="candle-flicker pointer-events-none absolute -top-6 -right-6 w-36 h-36 rounded-full"
        style={{
          animationDelay: '0.7s',
          background:
            'radial-gradient(circle, rgba(245,158,11,0.2) 0%, rgba(200,162,83,0.07) 45%, transparent 72%)',
        }}
      />
      <div
        aria-hidden="true"
        className="candle-flicker pointer-events-none absolute -bottom-8 -left-6 w-40 h-40 rounded-full"
        style={{
          animationDelay: '1.3s',
          background:
            'radial-gradient(circle, rgba(245,158,11,0.18) 0%, rgba(200,162,83,0.06) 45%, transparent 72%)',
        }}
      />
      <div
        aria-hidden="true"
        className="candle-flicker pointer-events-none absolute -bottom-8 -right-6 w-40 h-40 rounded-full"
        style={{
          animationDelay: '1.9s',
          background:
            'radial-gradient(circle, rgba(245,158,11,0.2) 0%, rgba(200,162,83,0.07) 45%, transparent 72%)',
        }}
      />

      {/* Top Stage Header + Antique Brass Pocket-Watch Countdown Dial */}
      <div className="relative z-20 flex items-center justify-between gap-2 mb-1 sm:mb-2">
        <div className="flex items-center gap-1.5">
          <Sparkles size={13} className="text-[#c8a253] shrink-0" />
          <span className="font-mono text-[10px] sm:text-[11px] uppercase tracking-[0.16em] text-[#a8a093]">
            {isFinished
              ? 'Ouija Sanctum · Final Toll'
              : isVote
                ? 'Ouija Sanctum · Aim Planchette to Accuse'
                : 'Ouija Sanctum · Active Circle'}
          </span>
        </div>

        <PocketWatchDial deadlineMs={deadlineMs} phase={phase} />
      </div>

      {/* Responsive Aspect-Square Circular Table & Radial Seats (capped at 46vh so controls stay co-visible) */}
      <div className="relative w-full max-w-[min(440px,46vh)] aspect-square mx-auto select-none">
        {/* SVG Circular Antique Wood & Brass Ouija Table */}
        <svg
          viewBox="0 0 560 560"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          <defs>
            <radialGradient id="cfWalnutTable" cx="50%" cy="48%" r="50%">
              <stop offset="0%" stopColor="#2c1e18" />
              <stop offset="48%" stopColor="#1b1417" />
              <stop offset="82%" stopColor="#110e14" />
              <stop offset="100%" stopColor="#0b0a0e" />
            </radialGradient>
            <radialGradient id="cfBrassSheen" cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#dfc079" />
              <stop offset="55%" stopColor="#c8a253" />
              <stop offset="100%" stopColor="#785c26" />
            </radialGradient>
          </defs>

          {/* Outer tabletop shadow & wood surface */}
          <circle
            cx="280"
            cy="280"
            r="232"
            fill="url(#cfWalnutTable)"
            stroke="rgba(200, 162, 83, 0.42)"
            strokeWidth="2.2"
          />
          <circle
            cx="280"
            cy="280"
            r="224"
            fill="none"
            stroke="rgba(200, 162, 83, 0.18)"
            strokeWidth="1"
          />

          {/* Slowly rotating brass alchemy rune ring */}
          <g className="alchemy-rune-spin">
            <circle
              cx="280"
              cy="280"
              r="206"
              fill="none"
              stroke="rgba(200, 162, 83, 0.34)"
              strokeWidth="1.4"
              strokeDasharray="10 6 2 6"
            />
            {Array.from({ length: 12 }, (_, idx) => {
              const a = (idx * Math.PI) / 6;
              const x1 = 280 + Math.cos(a) * 198;
              const y1 = 280 + Math.sin(a) * 198;
              const x2 = 280 + Math.cos(a) * 213;
              const y2 = 280 + Math.sin(a) * 213;
              return (
                <line
                  key={idx}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="rgba(200, 162, 83, 0.48)"
                  strokeWidth={idx % 3 === 0 ? 2 : 1}
                />
              );
            })}
          </g>

          {/* Inner Ouija geometry: hexagram/compass arcs & YES / NO / VERITAS */}
          <circle
            cx="280"
            cy="280"
            r="142"
            fill="none"
            stroke="rgba(200, 162, 83, 0.24)"
            strokeWidth="1.2"
          />
          <circle
            cx="280"
            cy="280"
            r="92"
            fill="none"
            stroke="rgba(200, 162, 83, 0.2)"
            strokeWidth="1"
            strokeDasharray="3 4"
          />
          <line
            x1="138"
            y1="280"
            x2="422"
            y2="280"
            stroke="rgba(200, 162, 83, 0.12)"
            strokeWidth="1"
          />
          <line
            x1="280"
            y1="138"
            x2="280"
            y2="422"
            stroke="rgba(200, 162, 83, 0.12)"
            strokeWidth="1"
          />

          <text
            x="212"
            y="178"
            textAnchor="middle"
            fill="rgba(200, 162, 83, 0.46)"
            fontSize="11"
            fontFamily="Cinzel, serif"
            letterSpacing="3"
          >
            OUI
          </text>
          <text
            x="348"
            y="178"
            textAnchor="middle"
            fill="rgba(200, 162, 83, 0.46)"
            fontSize="11"
            fontFamily="Cinzel, serif"
            letterSpacing="3"
          >
            NON
          </text>
          <text
            x="280"
            y="398"
            textAnchor="middle"
            fill="rgba(200, 162, 83, 0.36)"
            fontSize="9.5"
            fontFamily="Cinzel, serif"
            letterSpacing="4"
          >
            VERITAS · ARCANA
          </text>

          {/* Verdict Finale Expanding Radial Shockwave */}
          {isFinished && (
            <>
              <circle
                cx="280"
                cy="280"
                r="175"
                fill="none"
                stroke={shockwaveStroke}
                strokeWidth="2.5"
                className="verdict-shockwave"
              />
              <circle
                cx="280"
                cy="280"
                r="135"
                fill="none"
                stroke={shockwaveStroke}
                strokeWidth="1.5"
                opacity="0.45"
              />
            </>
          )}

          {/* Luminous Animated Crimson Accusation Beam (Planchette Oculus → Target Seat) */}
          {beamStart && beamEnd && !isFinished && (
            <g data-testid="accusation-beam">
              <line
                x1={beamStart.x}
                y1={beamStart.y}
                x2={beamEnd.x}
                y2={beamEnd.y}
                stroke="#e11d48"
                strokeWidth="9"
                strokeLinecap="round"
                opacity="0.24"
              />
              <line
                x1={beamStart.x}
                y1={beamStart.y}
                x2={beamEnd.x}
                y2={beamEnd.y}
                stroke="#fda4af"
                strokeWidth="2.6"
                strokeLinecap="round"
                className="accusation-beam-flow"
              />
              <circle
                cx={beamEnd.x}
                cy={beamEnd.y}
                r="22"
                fill="none"
                stroke="#e11d48"
                strokeWidth="1.8"
                opacity="0.7"
              />
            </g>
          )}
        </svg>

        {/* Spring-Animated Brass-and-Glass Ouija Planchette */}
        {!isFinished && (
          <div
            aria-hidden="true"
            data-aiming={activeAimId ?? ''}
            className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center"
            style={{
              transform: `translate(${planchetteDxPct}%, ${planchetteDyPct}%)`,
              transition: 'transform 460ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            <div
              style={{
                transform: `rotate(${planchetteRotDeg}deg)`,
                transition: 'transform 460ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            >
              <svg
                width="68"
                height="82"
                viewBox="0 0 68 82"
                className="drop-shadow-[0_10px_18px_rgba(0,0,0,0.85)]"
              >
                {/* Carved heart/teardrop brass planchette body */}
                <path
                  d="M34 4 C46 24, 62 42, 58 60 C55 72, 45 77, 34 74 C23 77, 13 72, 10 60 C6 42, 22 24, 34 4 Z"
                  fill="#1c161d"
                  stroke={activeAimId ? '#e11d48' : '#c8a253'}
                  strokeWidth="2.2"
                />
                <path
                  d="M34 11 C43 27, 55 42, 52 58 C50 67, 42 70, 34 68 C26 70, 18 67, 16 58 C13 42, 25 27, 34 11 Z"
                  fill="none"
                  stroke="rgba(223, 192, 121, 0.45)"
                  strokeWidth="1"
                />
                {/* Pointer needle */}
                <line
                  x1="34"
                  y1="8"
                  x2="34"
                  y2="29"
                  stroke={activeAimId ? '#fda4af' : '#dfc079'}
                  strokeWidth="1.6"
                />
                {/* Magnifying glass oculus */}
                <circle
                  cx="34"
                  cy="46"
                  r="13"
                  fill={activeAimId ? 'rgba(225, 29, 72, 0.28)' : 'rgba(200, 162, 83, 0.14)'}
                  stroke={activeAimId ? '#fda4af' : '#dfc079'}
                  strokeWidth="2"
                />
                <circle
                  cx="34"
                  cy="46"
                  r="4"
                  fill={activeAimId ? '#fda4af' : '#c8a253'}
                />
              </svg>
            </div>
          </div>
        )}

        {/* Radial Player Medallions around the Brass Perimeter */}
        {players.map((p, idx) => {
          const theta = angleForIndex(idx);
          const leftPct = 50 + Math.cos(theta) * SEAT_RADIUS_PCT;
          const topPct = 50 + Math.sin(theta) * SEAT_RADIUS_PCT;

          const CrestIcon = getPlayerCrestIcon(
            p.id,
            p.isBot,
            p.botPersona as BotPersona | null,
          );
          const isMe = p.id === myPlayerId;
          const isPlayerHost = p.id === hostPlayerId;
          const isAccused = accusedTargetId === p.id;
          const isHovered = hoveredTargetId === p.id;
          const isSelfBlocked = isMe && voteTargetIds.size > 1;
          const isInteractiveTarget =
            isVote &&
            canVote &&
            accusedTargetId === null &&
            voteTargetIds.has(p.id) &&
            !isSelfBlocked;

          const medallionRing = p.isCursed
            ? 'border-[#e11d48] bg-[#250d15]/90 text-[#fda4af]'
            : isAccused || isHovered
              ? 'border-[#e11d48] bg-[#e11d48]/25 text-[#fda4af] shadow-[0_0_18px_rgba(225,29,72,0.55)]'
              : 'border-[#34d399]/80 bg-[#0e201b]/90 text-[#34d399]';

          const plaqueStyle = isAccused
            ? 'border-[#e11d48] bg-[#250d15]/95 shadow-[0_0_20px_rgba(225,29,72,0.45)]'
            : isHovered
              ? 'border-[#e11d48]/85 bg-[#250d15]/90'
              : p.isCursed
                ? 'border-[#e11d48]/45 bg-[#190d13]/90 opacity-85'
                : isMe
                  ? 'border-[#c8a253]/70 bg-[#181520]/95'
                  : 'border-[rgba(200,162,83,0.34)] bg-[#141219]/95';

          const content = (
            <>
              {/* Circular Crest Medallion */}
              <div className="relative mb-1">
                <div
                  className={`w-8 h-8 sm:w-10 sm:h-10 rounded-full border-2 flex items-center justify-center transition-colors ${medallionRing}`}
                >
                  <CrestIcon size={16} />
                </div>
                {isPlayerHost && (
                  <span
                    className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#141219] border border-[#c8a253] flex items-center justify-center text-[#c8a253]"
                    title="Room Host"
                  >
                    <Crown size={9} />
                  </span>
                )}
              </div>

              {/* Full Untruncated Handle + Status/Role Plaque */}
              <div
                className={`rounded-md border px-2 py-1 text-center min-w-[92px] sm:min-w-[112px] max-w-[148px] transition-colors ${plaqueStyle}`}
              >
                <div className="flex flex-wrap items-center justify-center gap-1 leading-tight">
                  <span className="font-mono text-[10px] sm:text-[11px] font-semibold text-[#f3ead8] break-words">
                    {p.name}
                  </span>
                  {isMe && (
                    <span className="px-1 py-0.2 rounded bg-[#c8a253]/20 border border-[#c8a253]/45 font-mono text-[9px] text-[#dfc079]">
                      (you)
                    </span>
                  )}
                </div>

                <div className="mt-0.5 flex items-center justify-center gap-1 font-mono text-[9px] sm:text-[10px] leading-tight">
                  {isFinished && p.secretRole ? (
                    <span
                      className="reveal-stagger-in font-display font-bold text-[#dfc079]"
                      style={{ animationDelay: `${idx * 95}ms` }}
                    >
                      {p.secretRole}
                    </span>
                  ) : isAccused ? (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-[#e11d48] text-[#f3ead8] font-bold uppercase">
                      <ShieldAlert size={9} />
                      ACCUSED
                    </span>
                  ) : p.isCursed ? (
                    <span className="inline-flex items-center gap-0.5 text-[#fda4af]">
                      <Skull size={9} />
                      Cursed
                    </span>
                  ) : isInteractiveTarget ? (
                    <span className="text-[#fda4af] group-hover:underline">
                      {isHovered ? 'Release Hex' : 'Alive · Accuse'}
                    </span>
                  ) : (
                    <span className="text-[#34d399]">Alive</span>
                  )}
                </div>
              </div>
            </>
          );

          if (isInteractiveTarget) {
            return (
              <button
                key={p.id}
                type="button"
                data-seat-player={p.name}
                onMouseEnter={() => onHoverTarget(p.id)}
                onMouseLeave={() => onHoverTarget(null)}
                onFocus={() => onHoverTarget(p.id)}
                onBlur={() => onHoverTarget(null)}
                onClick={() => onSelectAccuse(p.id)}
                style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                className="group absolute -translate-x-1/2 -translate-y-1/2 z-20 flex flex-col items-center cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#e11d48] rounded-lg"
                aria-label={`Accuse ${p.name} at the séance table`}
              >
                {content}
              </button>
            );
          }

          return (
            <div
              key={p.id}
              data-seat-player={p.name}
              style={{ left: `${leftPct}%`, top: `${topPct}%` }}
              className="absolute -translate-x-1/2 -translate-y-1/2 z-20 flex flex-col items-center"
            >
              {content}
            </div>
          );
        })}

        {/* Verdict Finale Compact Hub Seal (fits strictly inside r=92 inner ring, zero seat overlap) */}
        {isFinished && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
            <div
              className={`w-24 h-24 sm:w-28 sm:h-28 rounded-full border-2 flex flex-col items-center justify-center text-center px-2 shadow-[0_0_28px_rgba(0,0,0,0.9)] ${
                verdictMeta.tone === 'crimson'
                  ? 'bg-[#250d15]/95 border-[#e11d48] text-[#fda4af]'
                  : verdictMeta.tone === 'emerald'
                    ? 'bg-[#0e221c]/95 border-[#34d399] text-[#34d399]'
                    : 'bg-[#221b11]/95 border-[#c8a253] text-[#dfc079]'
              }`}
            >
              <Crown size={16} className="mb-1 shrink-0" />
              <span className="font-display font-bold text-[9px] sm:text-[10px] tracking-[0.16em] uppercase leading-tight">
                {verdictMeta.tone === 'emerald'
                  ? 'Circle Cleansed'
                  : verdictMeta.tone === 'crimson'
                    ? 'Hex Prevails'
                    : 'Veil Stalemate'}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Verdict Finale Action Banner (below table ring so all radial seats stay 100% unobstructed) */}
      {isFinished && (
        <div
          className={`relative z-20 mt-3 rounded-lg border px-4 py-3.5 text-center shadow-[0_12px_32px_rgba(0,0,0,0.75)] space-y-2 ${
            verdictMeta.tone === 'crimson'
              ? 'bg-[#250d15]/92 border-[#e11d48]/65'
              : verdictMeta.tone === 'emerald'
                ? 'bg-[#0e221c]/92 border-[#34d399]/60'
                : 'bg-[#221b11]/92 border-[#c8a253]/65'
          }`}
        >
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#0b0a0e]/85 border border-[rgba(200,162,83,0.45)] font-display font-bold text-[10px] tracking-[0.2em] uppercase text-[#c8a253]">
            <Crown size={11} className="text-[#c8a253]" />
            <span>THE RITUAL CONCLUDES</span>
          </div>

          <h2 className="font-display font-bold text-base sm:text-xl tracking-wide text-[#f3ead8] leading-snug">
            {verdictMeta.title}
          </h2>
          <p className="text-[11px] sm:text-xs font-mono text-[#a8a093] leading-snug">
            {verdictMeta.subtitle}
          </p>

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {onPlayAgain && (
              <button
                type="button"
                onClick={onPlayAgain}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#c8a253] hover:bg-[#dfc079] text-[#0b0a0e] text-xs font-bold border border-[#dfc079] transition-colors shadow-[0_4px_18px_rgba(200,162,83,0.28)]"
              >
                <Flame size={13} />
                <span>Play Again</span>
              </button>
            )}
            <button
              type="button"
              onClick={onReturnToLab}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#141219] hover:bg-[#1b1822] text-[#f3ead8] text-xs font-medium border border-[rgba(200,162,83,0.4)] hover:border-[#c8a253] transition-colors"
            >
              <RefreshCw size={12} className="text-[#c8a253]" />
              <span>Return to Forge</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
