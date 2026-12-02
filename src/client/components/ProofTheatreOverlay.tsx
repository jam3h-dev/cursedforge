/**
 * src/client/components/ProofTheatreOverlay.tsx
 * Living Proof Theatre — Bottom-center docked Brass Replay Trace Scrubber Bar.
 *
 * Synced 1:1 with LaboratoryEditor + VerificationDrawer via controlled props
 * (`stepIndex`, `isPlaying`, `onStepChange`, `onTogglePlay`) — zero duplicate timers.
 */

import { ChevronLeft, ChevronRight, Play, Pause, Flame } from 'lucide-react';
import type { TraceStep } from '../../engine/verifier.js';
import { cleanRitualLabel } from '../utils/ritualUI.js';

interface ProofTheatreOverlayProps {
  trace: TraceStep[];
  stepIndex: number;
  isPlaying: boolean;
  onStepChange: (nextStep: number) => void;
  onTogglePlay: () => void;
}

export function ProofTheatreOverlay({
  trace,
  stepIndex,
  isPlaying,
  onStepChange,
  onTogglePlay,
}: ProofTheatreOverlayProps) {
  if (trace.length === 0) return null;

  const total = trace.length;
  const clampedIndex = Math.max(0, Math.min(stepIndex, total - 1));
  const current = trace[clampedIndex];

  return (
    <div
      role="region"
      aria-label="Replay Trace Scrubber"
      className="brass-corners absolute bottom-3 left-14 right-3 md:left-1/2 md:right-auto md:-translate-x-1/2 md:w-[min(40rem,calc(100%-9rem))] bg-[#141219]/95 border border-[#e11d48]/55 rounded-lg px-3.5 py-2.5 shadow-[0_14px_38px_rgba(0,0,0,0.82),0_0_24px_rgba(225,29,72,0.22)] z-20 backdrop-blur"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            <span className="spectral-orb-ping absolute inline-flex h-full w-full rounded-full bg-[#e11d48]" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#fda4af] border border-[#e11d48]" />
          </span>
          <span className="font-mono font-semibold text-[11px] tracking-wider uppercase text-[#fda4af] shrink-0">
            REPLAY TRACE · STEP {clampedIndex + 1} / {total}
          </span>
        </div>

        {current && (
          <div className="flex items-center gap-1.5 text-[11px] font-mono truncate max-w-full">
            <Flame size={11} className="text-[#c8a253] shrink-0" />
            <span className="text-[#c8a253]">[{current.eventType}]</span>
            <span className="text-[#f3ead8] font-medium truncate">
              {cleanRitualLabel(current.nodeLabel)}
            </span>
            <span className="text-[#a8a093] shrink-0">· r{current.round}</span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2.5">
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onStepChange(clampedIndex > 0 ? clampedIndex - 1 : total - 1)}
            className="p-1.5 rounded bg-[#0b0a0e] hover:bg-[#1b1822] text-[#f3ead8] border border-[rgba(200,162,83,0.3)] hover:border-[#c8a253] transition-colors"
            aria-label="Step back in replay trace"
            title="Step Back"
          >
            <ChevronLeft size={13} />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#c8a253] hover:bg-[#dfc079] text-[#0b0a0e] font-mono font-bold text-[11px] border border-[#dfc079] transition-colors"
            aria-label={isPlaying ? 'Pause deadlock trace replay' : 'Play deadlock trace replay'}
            title={isPlaying ? 'Pause Replay' : 'Play Replay'}
          >
            {isPlaying ? <Pause size={12} /> : <Play size={12} />}
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <button
            type="button"
            onClick={() => onStepChange((clampedIndex + 1) % total)}
            className="p-1.5 rounded bg-[#0b0a0e] hover:bg-[#1b1822] text-[#f3ead8] border border-[rgba(200,162,83,0.3)] hover:border-[#c8a253] transition-colors"
            aria-label="Step forward in replay trace"
            title="Step Forward"
          >
            <ChevronRight size={13} />
          </button>
        </div>

        <input
          type="range"
          aria-label="Deadlock replay trace scrubber"
          min={0}
          max={Math.max(0, total - 1)}
          value={clampedIndex}
          onChange={(e) => onStepChange(Number(e.target.value))}
          className="flex-1 accent-[#c8a253] cursor-pointer h-1.5 bg-[#0b0a0e] rounded-lg"
        />
      </div>
    </div>
  );
}
