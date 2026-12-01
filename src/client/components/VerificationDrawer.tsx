/**
 * src/client/components/VerificationDrawer.tsx  (Task 21)
 * Displays the VerificationReport returned by the verifier Web Worker.
 *
 * Fix 3:
 *  - Replace broken useState(() => ...) auto-play with useEffect.
 *  - PropertyCard initialises expanded=true when result is already failed,
 *    and syncs via useEffect when result.passed flips to false.
 */

import { useState, useCallback, useEffect } from 'react';
import { CheckCircle, XCircle, AlertCircle, ChevronLeft, ChevronRight, Play, Pause } from 'lucide-react';
import type { SerializableVerificationReport } from '../workers/verifier.worker.js';
import type { TraceStep, ShrunkCounterexample } from '../../engine/verifier.js';

interface VerificationDrawerProps {
  report: SerializableVerificationReport | null;
  loading: boolean;
  onHighlightNode?: (nodeId: string | null) => void;
  onClose: () => void;
}

// ---------------------------------------------------------------------------
// CounterexamplePanel
// ---------------------------------------------------------------------------

function CounterexamplePanel({
  ce,
  onHighlightNode,
}: {
  ce: ShrunkCounterexample;
  onHighlightNode?: (nodeId: string | null) => void;
}) {
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);

  const trace: TraceStep[] = ce.trace ?? [];
  const maxStep = Math.max(0, trace.length - 1);
  const current = trace[step];

  const goTo = useCallback(
    (s: number) => {
      const clamped = Math.max(0, Math.min(s, maxStep));
      setStep(clamped);
      onHighlightNode?.(trace[clamped]?.nodeId ?? null);
    },
    [maxStep, trace, onHighlightNode],
  );

  // Fix 3: proper useEffect for auto-play (not useState)
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      setStep((prev) => {
        const next = prev + 1;
        if (next > maxStep) {
          setPlaying(false);
          return prev;
        }
        onHighlightNode?.(trace[next]?.nodeId ?? null);
        return next;
      });
    }, 600);
    return () => clearInterval(id);
  }, [playing, maxStep, trace, onHighlightNode]);

  return (
    <div className="mt-3 rounded-lg border border-red-800/40 bg-red-950/20 p-3">
      <p className="text-xs text-red-400 font-mono mb-2 leading-relaxed">{ce.summary}</p>

      <div className="flex flex-wrap gap-1 mb-3">
        <span className="text-xs text-zinc-400">Players: <span className="text-zinc-200">{ce.playerCount}</span></span>
        <span className="text-xs text-zinc-400 ml-3">Seed: <span className="text-zinc-200 font-mono">{ce.seed}</span></span>
      </div>

      {ce.offendingNodeIds?.length > 0 && (
        <div className="flex flex-wrap gap-1 mb-3">
          {ce.offendingNodeIds.map((id) => (
            <button
              key={id}
              onClick={() => onHighlightNode?.(id)}
              className="px-2 py-0.5 rounded text-xs font-mono bg-red-900/50 text-red-300 border border-red-700/40 hover:bg-red-800/50 transition-colors"
            >
              {id}
            </button>
          ))}
        </div>
      )}

      {trace.length > 0 && (
        <>
          <div className="bg-zinc-900/60 rounded p-2 mb-2 min-h-[48px]">
            <div className="text-xs text-zinc-500 mb-0.5">Step {step + 1} / {trace.length}</div>
            {current && (
              <div className="text-xs font-mono">
                <span className="text-violet-400">[{current.eventType}]</span>{' '}
                <span className="text-zinc-200">{current.nodeLabel}</span>{' '}
                <span className="text-zinc-500">round={current.round}</span>
              </div>
            )}
          </div>

          <input
            type="range" min={0} max={maxStep} value={step}
            onChange={(e) => goTo(Number(e.target.value))}
            className="w-full accent-red-500 mb-2"
          />

          <div className="flex items-center gap-2">
            <button onClick={() => goTo(step - 1)} disabled={step === 0}
              className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 transition-colors">
              <ChevronLeft size={14} />
            </button>
            <button onClick={() => setPlaying((p) => !p)}
              className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 transition-colors">
              {playing ? <Pause size={14} /> : <Play size={14} />}
            </button>
            <button onClick={() => goTo(step + 1)} disabled={step === maxStep}
              className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 transition-colors">
              <ChevronRight size={14} />
            </button>
            <span className="text-xs text-zinc-500 ml-auto">{maxStep + 1} steps</span>
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// PropertyCard
// ---------------------------------------------------------------------------

function PropertyCard({
  result,
  onHighlightNode,
}: {
  result: SerializableVerificationReport['properties'][number];
  onHighlightNode?: (nodeId: string | null) => void;
}) {
  const hasCe =
    !result.passed &&
    typeof result.counterexample === 'object' &&
    result.counterexample !== null &&
    'summary' in result.counterexample;
  const ce = hasCe ? (result.counterexample as ShrunkCounterexample) : null;
  const isSkipped = !result.passed && !hasCe && result.runs === 0;

  // Fix 3: auto-expand when failing — initialise from current result, sync on change
  const [expanded, setExpanded] = useState(() => hasCe);
  useEffect(() => {
    setExpanded(hasCe);
  }, [hasCe]);

  return (
    <div className={`rounded-lg border p-3 transition-colors ${
      result.passed
        ? 'border-emerald-800/40 bg-emerald-950/20'
        : 'border-red-800/40 bg-red-950/20'
    }`}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {result.passed
            ? <CheckCircle size={14} className="text-emerald-400 shrink-0" />
            : <XCircle size={14} className="text-red-400 shrink-0" />}
          <span className="text-xs font-medium text-zinc-200 leading-tight">{result.name}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs text-zinc-500">{isSkipped ? 'skipped' : `${result.runs} runs`}</span>
          {hasCe && (
            <button onClick={() => setExpanded((e) => !e)}
              className="text-xs text-red-400 hover:text-red-300 underline transition-colors">
              {expanded ? 'hide' : 'trace'}
            </button>
          )}
        </div>
      </div>

      {expanded && ce && (
        <CounterexamplePanel ce={ce} onHighlightNode={onHighlightNode} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// VerificationDrawer
// ---------------------------------------------------------------------------

export function VerificationDrawer({ report, loading, onHighlightNode, onClose }: VerificationDrawerProps) {
  const passed = report?.overallPassed ?? false;
  const passCount = report?.properties.filter((p) => p.passed).length ?? 0;
  const totalCount = report?.properties.length ?? 7;

  return (
    <div className="w-80 shrink-0 h-full bg-zinc-900 border-l border-zinc-800 flex flex-col shadow-2xl z-20 overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-zinc-800">
        <div className="flex items-center gap-2">
          <AlertCircle size={16} className="text-violet-400" />
          <span className="font-semibold text-sm text-zinc-100">Verification</span>
        </div>
        <button onClick={onClose} className="text-zinc-500 hover:text-zinc-300 transition-colors text-lg leading-none">×</button>
      </div>

      {/* Status badge */}
      <div className="px-4 py-3 border-b border-zinc-800">
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-zinc-400">
            <span className="animate-spin">⚡</span> Running {totalCount} properties…
          </div>
        ) : report ? (
          <div className={`flex items-center gap-2 text-sm font-medium ${passed ? 'text-emerald-400' : 'text-red-400'}`}>
            {passed
              ? `✅ ${passCount}/${totalCount} Properties Verified`
              : `❌ ${passCount}/${totalCount} Passed · ${totalCount - passCount} Failed`}
            {report.durationMs > 0 && (
              <span className="text-xs text-zinc-500 font-normal ml-auto">{report.durationMs}ms</span>
            )}
          </div>
        ) : (
          <div className="text-sm text-zinc-500">Click "⚡ Verify Stitch" to run checks</div>
        )}
      </div>

      {/* Compile result */}
      {report && (
        <div className="px-4 py-2 border-b border-zinc-800">
          {report.compileResult.ok ? (
            <div className="text-xs text-emerald-400">
              ✓ Compiled · {report.compileResult.reachableCount} reachable nodes
            </div>
          ) : (
            <div className="text-xs text-red-400">
              ✗ {report.compileResult.message}
              {!report.compileResult.ok && (report.compileResult as { nodeId?: string }).nodeId && (
                <button
                  onClick={() => onHighlightNode?.((report.compileResult as { nodeId?: string }).nodeId ?? null)}
                  className="ml-2 font-mono underline hover:text-red-300">
                  {(report.compileResult as { nodeId?: string }).nodeId}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Property cards */}
      <div className="flex-1 overflow-y-auto p-4 space-y-2">
        {report?.properties.map((p, i) => (
          <PropertyCard key={i} result={p} onHighlightNode={onHighlightNode} />
        ))}
        {!report && !loading && (
          <p className="text-xs text-zinc-600 text-center pt-8">
            No verification report yet.<br />Press ⚡ Verify Stitch above.
          </p>
        )}
      </div>
    </div>
  );
}
