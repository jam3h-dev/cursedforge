/**
 * src/client/App.tsx
 * Top-level shell: navigation bar + mode toggle between Laboratory and Party Room.
 *
 * Fix 2: h-screen overflow-hidden so ReactFlow always gets explicit pixel height.
 */

import { useState, useCallback } from 'react';
import { FlaskConical, Volume2, VolumeX, DoorOpen } from 'lucide-react';
import { LaboratoryEditor } from './components/LaboratoryEditor.js';
import { PartyRoomUI } from './components/PartyRoomUI.js';
import { toggleMuted } from './audio/sfx.js';
import type { RuleGraph } from '../shared/index.js';

type View =
  | { mode: 'lab' }
  | { mode: 'room'; roomCode: string; graph?: RuleGraph; autoStart: boolean };

export function App() {
  const [view, setView] = useState<View>({ mode: 'lab' });
  const [muted, setMuted] = useState(false);
  const [joinInput, setJoinInput] = useState('');

  const handleSoloPlay = useCallback((graph: RuleGraph, roomCode: string) => {
    setView({ mode: 'room', roomCode, graph, autoStart: true });
  }, []);

  const handleHostMultiplayer = useCallback(async (graph: RuleGraph) => {
    try {
      const res = await fetch('/api/rooms', { method: 'POST' });
      const { roomCode } = await res.json() as { roomCode: string };
      setView({ mode: 'room', roomCode, graph, autoStart: false });
    } catch {
      alert('Could not create room — is the server running?');
    }
  }, []);

  const handleJoinRoom = useCallback((code: string) => {
    setView({ mode: 'room', roomCode: code.toUpperCase(), autoStart: false });
  }, []);

  const handleToggleMute = () => {
    const m = toggleMuted();
    setMuted(m);
  };

  return (
    // Fix 2: h-screen + overflow-hidden gives ReactFlow a concrete pixel height
    <div className="h-screen overflow-hidden bg-zinc-950 text-zinc-100 flex flex-col">
      {/* Navigation bar */}
      <nav className="shrink-0 flex items-center gap-3 px-4 py-2.5 bg-zinc-900/90 border-b border-zinc-800 backdrop-blur z-50">
        <button
          onClick={() => setView({ mode: 'lab' })}
          className="flex items-center gap-2 group"
        >
          <FlaskConical size={18} className="text-violet-400 group-hover:text-violet-300 transition-colors" />
          <span className="font-bold text-sm text-zinc-100 group-hover:text-white transition-colors">
            CursedForge
          </span>
        </button>
        <span className="text-zinc-700 text-xs">·</span>
        <a
          href="https://jam3h.dev"
          target="_blank"
          rel="noreferrer"
          className="text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
        >
          by JAM3H · jam3h.dev
        </a>

        <div className="flex-1" />

        {/* Quick join input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (joinInput.length === 4) { handleJoinRoom(joinInput); setJoinInput(''); }
          }}
          className="flex items-center gap-1"
        >
          <input
            value={joinInput}
            onChange={(e) => setJoinInput(e.target.value.toUpperCase().slice(0, 4))}
            placeholder="JOIN"
            className="w-16 px-2 py-1 rounded bg-zinc-800 border border-zinc-700 text-xs font-mono text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-violet-500 uppercase"
          />
          <button
            type="submit"
            disabled={joinInput.length !== 4}
            className="p-1 rounded bg-zinc-700 hover:bg-zinc-600 disabled:opacity-30 transition-colors"
            title="Join room"
          >
            <DoorOpen size={13} className="text-zinc-300" />
          </button>
        </form>

        {view.mode === 'room' && (
          <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-emerald-900/40 border border-emerald-800/40">
            <span className="text-xs font-mono text-emerald-300">{view.roomCode}</span>
            <span className="text-xs text-emerald-500">live</span>
          </div>
        )}

        <button
          onClick={handleToggleMute}
          className="p-1.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 transition-colors"
          title={muted ? 'Unmute SFX' : 'Mute SFX'}
        >
          {muted ? <VolumeX size={14} className="text-zinc-500" /> : <Volume2 size={14} className="text-zinc-300" />}
        </button>
      </nav>

      {/* Fix 2: min-h-0 ensures the flex child doesn't overflow */}
      <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {view.mode === 'lab' ? (
          <LaboratoryEditor
            onStartSoloPlay={handleSoloPlay}
            onHostMultiplayer={handleHostMultiplayer}
            onJoinRoom={handleJoinRoom}
          />
        ) : (
          <PartyRoomUI
            roomCode={view.roomCode}
            initialGraph={view.graph}
            autoStart={view.autoStart}
            onReturnToLab={() => setView({ mode: 'lab' })}
          />
        )}
      </main>
    </div>
  );
}
