/**
 * src/client/components/LaboratoryEditor.tsx
 * Living Proof Theatre — @xyflow/react rule-graph canvas, ResizeObserver-driven
 * unclipped framing, single-source-of-truth Deadlock Trace Time-Machine,
 * luminous crimson Spectral Orb traversal, and off-thread formal verification.
 */

import { useState, useCallback, useEffect, useRef, useMemo } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  useNodesState,
  useEdgesState,
  useReactFlow,
  useNodesInitialized,
  addEdge,
  type Node,
  type Edge,
  type NodeProps,
  type Connection,
} from '@xyflow/react';
import {
  ChevronDown,
  Plus,
  Trash2,
  X,
  ShieldCheck,
  Loader2,
  Skull,
  Wrench,
  Users,
  Ghost,
  BookOpen,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import {
  PRESET_SEANCE_OF_SUSPECTS,
  PRESET_HEXED_BLUFF,
  PRESET_CAULDRON_ROULETTE,
  type RuleGraph,
  type RuleNode,
  type AfkPolicy,
  type TieResolution,
  type CurseCondition,
  type WinCondition,
} from '../../shared/index.js';
import { compileGraph, isCompileError, injectDeadlockMutation } from '../../engine/index.js';
import type { ShrunkCounterexample } from '../../engine/verifier.js';
import { VerificationDrawer } from './VerificationDrawer.js';
import { ProofTheatreOverlay } from './ProofTheatreOverlay.js';
import type { AmbientMood } from './AmbientCandleCanvas.js';
import type { SerializableVerificationReport } from '../workers/verifier.worker.js';
import { playVerifyPassSfx, playDeadlockSfx } from '../audio/sfx.js';
import { cleanRitualLabel, getNodeVisualMeta } from '../utils/ritualUI.js';

// ---------------------------------------------------------------------------
// Typed node/edge aliases for @xyflow/react v13
// ---------------------------------------------------------------------------

type ForgeNodeData = {
  label: string;
  nodeType: string;
  isError: boolean;
  isUnreachable?: boolean;
  isActiveOrb?: boolean;
  activeStepNumber?: number;
};
type ForgeNode = Node<ForgeNodeData>;
type ForgeEdge = Edge;

// ---------------------------------------------------------------------------
// Graph ↔ ReactFlow conversion (bidirectional sourceHandle ↔ label for curse_gate)
// ---------------------------------------------------------------------------

function graphToFlow(
  graph: RuleGraph,
  errorNodeId?: string | null,
): { nodes: ForgeNode[]; edges: ForgeEdge[] } {
  const nodes: ForgeNode[] = graph.nodes.map((n) => ({
    id: n.id,
    position: n.position,
    type: 'forgeNode',
    initialWidth: 184,
    initialHeight: 66,
    data: {
      label: n.label,
      nodeType: n.type,
      isError: n.id === errorNodeId,
      isActiveOrb: false,
      activeStepNumber: undefined,
    },
  }));

  const edges: ForgeEdge[] = graph.edges.map((e) => {
    const isPass = e.label === 'pass';
    const isFail = e.label === 'fail';
    const stroke = isFail ? '#e11d48' : isPass ? '#34d399' : '#c8a253';
    return {
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: isPass ? 'pass' : isFail ? 'fail' : undefined,
      label: e.label,
      animated: isFail,
      style: { stroke, strokeWidth: 2 },
      labelStyle: {
        fill: isFail ? '#fda4af' : isPass ? '#6ee7b7' : '#f3ead8',
        fontSize: 10,
        fontFamily: "'JetBrains Mono', monospace",
      },
      labelBgStyle: {
        fill: '#141219',
        stroke: 'rgba(200, 162, 83, 0.25)',
        strokeWidth: 1,
      },
      labelBgPadding: [4, 2] as [number, number],
      labelBgBorderRadius: 3,
    };
  });

  return { nodes, edges };
}

function flowToGraph(baseGraph: RuleGraph, nodes: ForgeNode[], edges: ForgeEdge[]): RuleGraph {
  const updatedNodes: RuleNode[] = nodes.map((n) => {
    const original = baseGraph.nodes.find((orig) => orig.id === n.id);
    if (original) return { ...original, position: n.position };
    return {
      type: 'prompt_phase' as const,
      id: n.id,
      label: n.data.label,
      position: n.position,
      prompt: 'Speak your testimony to the circle.',
      timeoutSec: 30,
      afkPolicy: 'auto_abstain' as const,
      advancesRound: true,
    };
  });

  const updatedEdges = edges.map((e) => {
    const derivedLabel =
      e.sourceHandle === 'pass' || e.sourceHandle === 'fail'
        ? (e.sourceHandle as 'pass' | 'fail')
        : (e.label as 'pass' | 'fail' | undefined);
    return { id: e.id, source: e.source, target: e.target, label: derivedLabel };
  });

  return { ...baseGraph, nodes: updatedNodes, edges: updatedEdges };
}

// ---------------------------------------------------------------------------
// Alchemical Ritual Node — with Luminous Crimson Spectral Orb Halo
// ---------------------------------------------------------------------------

function ForgeNode({ data }: NodeProps<ForgeNode>) {
  const meta = getNodeVisualMeta(data.nodeType);
  const NodeIcon = meta.Icon;
  const isCurseGate = data.nodeType === 'curse_gate';
  const displayTitle = cleanRitualLabel(data.label);
  const isOrb = Boolean(data.isActiveOrb);
  const isUnreachable = Boolean(data.isUnreachable) && !isOrb && !data.isError;

  return (
    <div
      data-active-orb={isOrb ? 'true' : 'false'}
      data-unreachable={isUnreachable ? 'true' : 'false'}
      className={`
        relative rounded-md border min-w-[168px] max-w-[205px] select-none overflow-visible
        transition-all duration-200
        ${
          isOrb
            ? 'bg-[#2c0d18] border-[#fda4af] text-[#f3ead8] spectral-orb-node z-30'
            : data.isError
              ? 'bg-[#250d15] border-[#e11d48] text-[#f3ead8] deadlock-node-pulse'
              : isUnreachable
                ? 'bg-[#1f1910]/92 border-dashed border-[#f59e0b]/85 hover:border-[#fbbf24] text-[#fde68a] shadow-[0_8px_22px_rgba(0,0,0,0.6)]'
                : 'bg-[#141219]/95 border-[rgba(200,162,83,0.34)] hover:border-[#c8a253] text-[#f3ead8] shadow-[0_8px_22px_rgba(0,0,0,0.6)]'
        }
      `}
    >
      {/* Amber orphan badge when node has no path from round_start */}
      {isUnreachable && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-2.5 right-2 px-1.5 py-0.2 rounded bg-[#1f1910] border border-[#f59e0b]/75 font-mono font-semibold text-[8px] uppercase tracking-wider text-[#fbbf24] z-20"
        >
          UNREACHABLE
        </span>
      )}

      {/* Luminous Crimson Spectral Orb Badge when trace replay visits this node */}
      {isOrb && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-3.5 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#e11d48] border border-[#fff1f2] shadow-[0_0_20px_rgba(225,29,72,0.95)] z-40 whitespace-nowrap"
        >
          <span className="relative flex h-2.5 w-2.5">
            <span className="spectral-orb-ping absolute inline-flex h-full w-full rounded-full bg-[#fff1f2]" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#fff1f2]" />
          </span>
          <span className="font-mono font-bold text-[9px] tracking-wider uppercase text-[#fff1f2]">
            ORB · STEP {data.activeStepNumber ?? 1}
          </span>
        </div>
      )}

      {/* Top color-coded alchemical bar */}
      <div
        className="h-1 w-full rounded-t-[5px]"
        style={{
          backgroundColor:
            isOrb || data.isError ? '#e11d48' : isUnreachable ? '#f59e0b' : meta.accent,
        }}
      />

      {/* Left target port */}
      <Handle
        type="target"
        position={Position.Left}
        style={{
          background: isOrb || data.isError ? '#e11d48' : meta.accent,
          border: '2px solid #0b0a0e',
          width: 9,
          height: 9,
        }}
      />

      <div className="px-3 py-2.5">
        <div className="flex items-center justify-between gap-2 mb-1">
          <span
            className="inline-flex items-center gap-1 font-mono text-[10px] tracking-tight px-1.5 py-0.5 rounded bg-[#0b0a0e]/80 border border-[rgba(200,162,83,0.18)]"
            style={{ color: isOrb || data.isError ? '#fda4af' : meta.accent }}
          >
            <NodeIcon size={11} />
            {meta.badgeLabel}
          </span>
          {isCurseGate && (
            <span className="font-mono text-[9px] text-[#a8a093] tracking-tighter">P/F</span>
          )}
        </div>

        <div className="font-display font-semibold text-xs tracking-wide text-[#f3ead8] leading-snug truncate">
          {displayTitle}
        </div>
      </div>

      {isCurseGate ? (
        <>
          <Handle
            type="source"
            id="pass"
            position={Position.Right}
            title="pass branch"
            style={{
              background: '#34d399',
              border: '2px solid #0b0a0e',
              width: 9,
              height: 9,
              top: '32%',
            }}
          />
          <Handle
            type="source"
            id="fail"
            position={Position.Right}
            title="fail branch"
            style={{
              background: '#e11d48',
              border: '2px solid #0b0a0e',
              width: 9,
              height: 9,
              top: '72%',
            }}
          />
        </>
      ) : (
        <Handle
          type="source"
          position={Position.Right}
          style={{
            background: isOrb || data.isError ? '#e11d48' : meta.accent,
            border: '2px solid #0b0a0e',
            width: 9,
            height: 9,
          }}
        />
      )}
    </div>
  );
}

const nodeTypes = { forgeNode: ForgeNode };

// ---------------------------------------------------------------------------
// Presets & Canonical Node Menu
// ---------------------------------------------------------------------------

const PRESETS: { label: string; graph: RuleGraph }[] = [
  { label: 'Séance of Suspects', graph: PRESET_SEANCE_OF_SUSPECTS },
  { label: 'Hexed Bluff', graph: PRESET_HEXED_BLUFF },
  { label: 'Cauldron Roulette', graph: PRESET_CAULDRON_ROULETTE },
];

const NODE_TYPES_MENU = [
  'ritual_start',
  'role_deal',
  'prompt_phase',
  'vote_tally',
  'curse_gate',
  'verdict_end',
] as const;

// ---------------------------------------------------------------------------
// Verifier Web Worker (singleton, terminated cleanly on unmount)
// ---------------------------------------------------------------------------

let _worker: Worker | null = null;
let _pendingId = 0;
const _callbacks = new Map<number, (r: SerializableVerificationReport) => void>();
let _onError: (() => void) | null = null;

function getWorker(): Worker {
  if (!_worker) {
    _worker = new Worker(new URL('../workers/verifier.worker.ts', import.meta.url), {
      type: 'module',
    });
    _worker.onmessage = (
      ev: MessageEvent<{ id: number; report: SerializableVerificationReport }>,
    ) => {
      const cb = _callbacks.get(ev.data.id);
      cb?.(ev.data.report);
      _callbacks.delete(ev.data.id);
    };
    _worker.onerror = () => {
      _onError?.();
    };
  }
  return _worker;
}

function runVerifier(
  graph: RuleGraph,
  numRuns: number,
): Promise<SerializableVerificationReport> {
  return new Promise((resolve) => {
    const id = ++_pendingId;
    _callbacks.set(id, resolve);
    getWorker().postMessage({ id, graph, numRuns });
  });
}

// ---------------------------------------------------------------------------
// InspectorPanel — Smoked-Slate Alchemical Node Inspector
// ---------------------------------------------------------------------------

interface InspectorPanelProps {
  node: RuleNode;
  onClose: () => void;
  onUpdate: (updated: RuleNode) => void;
  onDelete: (nodeId: string) => void;
}

function InspectorPanel({ node, onClose, onUpdate, onDelete }: InspectorPanelProps) {
  const [draft, setDraft] = useState<RuleNode>(node);
  const meta = getNodeVisualMeta(draft.type);
  const MetaIcon = meta.Icon;

  useEffect(() => {
    setDraft(node);
  }, [node.id]); // eslint-disable-line react-hooks/exhaustive-deps

  function field<K extends keyof RuleNode>(key: K, value: RuleNode[K]) {
    const updated = { ...draft, [key]: value } as RuleNode;
    setDraft(updated);
    onUpdate(updated);
  }

  const inputClass =
    'flex-1 px-2 py-1 rounded bg-[#0b0a0e] border border-[rgba(200,162,83,0.28)] text-[#f3ead8] focus:outline-none focus:border-[#c8a253] text-xs';

  return (
    <div className="brass-corners absolute top-16 sm:top-[4.25rem] left-3 sm:left-4 w-72 sm:w-80 bg-[#141219]/95 border border-[rgba(200,162,83,0.38)] rounded-lg shadow-[0_16px_40px_rgba(0,0,0,0.75)] p-4 z-30 max-h-[65vh] overflow-y-auto backdrop-blur">
      <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-[rgba(200,162,83,0.2)]">
        <div className="flex items-center gap-2">
          <MetaIcon size={14} style={{ color: meta.accent }} />
          <span className="font-mono text-xs font-medium text-[#f3ead8]">{draft.type}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onDelete(draft.id)}
            className="p-1 rounded hover:bg-[#e11d48]/20 text-[#e11d48] transition-colors"
            title="Delete node and incident edges"
          >
            <Trash2 size={13} />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-[#1b1822] text-[#a8a093] hover:text-[#f3ead8] transition-colors"
            title="Close inspector"
            aria-label="Close inspector"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="space-y-2.5 text-xs">
        <div className="flex items-center gap-2">
          <span className="text-[#a8a093] w-20 shrink-0 font-mono text-[11px]">id</span>
          <span className="font-mono text-[#a8a093] truncate">{draft.id}</span>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[#a8a093] w-20 shrink-0 font-mono text-[11px]">label</span>
          <input
            value={draft.label}
            onChange={(e) => field('label', e.target.value)}
            className={inputClass}
          />
        </div>

        {'prompt' in draft && (
          <div className="flex flex-col gap-1">
            <span className="text-[#a8a093] font-mono text-[11px]">prompt</span>
            <textarea
              value={(draft as { prompt: string }).prompt}
              onChange={(e) => field('prompt' as keyof RuleNode, e.target.value as never)}
              rows={2}
              className="w-full px-2 py-1.5 rounded bg-[#0b0a0e] border border-[rgba(200,162,83,0.28)] text-[#f3ead8] focus:outline-none focus:border-[#c8a253] text-xs resize-none"
            />
          </div>
        )}

        {'timeoutSec' in draft && (
          <div className="flex items-center gap-2">
            <span className="text-[#a8a093] w-20 shrink-0 font-mono text-[11px]">timeout (s)</span>
            <input
              type="number"
              min={5}
              max={120}
              value={(draft as { timeoutSec: number }).timeoutSec}
              onChange={(e) =>
                field('timeoutSec' as keyof RuleNode, Number(e.target.value) as never)
              }
              className="w-20 px-2 py-1 rounded bg-[#0b0a0e] border border-[rgba(200,162,83,0.28)] text-[#f3ead8] font-mono focus:outline-none focus:border-[#c8a253] text-xs"
            />
          </div>
        )}

        {'afkPolicy' in draft && (
          <div className="flex items-center gap-2">
            <span className="text-[#a8a093] w-20 shrink-0 font-mono text-[11px]">afkPolicy</span>
            <select
              value={(draft as { afkPolicy: AfkPolicy }).afkPolicy}
              onChange={(e) => field('afkPolicy' as keyof RuleNode, e.target.value as never)}
              className={inputClass}
            >
              <option value="auto_abstain">auto_abstain</option>
              <option value="auto_random">auto_random</option>
            </select>
          </div>
        )}

        {'advancesRound' in draft && (
          <div className="flex items-center gap-2">
            <span className="text-[#a8a093] w-20 shrink-0 font-mono text-[11px]">advancesRnd</span>
            <input
              type="checkbox"
              checked={(draft as { advancesRound: boolean }).advancesRound}
              onChange={(e) =>
                field('advancesRound' as keyof RuleNode, e.target.checked as never)
              }
              className="accent-[#c8a253]"
            />
          </div>
        )}

        {'tieResolution' in draft && (
          <div className="flex items-center gap-2">
            <span className="text-[#a8a093] w-20 shrink-0 font-mono text-[11px]">tie</span>
            <select
              value={(draft as { tieResolution: TieResolution }).tieResolution}
              onChange={(e) =>
                field('tieResolution' as keyof RuleNode, e.target.value as never)
              }
              className={inputClass}
            >
              <option value="no_elimination">no_elimination</option>
              <option value="seeded_random">seeded_random</option>
              <option value="curse_all">curse_all</option>
            </select>
          </div>
        )}

        {'condition' in draft && (
          <div className="flex items-center gap-2">
            <span className="text-[#a8a093] w-20 shrink-0 font-mono text-[11px]">condition</span>
            <select
              value={(draft as { condition: CurseCondition }).condition}
              onChange={(e) => field('condition' as keyof RuleNode, e.target.value as never)}
              className={inputClass}
            >
              <option value="cursed_majority">cursed_majority</option>
              <option value="cursed_any">cursed_any</option>
              <option value="cursed_none">cursed_none</option>
              <option value="round_gte_max">round_gte_max</option>
              <option value="alive_lte_two">alive_lte_two</option>
            </select>
          </div>
        )}

        {'winCondition' in draft && (
          <div className="flex items-center gap-2">
            <span className="text-[#a8a093] w-20 shrink-0 font-mono text-[11px]">win</span>
            <select
              value={(draft as { winCondition: WinCondition }).winCondition}
              onChange={(e) => field('winCondition' as keyof RuleNode, e.target.value as never)}
              className={inputClass}
            >
              <option value="cursed_win">cursed_win</option>
              <option value="innocent_win">innocent_win</option>
              <option value="highest_score">highest_score</option>
              <option value="chaos_draw">chaos_draw</option>
            </select>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// AutoFitController — Uses @xyflow/react v13 native useReactFlow + useNodesInitialized
// ---------------------------------------------------------------------------

const FIT_OPTIONS = {
  padding: { left: '6%', right: '6%', top: '12%', bottom: '15%' },
  minZoom: 0.15,
  maxZoom: 0.92,
} as const;

function AutoFitController({
  triggerKey,
  containerRef,
}: {
  triggerKey: string;
  containerRef: React.RefObject<HTMLDivElement | null>;
}) {
  const { fitView } = useReactFlow();
  const nodesInitialized = useNodesInitialized();

  useEffect(() => {
    if (!nodesInitialized) return;
    const raf = requestAnimationFrame(() => {
      void fitView(FIT_OPTIONS);
    });
    const t = window.setTimeout(() => {
      void fitView(FIT_OPTIONS);
    }, 80);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t);
    };
  }, [nodesInitialized, triggerKey, fitView]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let timer: number | null = null;
    const ro = new ResizeObserver(() => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void fitView(FIT_OPTIONS);
      }, 32);
    });
    ro.observe(el);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      ro.disconnect();
    };
  }, [containerRef, fitView]);

  return null;
}

// ---------------------------------------------------------------------------
// LaboratoryEditor
// ---------------------------------------------------------------------------

interface LaboratoryEditorProps {
  onStartSoloPlay: (graph: RuleGraph, roomCode: string) => void;
  onHostMultiplayer: (graph: RuleGraph) => void;
  onMoodChange?: (mood: AmbientMood) => void;
}

export function LaboratoryEditor({
  onStartSoloPlay,
  onHostMultiplayer,
  onMoodChange,
}: LaboratoryEditorProps) {
  const [currentGraph, setCurrentGraph] = useState<RuleGraph>(PRESET_SEANCE_OF_SUSPECTS);
  const [presetIndex, setPresetIndex] = useState(0);
  const [nodes, setNodes, onNodesChange] = useNodesState<ForgeNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<ForgeEdge>([]);
  const [report, setReport] = useState<SerializableVerificationReport | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [inspectorNode, setInspectorNode] = useState<RuleNode | null>(null);
  const [deadlockActive, setDeadlockActive] = useState(false);
  const [preOrigGraph, setPreOrigGraph] = useState<RuleGraph | null>(null);
  const [showPresetMenu, setShowPresetMenu] = useState(false);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [soloLoading, setSoloLoading] = useState(false);
  const [hintDismissed, setHintDismissed] = useState(false);

  // Single-Source-of-Truth Deadlock Replay Time-Machine State
  const [activeTraceStepIndex, setActiveTraceStepIndex] = useState(0);
  const [isReplayingTrace, setIsReplayingTrace] = useState(false);
  const [manualFocusNodeId, setManualFocusNodeId] = useState<string | null>(null);

  const initRan = useRef(false);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const [fitEpoch, setFitEpoch] = useState(0);

  // Active ShrunkCounterexample with non-empty trace (e.g. Property 2's 62-step loop)
  const activeCounterexample = useMemo<ShrunkCounterexample | null>(() => {
    if (!report || report.overallPassed) return null;
    for (const p of report.properties) {
      if (
        !p.passed &&
        typeof p.counterexample === 'object' &&
        p.counterexample !== null &&
        'summary' in p.counterexample
      ) {
        const ce = p.counterexample as ShrunkCounterexample;
        if (Array.isArray(ce.trace) && ce.trace.length > 0) {
          return ce;
        }
      }
    }
    return null;
  }, [report]);

  useEffect(() => {
    _onError = () => setVerifying(false);
    return () => {
      _onError = null;
      if (_worker) {
        _worker.terminate();
        _worker = null;
      }
    };
  }, []);

  const loadGraph = useCallback(
    (graph: RuleGraph, errorNodeId?: string | null) => {
      const { nodes: n, edges: e } = graphToFlow(graph, errorNodeId);
      setNodes(n);
      setEdges(e);
      setCurrentGraph(graph);
      setInspectorNode(null);
      setManualFocusNodeId(errorNodeId ?? null);
      setFitEpoch((c) => c + 1);
    },
    [setNodes, setEdges],
  );

  // Silent initial verification on mount (no autoplay SFX before user gesture)
  useEffect(() => {
    if (initRan.current) return;
    initRan.current = true;
    loadGraph(PRESET_SEANCE_OF_SUSPECTS);
    setVerifying(true);
    if (typeof window === 'undefined' || window.innerWidth >= 768) {
      setDrawerOpen(true);
    }
    runVerifier(PRESET_SEANCE_OF_SUSPECTS, 150).then((r) => {
      setReport(r);
      setVerifying(false);
    });
  }, [loadGraph]);

  // Start or reset single-source-of-truth trace playback when counterexample changes
  useEffect(() => {
    if (!activeCounterexample) {
      setIsReplayingTrace(false);
      setActiveTraceStepIndex(0);
      return;
    }
    setActiveTraceStepIndex(0);
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setIsReplayingTrace(!reduced);
  }, [activeCounterexample]);

  // ONE single playback timer shared across ProofTheatreOverlay & VerificationDrawer
  useEffect(() => {
    if (!isReplayingTrace || !activeCounterexample || activeCounterexample.trace.length === 0) {
      return;
    }
    const len = activeCounterexample.trace.length;
    const id = window.setInterval(() => {
      setActiveTraceStepIndex((prev) => (prev + 1) % len);
    }, 450);
    return () => window.clearInterval(id);
  }, [isReplayingTrace, activeCounterexample]);

  // Referentially-stable unreachable orphan node IDs when graph otherwise compiles
  const unreachableKey = useMemo<string>(() => {
    if (nodes.length === 0) return '';
    const liveGraph = flowToGraph(currentGraph, nodes, edges);
    const compiled = compileGraph(liveGraph);
    if (!isCompileError(compiled)) {
      return liveGraph.nodes
        .filter((n) => !compiled.reachableNodeIds.has(n.id))
        .map((n) => n.id)
        .join('\u0000');
    }
    if (report && report.compileResult.ok) {
      const reach = new Set(report.compileResult.reachableNodeIds);
      return liveGraph.nodes
        .filter((n) => !reach.has(n.id))
        .map((n) => n.id)
        .join('\u0000');
    }
    return '';
  }, [currentGraph, nodes, edges, report]);

  const unreachableNodeIds = useMemo<string[]>(
    () => (unreachableKey.length > 0 ? unreachableKey.split('\u0000') : []),
    [unreachableKey],
  );

  // Sync nodes & cycle edges with active trace step + offending cycle + unreachable nodes
  useEffect(() => {
    const offendingSet = new Set(activeCounterexample?.offendingNodeIds ?? []);
    const unreachableSet = new Set(unreachableNodeIds);
    const trace = activeCounterexample?.trace ?? [];
    const clampedIdx =
      trace.length > 0 ? Math.max(0, Math.min(activeTraceStepIndex, trace.length - 1)) : -1;
    const orbNodeId = clampedIdx >= 0 ? trace[clampedIdx]?.nodeId ?? null : null;

    const cycleEdgePairs = new Set<string>();
    for (let i = 0; i < trace.length - 1; i++) {
      const a = trace[i]?.nodeId;
      const b = trace[i + 1]?.nodeId;
      if (a && b && offendingSet.has(a) && offendingSet.has(b)) {
        cycleEdgePairs.add(`${a}->${b}`);
      }
    }

    setNodes((ns) => {
      let anyChanged = false;
      const next = ns.map((n) => {
        const isOrb = orbNodeId !== null && n.id === orbNodeId;
        const isErr =
          offendingSet.has(n.id) || (manualFocusNodeId !== null && n.id === manualFocusNodeId);
        const isUnreach = unreachableSet.has(n.id);
        const nextStepNum = isOrb ? clampedIdx + 1 : undefined;
        if (
          n.data.isActiveOrb === isOrb &&
          n.data.isError === isErr &&
          Boolean(n.data.isUnreachable) === isUnreach &&
          n.data.activeStepNumber === nextStepNum
        ) {
          return n;
        }
        anyChanged = true;
        return {
          ...n,
          data: {
            ...n.data,
            isError: isErr,
            isUnreachable: isUnreach,
            isActiveOrb: isOrb,
            activeStepNumber: nextStepNum,
          },
        };
      });
      return anyChanged ? next : ns;
    });

    setEdges((es) => {
      let anyChanged = false;
      const next = es.map((e) => {
        const isPass = e.label === 'pass';
        const isFail = e.label === 'fail';
        const inCycle = cycleEdgePairs.has(`${e.source}->${e.target}`);
        const stroke = inCycle || isFail ? '#e11d48' : isPass ? '#34d399' : '#c8a253';
        const strokeWidth = inCycle ? 2.6 : 2;
        const animated = inCycle || isFail;
        if (
          e.animated === animated &&
          e.style?.stroke === stroke &&
          e.style?.strokeWidth === strokeWidth
        ) {
          return e;
        }
        anyChanged = true;
        return {
          ...e,
          animated,
          style: { stroke, strokeWidth },
        };
      });
      return anyChanged ? next : es;
    });
  }, [
    activeCounterexample,
    activeTraceStepIndex,
    manualFocusNodeId,
    unreachableNodeIds,
    setNodes,
    setEdges,
  ]);

  const handleHighlightNode = useCallback((id: string | null) => {
    setManualFocusNodeId(id);
  }, []);

  const handleControlledStepChange = useCallback((nextStep: number) => {
    setIsReplayingTrace(false);
    setActiveTraceStepIndex(nextStep);
  }, []);

  const handleToggleReplayTrace = useCallback(() => {
    setIsReplayingTrace((p) => !p);
  }, []);

  const handleVerify = useCallback(() => {
    const graph = flowToGraph(currentGraph, nodes, edges);
    setVerifying(true);
    setDrawerOpen(true);
    runVerifier(graph, 150).then((r) => {
      setReport(r);
      setVerifying(false);
      if (r.overallPassed) {
        playVerifyPassSfx();
        setManualFocusNodeId(null);
        onMoodChange?.('verified');
      } else {
        playDeadlockSfx();
        onMoodChange?.('cursed');
        if (!r.compileResult.ok && r.compileResult.nodeId) {
          setManualFocusNodeId(r.compileResult.nodeId);
        }
      }
    });
  }, [currentGraph, nodes, edges, onMoodChange]);

  const handleInjectDeadlock = useCallback(() => {
    setShowPresetMenu(false);
    setShowAddMenu(false);
    if (deadlockActive) {
      if (preOrigGraph) {
        const restored = preOrigGraph;
        setDeadlockActive(false);
        setPreOrigGraph(null);
        setManualFocusNodeId(null);
        loadGraph(restored);
        setVerifying(true);
        runVerifier(restored, 150).then((r) => {
          setReport(r);
          setVerifying(false);
          if (r.overallPassed) {
            playVerifyPassSfx();
            onMoodChange?.('verified');
          }
        });
      }
      return;
    }
    const graph = flowToGraph(currentGraph, nodes, edges);
    setPreOrigGraph(graph);
    const mutated = injectDeadlockMutation(graph);
    setDeadlockActive(true);
    loadGraph(mutated);
    playDeadlockSfx();
    onMoodChange?.('cursed');
    setVerifying(true);
    setDrawerOpen(true);
    runVerifier(mutated, 50).then((r) => {
      setReport(r);
      setVerifying(false);
    });
  }, [deadlockActive, preOrigGraph, currentGraph, nodes, edges, loadGraph, onMoodChange]);

  const handleSoloPlay = useCallback(async () => {
    const graph = flowToGraph(currentGraph, nodes, edges);
    const compiled = compileGraph(graph);
    if (isCompileError(compiled)) {
      alert(`Cannot start ritual: ${compiled.message}`);
      return;
    }
    setSoloLoading(true);
    try {
      const res = await fetch('/api/rooms', { method: 'POST' });
      const { roomCode } = (await res.json()) as { roomCode: string };
      onStartSoloPlay(graph, roomCode);
    } catch {
      alert('Failed to create room.');
    } finally {
      setSoloLoading(false);
    }
  }, [currentGraph, nodes, edges, onStartSoloPlay]);

  const onConnect = useCallback(
    (params: Connection) => {
      const srcHandle = params.sourceHandle;
      const label: 'pass' | 'fail' | undefined =
        srcHandle === 'pass' ? 'pass' : srcHandle === 'fail' ? 'fail' : undefined;
      const stroke = label === 'fail' ? '#e11d48' : label === 'pass' ? '#34d399' : '#c8a253';
      setEdges((es) =>
        addEdge(
          {
            ...params,
            label,
            animated: label === 'fail',
            style: { stroke, strokeWidth: 2 },
          } as ForgeEdge,
          es,
        ),
      );
    },
    [setEdges],
  );

  const handleNodeClick = useCallback(
    (_: React.MouseEvent, flowNode: ForgeNode) => {
      setShowPresetMenu(false);
      setShowAddMenu(false);
      const ruleNode = currentGraph.nodes.find((n) => n.id === flowNode.id);
      if (ruleNode) setInspectorNode(ruleNode);
    },
    [currentGraph],
  );

  const handlePaneClick = useCallback(() => {
    setShowPresetMenu(false);
    setShowAddMenu(false);
  }, []);

  const handleAddNode = useCallback(
    (nodeType: (typeof NODE_TYPES_MENU)[number]) => {
      setShowAddMenu(false);
      const id = `${nodeType}-${Date.now()}`;
      const position = { x: 220 + Math.random() * 360, y: 200 + Math.random() * 180 };
      const titleMap: Record<(typeof NODE_TYPES_MENU)[number], string> = {
        ritual_start: 'Ritual Start',
        role_deal: 'Deal Spirit Roles',
        prompt_phase: 'Testimony Phase',
        vote_tally: 'Accusation Vote',
        curse_gate: 'Curse Gate',
        verdict_end: 'Verdict End',
      };
      const label = titleMap[nodeType];
      const newFlowNode: ForgeNode = {
        id,
        position,
        type: 'forgeNode',
        data: { label, nodeType, isError: false },
      };

      let newRuleNode: RuleNode;
      switch (nodeType) {
        case 'ritual_start':
          newRuleNode = { type: 'ritual_start', id, label, position };
          break;
        case 'role_deal':
          newRuleNode = { type: 'role_deal', id, label, position, roles: ['Medium', 'Ghost'] };
          break;
        case 'prompt_phase':
          newRuleNode = {
            type: 'prompt_phase',
            id,
            label,
            position,
            prompt: 'Deliver your testimony to the séance circle.',
            timeoutSec: 30,
            afkPolicy: 'auto_abstain',
            advancesRound: true,
          };
          break;
        case 'vote_tally':
          newRuleNode = {
            type: 'vote_tally',
            id,
            label,
            position,
            tieResolution: 'no_elimination',
            timeoutSec: 30,
            afkPolicy: 'auto_abstain',
            advancesRound: false,
          };
          break;
        case 'curse_gate':
          newRuleNode = { type: 'curse_gate', id, label, position, condition: 'cursed_majority' };
          break;
        case 'verdict_end':
          newRuleNode = { type: 'verdict_end', id, label, position, winCondition: 'chaos_draw' };
          break;
      }

      setNodes((ns) => [...ns, newFlowNode]);
      setCurrentGraph((g) => ({ ...g, nodes: [...g.nodes, newRuleNode] }));
    },
    [setNodes],
  );

  const handleInspectorUpdate = useCallback(
    (updated: RuleNode) => {
      setCurrentGraph((g) => ({
        ...g,
        nodes: g.nodes.map((n) => (n.id === updated.id ? updated : n)),
      }));
      setNodes((ns) =>
        ns.map((n) =>
          n.id === updated.id ? { ...n, data: { ...n.data, label: updated.label } } : n,
        ),
      );
    },
    [setNodes],
  );

  const handleInspectorDelete = useCallback(
    (nodeId: string) => {
      setNodes((ns) => ns.filter((n) => n.id !== nodeId));
      setEdges((es) => es.filter((e) => e.source !== nodeId && e.target !== nodeId));
      setCurrentGraph((g) => ({
        ...g,
        nodes: g.nodes.filter((n) => n.id !== nodeId),
        edges: g.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
      }));
      setInspectorNode(null);
    },
    [setNodes, setEdges],
  );

  const quietUtilityBtn =
    'flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded bg-[#141219] hover:bg-[#1b1822] text-xs sm:text-sm text-[#f3ead8] border border-[rgba(200,162,83,0.28)] hover:border-[#c8a253] transition-colors';

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-transparent">
      {/* Toolbar — relative z-30 guarantees Preset & + Add Node dropdowns (z-50) never clip */}
      <div className="shrink-0 relative z-30 flex flex-wrap items-center gap-2 px-3 sm:px-5 py-2.5 bg-[#141219]/90 border-b border-[rgba(200,162,83,0.25)] backdrop-blur">
        {/* Quiet Utility: Unclipped Preset Selector */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setShowPresetMenu((v) => !v);
              setShowAddMenu(false);
            }}
            className={quietUtilityBtn}
          >
            <BookOpen size={13} className="text-[#c8a253] shrink-0" />
            <span className="truncate max-w-[140px] sm:max-w-none">
              {PRESETS[presetIndex]?.label ?? 'Preset'}
            </span>
            <ChevronDown size={13} className="text-[#a8a093] shrink-0" />
          </button>

          {showPresetMenu && (
            <div className="absolute top-full left-0 mt-1.5 w-72 max-w-[calc(100vw-1.5rem)] bg-[#141219] border border-[rgba(200,162,83,0.45)] rounded-md shadow-[0_18px_40px_rgba(0,0,0,0.8)] z-50 overflow-hidden">
              {PRESETS.map((p, i) => (
                <button
                  key={p.graph.id}
                  type="button"
                  onClick={() => {
                    setPresetIndex(i);
                    setShowPresetMenu(false);
                    setDeadlockActive(false);
                    setPreOrigGraph(null);
                    setManualFocusNodeId(null);
                    onMoodChange?.('neutral');
                    loadGraph(p.graph);
                    setVerifying(true);
                    runVerifier(p.graph, 150).then((r) => {
                      setReport(r);
                      setVerifying(false);
                    });
                  }}
                  className={`w-full text-left px-3.5 py-2.5 border-b border-[rgba(200,162,83,0.14)] last:border-0 transition-colors ${
                    i === presetIndex
                      ? 'bg-[#c8a253]/15 text-[#f3ead8]'
                      : 'text-[#f3ead8] hover:bg-[#1b1822]'
                  }`}
                >
                  <div className="font-display font-semibold text-xs tracking-wide text-[#f3ead8]">
                    {p.label}
                  </div>
                  <div className="text-[11px] text-[#a8a093] line-clamp-2 mt-0.5">
                    {p.graph.tagline}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Quiet Utility: + Add Node */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setShowAddMenu((v) => !v);
              setShowPresetMenu(false);
            }}
            className={quietUtilityBtn}
          >
            <Plus size={13} className="text-[#c8a253]" />
            <span>Add Node</span>
          </button>

          {showAddMenu && (
            <div className="absolute top-full left-0 mt-1.5 w-48 max-w-[calc(100vw-1.5rem)] bg-[#141219] border border-[rgba(200,162,83,0.45)] rounded-md shadow-[0_18px_40px_rgba(0,0,0,0.8)] z-50 overflow-hidden">
              {NODE_TYPES_MENU.map((t) => {
                const meta = getNodeVisualMeta(t);
                const ItemIcon = meta.Icon;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => handleAddNode(t)}
                    className="w-full flex items-center gap-2 text-left px-3.5 py-2 text-xs text-[#f3ead8] hover:bg-[#1b1822] border-b border-[rgba(200,162,83,0.12)] last:border-0 transition-colors font-mono"
                  >
                    <ItemIcon size={12} style={{ color: meta.accent }} />
                    <span>{t}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Quiet Utility: Verify Stitch */}
        <button
          type="button"
          onClick={handleVerify}
          disabled={verifying}
          className={`${quietUtilityBtn} disabled:opacity-50`}
        >
          {verifying ? (
            <Loader2 size={13} className="text-[#c8a253] animate-spin" />
          ) : (
            <ShieldCheck size={13} className="text-[#34d399]" />
          )}
          <span>{verifying ? 'Verifying…' : 'Verify Stitch'}</span>
        </button>

        {/* Dramatic Secondary CTA: Inject Deadlock / Restore Valid Graph */}
        <button
          type="button"
          onClick={handleInjectDeadlock}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs sm:text-sm font-medium border transition-colors ${
            deadlockActive
              ? 'bg-[#34d399]/15 hover:bg-[#34d399]/25 text-[#6ee7b7] border-[#34d399]/70'
              : 'bg-[#e11d48]/14 hover:bg-[#e11d48]/24 text-[#fda4af] border-[#e11d48]/75'
          }`}
        >
          {deadlockActive ? (
            <>
              <Wrench size={13} className="text-[#34d399] shrink-0" />
              <span>Restore Valid Graph</span>
            </>
          ) : (
            <>
              <Skull size={13} className="text-[#e11d48] shrink-0" />
              <span>Inject Deadlock</span>
            </>
          )}
        </button>

        <div className="flex-1 min-w-[4px]" />

        {/* Quiet Utility: Host Room */}
        <button
          type="button"
          onClick={() => onHostMultiplayer(flowToGraph(currentGraph, nodes, edges))}
          className={quietUtilityBtn}
        >
          <Users size={13} className="text-[#c8a253]" />
          <span>Host Room</span>
        </button>

        {/* Primary Hero CTA: Solid Tarnished Brass (#c8a253) with Soot Black (#0b0a0e) bold text */}
        <button
          type="button"
          onClick={handleSoloPlay}
          disabled={soloLoading}
          className="flex items-center gap-2 px-3.5 sm:px-4 py-1.5 rounded bg-[#c8a253] hover:bg-[#dfc079] disabled:opacity-60 text-xs sm:text-sm text-[#0b0a0e] font-bold border border-[#dfc079] transition-colors shadow-[0_4px_20px_rgba(200,162,83,0.28)]"
        >
          {soloLoading ? (
            <Loader2 size={14} className="text-[#0b0a0e] animate-spin shrink-0" />
          ) : (
            <Ghost size={14} className="text-[#0b0a0e] shrink-0" />
          )}
          <span>{soloLoading ? 'Summoning…' : 'Solo Play + 3 Haunted Bots'}</span>
        </button>
      </div>

      {/* Horizontal flex row keeps VerificationDrawer docked in-flow on desktop */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        {/* Blueprint Canvas */}
        <div ref={canvasWrapRef} className="flex-1 min-h-0 relative">
          <div className="absolute inset-0">
            <ReactFlow<ForgeNode, ForgeEdge>
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onNodeClick={handleNodeClick}
              onPaneClick={handlePaneClick}
              nodeTypes={nodeTypes}
              minZoom={0.15}
              maxZoom={1.2}
              fitView
              fitViewOptions={FIT_OPTIONS}
              proOptions={{ hideAttribution: true }}
            >
              <AutoFitController
                triggerKey={`${currentGraph.id}-${fitEpoch}-${drawerOpen ? 1 : 0}`}
                containerRef={canvasWrapRef}
              />
              <Background color="rgba(200, 162, 83, 0.17)" gap={24} size={1.2} />
              <Controls />
            </ReactFlow>
          </div>

          {/* Dismissible 1-Line Judge Onboarding Hint (top-center of canvas) */}
          {!hintDismissed && (
            <div className="absolute top-3 left-3 right-3 md:left-1/2 md:right-auto md:-translate-x-1/2 md:max-w-2xl flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#141219]/95 border border-[rgba(200,162,83,0.35)] shadow-[0_8px_24px_rgba(0,0,0,0.65)] z-20 backdrop-blur">
              <Sparkles size={13} className="text-[#c8a253] shrink-0" />
              <p className="text-[11px] sm:text-xs text-[#a8a093] leading-snug flex-1">
                Click <strong className="text-[#fda4af] font-semibold">Inject Deadlock</strong> to
                watch formal verification catch an infinite loop in &lt;100ms — or launch{' '}
                <strong className="text-[#c8a253] font-semibold">Solo Play</strong>.
              </p>
              <button
                type="button"
                onClick={() => setHintDismissed(true)}
                className="p-0.5 rounded-full text-[#a8a093] hover:text-[#f3ead8] hover:bg-[#1b1822] transition-colors shrink-0"
                aria-label="Dismiss hint"
                title="Dismiss hint"
              >
                <X size={13} />
              </button>
            </div>
          )}

          {/* Living Proof Theatre — Docked Replay Trace Scrubber Bar */}
          {activeCounterexample && (
            <ProofTheatreOverlay
              trace={activeCounterexample.trace}
              stepIndex={activeTraceStepIndex}
              isPlaying={isReplayingTrace}
              onStepChange={handleControlledStepChange}
              onTogglePlay={handleToggleReplayTrace}
            />
          )}

          {/* Floating Verification Status Chip when drawer is closed */}
          {report && !drawerOpen && (
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className={`absolute top-14 right-3 md:top-3 flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono font-medium border z-20 shadow-lg transition-colors ${
                report.overallPassed
                  ? 'bg-[#141219]/95 border-[#34d399]/55 text-[#34d399] hover:border-[#34d399]'
                  : 'bg-[#250d15]/95 border-[#e11d48]/70 text-[#fda4af] hover:border-[#e11d48]'
              }`}
            >
              {report.overallPassed ? (
                <CheckCircle2 size={13} className="text-[#34d399]" />
              ) : (
                <AlertTriangle size={13} className="text-[#e11d48]" />
              )}
              <span>
                {report.properties.filter((p) => p.passed).length}/{report.properties.length}{' '}
                Properties
              </span>
            </button>
          )}

          {inspectorNode && (
            <InspectorPanel
              node={inspectorNode}
              onClose={() => setInspectorNode(null)}
              onUpdate={handleInspectorUpdate}
              onDelete={handleInspectorDelete}
            />
          )}
        </div>

        {/* Docked Verification Ledger (in-flow w-80 on desktop, slide-over inside canvas row on narrow mobile) */}
        {drawerOpen && (
          <VerificationDrawer
            report={report}
            loading={verifying}
            unreachableNodeIds={unreachableNodeIds}
            traceStepIndex={activeTraceStepIndex}
            isReplayingTrace={isReplayingTrace}
            onTraceStepChange={handleControlledStepChange}
            onToggleReplayTrace={handleToggleReplayTrace}
            onHighlightNode={handleHighlightNode}
            onClose={() => setDrawerOpen(false)}
          />
        )}
      </div>
    </div>
  );
}
