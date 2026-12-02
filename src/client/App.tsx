/**
 * src/client/App.tsx
 * Top-level shell: AmbientCandleCanvas living atmosphere + Victorian Alchemical
 * Blueprint navigation bar + mode switch between Laboratory and Séance Stage.
 *
 * Preserves h-screen overflow-hidden + flex-1 min-h-0 so ReactFlow always
 * receives explicit pixel dimensions.
 */

import { useState, useCallback } from 'react';
import { FlaskConical, Volume2, VolumeX, DoorOpen, Feather, Radio } from 'lucide-react';
import { LaboratoryEditor } from './components/LaboratoryEditor.js';
import { PartyRoomUI } from './components/PartyRoomUI.js';
import { AmbientCandleCanvas, type AmbientMood } from './components/AmbientCandleCanvas.js';
import { toggleMuted } from './audio/sfx.js';
import { getStoredPlayerName, setStoredPlayerName } from './utils/ritualUI.js';
import type { RuleGraph } from '../shared/index.js';

type View =
  | { mode: 'lab' }
  | { mode: 'room'; roomCode: string; graph?: RuleGraph; autoStart: boolean };

export function App() {
  const [view, setView] = useState<View>({ mode: 'lab' });
  const [muted, setMuted] = useState(false);
  const [joinInput, setJoinInput] = useState('');
  const [playerName, setPlayerName] = useState<string>(() => getStoredPlayerName());
  const [ambientMood, setAmbientMood] = useState<AmbientMood>('neutral');

  const handlePlayerNameChange = useCallback((nextName: string) => {
    setPlayerName(nextName);
    if (nextName.trim().length > 0) {
      setStoredPlayerName(nextName);
    }
  }, []);

  const handlePlayerNameBlur = useCallback(() => {
    const ensured = setStoredPlayerName(playerName);
    setPlayerName(ensured);
  }, [playerName]);

  const handleSoloPlay = useCallback(
    (graph: RuleGraph, roomCode: string) => {
      setStoredPlayerName(playerName);
      setAmbientMood('neutral');
      setView({ mode: 'room', roomCode, graph, autoStart: true });
    },
    [playerName],
  );

  const handleHostMultiplayer = useCallback(
    async (graph: RuleGraph) => {
      setStoredPlayerName(playerName);
      try {
        const res = await fetch('/api/rooms', { method: 'POST' });
        const { roomCode } = (await res.json()) as { roomCode: string };
        setAmbientMood('neutral');
        setView({ mode: 'room', roomCode, graph, autoStart: false });
      } catch {
        alert('Could not create room — is the server running?');
      }
    },
    [playerName],
  );

  const handleJoinRoom = useCallback(
    (code: string) => {
      setStoredPlayerName(playerName);
      setAmbientMood('neutral');
      setView({ mode: 'room', roomCode: code.toUpperCase(), autoStart: false });
    },
    [playerName],
  );

  const handlePlayAgain = useCallback(async () => {
    if (view.mode !== 'room') return;
    setStoredPlayerName(playerName);
    try {
      const res = await fetch('/api/rooms', { method: 'POST' });
      const { roomCode } = (await res.json()) as { roomCode: string };
      setAmbientMood('neutral');
      setView({
        mode: 'room',
        roomCode,
        graph: view.graph,
        autoStart: view.autoStart,
      });
    } catch {
      alert('Could not summon a fresh room.');
    }
  }, [view, playerName]);

  const handleReturnToLab = useCallback(() => {
    setAmbientMood('neutral');
    setView({ mode: 'lab' });
  }, []);

  const handleToggleMute = () => {
    const m = toggleMuted();
    setMuted(m);
  };

  return (
    <div className="h-screen overflow-hidden bg-[#0b0a0e] text-[#f3ead8] flex flex-col relative">
      {/* Living 60fps floating candle embers + mouse-following candlelight (pointer-events-none) */}
      <AmbientCandleCanvas mood={ambientMood} />

      {/* Subtle non-interactive vellum noise overlay */}
      <div className="alchemical-grain" aria-hidden="true" />

      {/* Soot-black navigation bar with tarnished-brass bottom hairline */}
      <nav className="shrink-0 flex flex-wrap items-center gap-1.5 sm:gap-3 px-2.5 sm:px-5 py-2.5 bg-[#0b0a0e]/92 border-b border-[rgba(200,162,83,0.25)] backdrop-blur z-50">
        <button
          type="button"
          onClick={handleReturnToLab}
          className="flex items-center gap-1.5 sm:gap-2 group focus:outline-none focus-visible:ring-1 focus-visible:ring-[#c8a253] rounded px-1 py-0.5"
        >
          <span className="w-6 h-6 sm:w-7 sm:h-7 rounded bg-[#141219] border border-[rgba(200,162,83,0.35)] flex items-center justify-center shadow-[inset_0_1px_0_rgba(243,234,216,0.08)] group-hover:border-[#c8a253] transition-colors">
            <FlaskConical size={14} className="text-[#c8a253]" />
          </span>
          <span className="font-display font-bold text-[13px] sm:text-base tracking-wider text-[#f3ead8] group-hover:text-[#dfc079] transition-colors">
            CursedForge
          </span>
        </button>

        <a
          href="https://jam3h.dev"
          target="_blank"
          rel="noreferrer"
          className="hidden md:inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono tracking-tight text-[#a8a093] bg-[#141219] border border-[rgba(200,162,83,0.2)] hover:text-[#f3ead8] hover:border-[rgba(200,162,83,0.45)] transition-colors"
        >
          by JAM3H · jam3h.dev
        </a>

        <div className="flex-1" />

        {/* Pre-join Handle input — persisted in sessionStorage ('cf_player_name') and sent on room join */}
        {view.mode === 'lab' && (
          <label
            className="flex items-center gap-1 sm:gap-1.5 px-2 py-1 rounded bg-[#141219] border border-[rgba(200,162,83,0.25)] focus-within:border-[#c8a253] transition-colors"
            title="Your séance handle (sent when joining or hosting a room)"
          >
            <Feather size={12} className="text-[#c8a253] shrink-0" />
            <span className="hidden lg:inline text-[11px] text-[#a8a093] select-none">Handle</span>
            <input
              aria-label="Player handle"
              value={playerName}
              onChange={(e) => handlePlayerNameChange(e.target.value.slice(0, 32))}
              onBlur={handlePlayerNameBlur}
              maxLength={32}
              placeholder="Mortal-101"
              className="w-[4.75rem] sm:w-28 bg-transparent text-xs font-mono text-[#f3ead8] placeholder-[#a8a093]/50 focus:outline-none"
            />
          </label>
        )}

        {/* Quick 4-letter Room Join */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (joinInput.length === 4) {
              handleJoinRoom(joinInput);
              setJoinInput('');
            }
          }}
          className="flex items-center gap-1"
        >
          <input
            aria-label="Join room code"
            value={joinInput}
            onChange={(e) =>
              setJoinInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4))
            }
            placeholder="JOIN"
            className="w-12 sm:w-16 px-1.5 sm:px-2 py-1 rounded bg-[#141219] border border-[rgba(200,162,83,0.25)] text-xs font-mono text-[#f3ead8] placeholder-[#a8a093]/60 focus:outline-none focus:border-[#c8a253] uppercase tracking-wider"
          />
          <button
            type="submit"
            disabled={joinInput.length !== 4}
            className="p-1.5 rounded bg-[#141219] hover:bg-[#1b1822] text-[#c8a253] border border-[rgba(200,162,83,0.25)] hover:border-[#c8a253] disabled:opacity-35 transition-colors"
            title="Join room by 4-letter code"
          >
            <DoorOpen size={13} />
          </button>
        </form>

        {view.mode === 'room' && (
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#34d399]/10 border border-[#34d399]/35">
            <Radio size={11} className="text-[#34d399]" />
            <span className="text-xs font-mono font-medium text-[#f3ead8] tracking-wider">
              {view.roomCode}
            </span>
            <span className="hidden sm:inline text-[10px] font-mono uppercase tracking-widest text-[#34d399]">
              live
            </span>
          </div>
        )}

        <button
          type="button"
          onClick={handleToggleMute}
          className="p-1.5 rounded bg-[#141219] hover:bg-[#1b1822] border border-[rgba(200,162,83,0.25)] hover:border-[#c8a253] transition-colors"
          title={muted ? 'Unmute procedural audio' : 'Mute procedural audio'}
          aria-label={muted ? 'Unmute SFX' : 'Mute SFX'}
        >
          {muted ? (
            <VolumeX size={14} className="text-[#a8a093]" />
          ) : (
            <Volume2 size={14} className="text-[#c8a253]" />
          )}
        </button>
      </nav>

      {/* Main viewport — relative z-10 sits above AmbientCandleCanvas (z-1) */}
      <main className="relative z-10 flex-1 min-h-0 flex flex-col overflow-hidden">
        {view.mode === 'lab' ? (
          <LaboratoryEditor
            onStartSoloPlay={handleSoloPlay}
            onHostMultiplayer={handleHostMultiplayer}
            onMoodChange={setAmbientMood}
          />
        ) : (
          <PartyRoomUI
            key={view.roomCode}
            roomCode={view.roomCode}
            initialGraph={view.graph}
            autoStart={view.autoStart}
            playerName={playerName}
            onPlayerNameChange={handlePlayerNameChange}
            onPlayAgain={handlePlayAgain}
            onReturnToLab={handleReturnToLab}
            onMoodChange={setAmbientMood}
          />
        )}
      </main>
    </div>
  );
}
