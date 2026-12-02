/**
 * src/client/components/VerificationDrawer.tsx
 * Brass Séance Ledger — Formal Verification Drawer.
 *
 * Synced 1:1 with LaboratoryEditor & ProofTheatreOverlay via controlled props
 * (`traceStepIndex`, `isReplayingTrace`, `onTraceStepChange`, `onToggleReplayTrace`)
 * so there is ONE single trace playback timer across the entire Laboratory.
 */

import { useState, useCallback, useEffect } from 'react';
import {
  CheckCircle2,
  XCircle,
  MinusCircle,
  ShieldCheck,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  Loader2,
  X,
} from 'lucide-react';
import type { SerializableVerificationReport } from '../workers/verifier.worker.js';
import type { TraceStep, ShrunkCounterexample } from '../../engine/verifier.js';
import { cleanRitualLabel } from '../utils/ritualUI.js';

interface VerificationDrawerProps {
  report: SerializableVerificationReport | null;
  loading: boolean;
  unreachableNodeIds?: string[];
  traceStepIndex: number;
  isReplayingTrace: boolean;
  onTraceStepChange: (stepIndex: number) => void;
  onToggleReplayTrace: () => void;
  onHighlightNode?: (nodeId: string | null) => void;
  onClose: () => void;
}

// ---------------------------------------------------------------------------
// CounterexamplePanel — Controlled Precision Crimson Trace Stepper
// ---------------------------------------------------------------------------

function CounterexamplePanel({
  ce,
  stepIndex,
  isPlaying,
  onStepChange,
  onTogglePlay,
  onHighlightNode,
}: {
  ce: ShrunkCounterexample;
  stepIndex: number;
  isPlaying: boolean;
  onStepChange: (stepIndex: number) => void;
  onTogglePlay: () => void;
  onHighlightNode?: (nodeId: string | null) => void;
}) {
  const trace: TraceStep[] = ce.trace ?? [];
  const maxStep = Math.max(0, trace.length - 1);
  const clampedStep = Math.max(0, Math.min(stepIndex, maxStep));
  const current = trace[clampedStep];

  const goTo = useCallback(
    (s: number) => {
      const clamped = Math.max(0, Math.min(s, maxStep));
      onStepChange(clamped);
    },
    [maxStep, onStepChange],
  );

  return (
    <div className="mt-3 rounded border border-[#e11d48]/45 bg-[#0b0a0e]/85 p-3">
      <p className="text-xs text-[#fda4af] font-mono mb-2.5 leading-relaxed">{ce.summary}</p>

      <div className="flex flex-wrap items-center gap-3 mb-2.5 text-[11px] font-mono text-[#a8a093]">
        <span>
          Players: <strong className="text-[#f3ead8]">{ce.playerCount}</strong>
        </span>
        <span>
          Seed: <strong className="text-[#f3ead8]">{ce.seed}</strong>
        </span>
      </div>

      {ce.offendingNodeIds?.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-3">
          {ce.offendingNodeIds.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                const matchIdx = trace.findIndex((t) => t.nodeId === id);
                if (matchIdx >= 0) onStepChange(matchIdx);
                onHighlightNode?.(id);
              }}
              className="px-2 py-0.5 rounded text-[11px] font-mono bg-[#e11d48]/20 text-[#fda4af] border border-[#e11d48]/50 hover:bg-[#e11d48]/35 transition-colors"
              title="Focus offending node on blueprint"
            >
              {id}
            </button>
          ))}
        </div>
      )}

      {trace.length > 0 && (
        <>
          <div className="bg-[#141219] border border-[rgba(200,162,83,0.2)] rounded p-2.5 mb-2 min-h-[54px]">
            <div className="flex items-center justify-between text-[10px] font-mono text-[#a8a093] mb-1">
              <span>
                Step {clampedStep + 1} / {trace.length}
              </span>
              {current && <span>round={current.round}</span>}
            </div>
            {current && (
              <div className="text-xs font-mono truncate">
                <span className="text-[#c8a253]">[{current.eventType}]</span>{' '}
                <span className="text-[#f3ead8]">{cleanRitualLabel(current.nodeLabel)}</span>
              </div>
            )}
          </div>

          <input
            type="range"
            aria-label="Counterexample trace step"
            min={0}
            max={maxStep}
            value={clampedStep}
            onChange={(e) => goTo(Number(e.target.value))}
            className="w-full accent-[#e11d48] mb-2 cursor-pointer"
          />

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => goTo(clampedStep > 0 ? clampedStep - 1 : maxStep)}
              className="p-1 rounded bg-[#141219] hover:bg-[#1b1822] text-[#f3ead8] border border-[rgba(200,162,83,0.25)] transition-colors"
              aria-label="Previous trace step"
            >
              <ChevronLeft size={13} />
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              className="p-1 rounded bg-[#141219] hover:bg-[#1b1822] text-[#c8a253] border border-[rgba(200,162,83,0.25)] transition-colors"
              aria-label={isPlaying ? 'Pause trace replay' : 'Play trace replay'}
            >
              {isPlaying ? <Pause size={13} /> : <Play size={13} />}
            </button>
            <button
              type="button"
              onClick={() => goTo((clampedStep + 1) % trace.length)}
              className="p-1 rounded bg-[#141219] hover:bg-[#1b1822] text-[#f3ead8] border border-[rgba(200,162,83,0.25)] transition-colors"
              aria-label="Next trace step"
            >
              <ChevronRight size={13} />
            </button>
            <span className="text-[11px] font-mono text-[#a8a093] ml-auto">
              {maxStep + 1} steps
            </span>
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// PropertyCard — Only auto-expands genuine ShrunkCounterexample objects
// ---------------------------------------------------------------------------

function PropertyCard({
  result,
  stepIndex,
  isPlaying,
  onStepChange,
  onTogglePlay,
  onHighlightNode,
}: {
  result: SerializableVerificationReport['properties'][number];
  stepIndex: number;
  isPlaying: boolean;
  onStepChange: (stepIndex: number) => void;
  onTogglePlay: () => void;
  onHighlightNode?: (nodeId: string | null) => void;
}) {
  const hasCe =
    !result.passed &&
    typeof result.counterexample === 'object' &&
    result.counterexample !== null &&
    'summary' in result.counterexample;
  const ce = hasCe ? (result.counterexample as ShrunkCounterexample) : null;
  const isSkipped = !result.passed && !hasCe && result.runs === 0;

  const [expanded, setExpanded] = useState(() => hasCe);
  useEffect(() => {
    setExpanded(hasCe);
  }, [hasCe]);

  const cardTone = result.passed
    ? 'border-[#34d399]/30 bg-[#34d399]/[0.05]'
    : isSkipped
      ? 'border-[rgba(200,162,83,0.16)] bg-[#0b0a0e]/45 opacity-80'
      : 'border-[#e11d48]/55 bg-[#e11d48]/[0.09]';

  return (
    <div className={`rounded-md border p-3 transition-colors ${cardTone}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {result.passed ? (
            <CheckCircle2 size={14} className="text-[#34d399] shrink-0" />
          ) : isSkipped ? (
            <MinusCircle size={14} className="text-[#a8a093] shrink-0" />
          ) : (
            <XCircle size={14} className="text-[#e11d48] shrink-0" />
          )}
          <span className="text-xs font-medium text-[#f3ead8] leading-snug">{result.name}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-mono text-[#a8a093]">
            {isSkipped ? 'skipped' : `${result.runs} runs`}
          </span>
          {hasCe && (
            <button
              type="button"
              onClick={() => setExpanded((e) => !e)}
              className="text-[11px] font-mono text-[#fda4af] hover:text-[#f3ead8] underline transition-colors"
            >
              {expanded ? 'hide' : 'trace'}
            </button>
          )}
        </div>
      </div>

      {expanded && ce && (
        <CounterexamplePanel
          ce={ce}
          stepIndex={stepIndex}
          isPlaying={isPlaying}
          onStepChange={onStepChange}
          onTogglePlay={onTogglePlay}
          onHighlightNode={onHighlightNode}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// VerificationDrawer — Docked w-80 Brass Proof Ledger
// ---------------------------------------------------------------------------

export function VerificationDrawer({
  report,
  loading,
  unreachableNodeIds = [],
  traceStepIndex,
  isReplayingTrace,
  onTraceStepChange,
  onToggleReplayTrace,
  onHighlightNode,
  onClose,
}: VerificationDrawerProps) {
  const passed = report?.overallPassed ?? false;
  const passCount = report?.properties.filter((p) => p.passed).length ?? 0;
  const totalCount = report?.properties.length ?? 7;
  const failCount = totalCount - passCount;
  const totalTimelines = report
    ? report.properties.reduce((sum, p) => sum + p.runs, 0)
    : 0;

  return (
    <aside className="max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:w-[min(21.5rem,92vw)] md:relative md:w-80 shrink-0 h-full bg-[#141219]/95 border-l border-[rgba(200,162,83,0.3)] flex flex-col shadow-[0_0_40px_rgba(0,0,0,0.75)] z-30 overflow-hidden backdrop-blur">
      {/* Ledger Header with Brass Accents */}
      <div className="brass-corners flex items-center justify-between px-4 py-3.5 border-b border-[rgba(200,162,83,0.25)] bg-[#0b0a0e]/60">
        <div className="flex items-center gap-2">
          <ShieldCheck size={16} className="text-[#c8a253]" />
          <span className="font-display font-bold text-xs tracking-widest uppercase text-[#f3ead8]">
            Proof Ledger
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded text-[#a8a093] hover:text-[#f3ead8] hover:bg-[#1b1822] transition-colors"
          aria-label="Close verification drawer"
        >
          <X size={15} />
        </button>
      </div>

      {/* Verdict & JetBrains Mono Telemetry Bar */}
      <div className="px-4 py-3 border-b border-[rgba(200,162,83,0.2)] bg-[#141219]/90">
        {loading ? (
          <div className="flex items-center gap-2 text-xs font-mono text-[#c8a253]">
            <Loader2 size={14} className="animate-spin shrink-0" />
            <span>Proving {totalCount} invariants across timelines…</span>
          </div>
        ) : report ? (
          <div className="space-y-1.5">
            <div
              className={`flex items-center gap-2 text-xs font-semibold ${
                passed ? 'text-[#34d399]' : 'text-[#fda4af]'
              }`}
            >
              {passed ? (
                <>
                  <CheckCircle2 size={14} className="text-[#34d399] shrink-0" />
                  <span>
                    {passCount}/{totalCount} Properties Verified
                  </span>
                </>
              ) : (
                <>
                  <AlertTriangle size={14} className="text-[#e11d48] shrink-0" />
                  <span>
                    {passCount}/{totalCount} Passed · {failCount} Failed
                  </span>
                </>
              )}
            </div>

            {/* Compact JetBrains Mono telemetry bar */}
            <div className="font-mono text-[11px] text-[#a8a093] tracking-tight">
              {totalTimelines.toLocaleString('en-US')} timelines · {report.durationMs}ms ·{' '}
              {report.compileResult.ok
                ? `${report.compileResult.reachableCount} nodes`
                : 'compile halted'}
            </div>
          </div>
        ) : (
          <div className="text-xs text-[#a8a093]">
            Select <strong className="text-[#f3ead8]">Verify Stitch</strong> to audit invariants.
          </div>
        )}
      </div>

      {/* Unreachable Orphan Node Warning (P1.1) */}
      {report && report.compileResult.ok && unreachableNodeIds.length > 0 && (
        <div
          role="status"
          className="px-4 py-2.5 border-b border-[#f59e0b]/40 bg-[#f59e0b]/10 text-xs text-[#fde68a] flex items-start gap-2"
        >
          <AlertTriangle size={14} className="text-[#f59e0b] shrink-0 mt-0.5" />
          <div className="leading-snug space-y-1.5 min-w-0">
            <div>
              <strong>{unreachableNodeIds.length}</strong> unreachable{' '}
              {unreachableNodeIds.length === 1 ? 'node' : 'nodes'} ignored — connect an incoming
              edge from the ritual flow:
            </div>
            <div className="flex flex-wrap gap-1">
              {unreachableNodeIds.map((nid) => (
                <button
                  key={nid}
                  type="button"
                  onClick={() => onHighlightNode?.(nid)}
                  className="px-1.5 py-0.5 rounded font-mono text-[10px] bg-[#0b0a0e]/80 border border-[#f59e0b]/50 text-[#fbbf24] hover:border-[#fde68a] transition-colors"
                >
                  {nid}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Structural Compiler Summary */}
      {report &&
        !report.compileResult.ok &&
        (() => {
          const errNodeId = report.compileResult.nodeId;
          return (
            <div className="px-4 py-2.5 border-b border-[#e11d48]/35 bg-[#e11d48]/10 text-xs text-[#fda4af] flex items-start gap-2">
              <XCircle size={14} className="text-[#e11d48] shrink-0 mt-0.5" />
              <div className="leading-snug">
                <span>{report.compileResult.message}</span>
                {errNodeId && (
                  <button
                    type="button"
                    onClick={() => onHighlightNode?.(errNodeId)}
                    className="ml-1.5 font-mono underline text-[#f3ead8] hover:text-[#c8a253]"
                  >
                    {errNodeId}
                  </button>
                )}
              </div>
            </div>
          );
        })()}

      {/* Property Invariant Cards */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-2">
        {report?.properties.map((p, i) => (
          <PropertyCard
            key={i}
            result={p}
            stepIndex={traceStepIndex}
            isPlaying={isReplayingTrace}
            onStepChange={onTraceStepChange}
            onTogglePlay={onToggleReplayTrace}
            onHighlightNode={onHighlightNode}
          />
        ))}
        {!report && !loading && (
          <p className="text-xs text-[#a8a093] text-center pt-8 font-mono">
            No proof ledger generated yet.
          </p>
        )}
      </div>
    </aside>
  );
}
