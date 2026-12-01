/**
 * src/client/components/LaboratoryEditor.tsx  (Task 20)
 * Gothic Arcane Laboratory — @xyflow/react canvas + preset switcher +
 * verification + deadlock injection + Solo Play hero CTA.
 *
 * Fix 2 changes:
 *  - flex-1 min-h-0 wrapper + absolute-inset ReactFlow so canvas gets pixels.
 *  - No playVerifyPassSfx() on mount (only on user-triggered clicks).
 *  - curse_gate ForgeNode: two source handles (id="pass" emerald, id="fail" crimson).
 *  - graphToFlow / flowToGraph / onConnect carry sourceHandle ↔ edge.label.
 *  - "+ Add Node" toolbar dropdown for all 6 canonical types.
 *  - InspectorPanel is now fully editable + has "Delete Node" (strips incident edges).
 *  - worker.onerror clears verifying spinner; worker.terminate() on unmount.
 */

import { useState, useCallback, useEffect, useRef } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  useNodesState,
  useEdgesState,
  addEdge,
  type Node,
  type Edge,
  type NodeProps,
  type Connection,
} from '@xyflow/react';
import { Zap, Skull, Users, DoorOpen, ChevronDown, Plus, Trash2 } from 'lucide-react';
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
import { VerificationDrawer } from './VerificationDrawer.js';
import type { SerializableVerificationReport } from '../workers/verifier.worker.js';
import { playVerifyPassSfx, playDeadlockSfx } from '../audio/sfx.js';

// ---------------------------------------------------------------------------
// Typed node/edge aliases for @xyflow/react v13
// ---------------------------------------------------------------------------

type ForgeNodeData = { label: string; nodeType: string; isError: boolean };
type ForgeNode = Node<ForgeNodeData>;
type ForgeEdge = Edge;

// ---------------------------------------------------------------------------
// Colors
// ---------------------------------------------------------------------------

const NODE_TYPE_COLORS: Record<string, string> = {
  ritual_start: '#10b981',
  role_deal:    '#f59e0b',
  prompt_phase: '#8b5cf6',
  vote_tally:   '#3b82f6',
  curse_gate:   '#ef4444',
  verdict_end:  '#ec4899',
};

// ---------------------------------------------------------------------------
// Graph ↔ ReactFlow conversion (with sourceHandle ↔ label for curse_gate)
// ---------------------------------------------------------------------------

function graphToFlow(graph: RuleGraph, errorNodeId?: string | null): { nodes: ForgeNode[]; edges: ForgeEdge[] } {
  const nodes: ForgeNode[] = graph.nodes.map((n) => ({
    id: n.id,
    position: n.position,
    type: 'forgeNode',
    data: { label: n.label, nodeType: n.type, isError: n.id === errorNodeId },
  }));

  const edges: ForgeEdge[] = graph.edges.map((e) => {
    const isPass = e.label === 'pass';
    const isFail = e.label === 'fail';
    return {
      id: e.id,
      source: e.source,
      target: e.target,
      // Map 'pass'/'fail' label to sourceHandle so the right port is used
      sourceHandle: isPass ? 'pass' : isFail ? 'fail' : undefined,
      label: e.label,
      animated: isFail,
      style: { stroke: isFail ? '#ef4444' : isPass ? '#10b981' : '#8b5cf6', strokeWidth: 2 },
      labelStyle: { fill: '#a1a1aa', fontSize: 10 },
    };
  });

  return { nodes, edges };
}

function flowToGraph(baseGraph: RuleGraph, nodes: ForgeNode[], edges: ForgeEdge[]): RuleGraph {
  const updatedNodes: RuleNode[] = nodes.map((n) => {
    const original = baseGraph.nodes.find((orig) => orig.id === n.id);
    if (original) return { ...original, position: n.position };
    // Fallback for newly added nodes
    return {
      type: 'prompt_phase' as const,
      id: n.id,
      label: n.data.label,
      position: n.position,
      prompt: 'New phase',
      timeoutSec: 30,
      afkPolicy: 'auto_abstain' as const,
      advancesRound: true,
    };
  });

  const updatedEdges = edges.map((e) => {
    // Derive label from sourceHandle if present, otherwise from existing label
    const derivedLabel = (e.sourceHandle === 'pass' || e.sourceHandle === 'fail')
      ? (e.sourceHandle as 'pass' | 'fail')
      : (e.label as 'pass' | 'fail' | undefined);
    return { id: e.id, source: e.source, target: e.target, label: derivedLabel };
  });

  return { ...baseGraph, nodes: updatedNodes, edges: updatedEdges };
}

// ---------------------------------------------------------------------------
// Custom ForgeNode — curse_gate gets two source handles
// ---------------------------------------------------------------------------

function ForgeNode({ data }: NodeProps<ForgeNode>) {
  const color = NODE_TYPE_COLORS[data.nodeType] ?? '#71717a';
  const isCurseGate = data.nodeType === 'curse_gate';

  return (
    <div
      className={`
        px-3 py-2 rounded-lg border text-xs font-medium min-w-[130px] text-center select-none
        transition-all duration-300
        ${data.isError
          ? 'border-red-500 shadow-[0_0_12px_rgba(239,68,68,0.6)] animate-pulse bg-red-950/60 text-red-200'
          : 'bg-zinc-900 text-zinc-100 shadow-lg'}
      `}
      style={{ borderColor: data.isError ? undefined : color + '80' }}
    >
      {/* Single target handle on left */}
      <Handle type="target" position={Position.Left}
        style={{ background: color, border: `2px solid ${color}`, width: 8, height: 8 }} />

      <div className="text-[10px] opacity-60 mb-0.5" style={{ color }}>{data.nodeType}</div>
      <div className="truncate max-w-[150px]">{data.label}</div>

      {isCurseGate ? (
        // Two labelled source handles for pass/fail
        <>
          <Handle
            type="source" id="pass" position={Position.Right}
            style={{ background: '#10b981', border: '2px solid #10b981', width: 8, height: 8, top: '32%' }}
          />
          <Handle
            type="source" id="fail" position={Position.Right}
            style={{ background: '#ef4444', border: '2px solid #ef4444', width: 8, height: 8, top: '72%' }}
          />
        </>
      ) : (
        <Handle type="source" position={Position.Right}
          style={{ background: color, border: `2px solid ${color}`, width: 8, height: 8 }} />
      )}
    </div>
  );
}

const nodeTypes = { forgeNode: ForgeNode };

// ---------------------------------------------------------------------------
// Presets
// ---------------------------------------------------------------------------

const PRESETS: { label: string; graph: RuleGraph }[] = [
  { label: 'Séance of Suspects', graph: PRESET_SEANCE_OF_SUSPECTS },
  { label: 'Hexed Bluff',        graph: PRESET_HEXED_BLUFF },
  { label: 'Cauldron Roulette',  graph: PRESET_CAULDRON_ROULETTE },
];

const NODE_TYPES_MENU = [
  'ritual_start', 'role_deal', 'prompt_phase',
  'vote_tally', 'curse_gate', 'verdict_end',
] as const;

// ---------------------------------------------------------------------------
// Verifier worker (module-level singleton, cleaned up on unmount)
// ---------------------------------------------------------------------------

let _worker: Worker | null = null;
let _pendingId = 0;
const _callbacks = new Map<number, (r: SerializableVerificationReport) => void>();
let _onError: (() => void) | null = null;

function getWorker(): Worker {
  if (!_worker) {
    _worker = new Worker(new URL('../workers/verifier.worker.ts', import.meta.url), { type: 'module' });
    _worker.onmessage = (ev: MessageEvent<{ id: number; report: SerializableVerificationReport }>) => {
      const cb = _callbacks.get(ev.data.id);
      cb?.(ev.data.report);
      _callbacks.delete(ev.data.id);
    };
    _worker.onerror = () => { _onError?.(); };
  }
  return _worker;
}

function runVerifier(graph: RuleGraph, numRuns: number): Promise<SerializableVerificationReport> {
  return new Promise((resolve) => {
    const id = ++_pendingId;
    _callbacks.set(id, resolve);
    getWorker().postMessage({ id, graph, numRuns });
  });
}

// ---------------------------------------------------------------------------
// InspectorPanel — editable, with Delete Node
// ---------------------------------------------------------------------------

interface InspectorPanelProps {
  node: RuleNode;
  onClose: () => void;
  onUpdate: (updated: RuleNode) => void;
  onDelete: (nodeId: string) => void;
}

function InspectorPanel({ node, onClose, onUpdate, onDelete }: InspectorPanelProps) {
  const [draft, setDraft] = useState<RuleNode>(node);

  // Sync when node selection changes externally
  useEffect(() => { setDraft(node); }, [node.id]); // eslint-disable-line react-hooks/exhaustive-deps

  function field<K extends keyof RuleNode>(key: K, value: RuleNode[K]) {
    const updated = { ...draft, [key]: value } as RuleNode;
    setDraft(updated);
    onUpdate(updated);
  }

  return (
    <div className="absolute bottom-4 left-4 w-76 bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl p-4 z-30 max-h-[70vh] overflow-y-auto">
      <div className="flex items-center justify-between mb-3">
        <div className="text-xs font-semibold text-zinc-300">{draft.type}</div>
        <div className="flex items-center gap-2">
          <button onClick={() => onDelete(draft.id)}
            className="p-1 rounded hover:bg-red-900/40 text-red-500 hover:text-red-300 transition-colors" title="Delete node">
            <Trash2 size={13} />
          </button>
          <button onClick={onClose} className="text-zinc-500 hover:text-zinc-300 text-lg leading-none">×</button>
        </div>
      </div>

      <div className="space-y-2 text-xs">
        {/* id (read-only) */}
        <div className="flex items-center gap-2">
          <span className="text-zinc-500 w-20 shrink-0">id</span>
          <span className="font-mono text-zinc-500 truncate">{draft.id}</span>
        </div>

        {/* label */}
        <div className="flex items-center gap-2">
          <span className="text-zinc-500 w-20 shrink-0">label</span>
          <input value={draft.label}
            onChange={(e) => field('label', e.target.value)}
            className="flex-1 px-2 py-1 rounded bg-zinc-800 border border-zinc-700 text-zinc-200 focus:outline-none focus:border-violet-500 text-xs" />
        </div>

        {/* prompt (prompt_phase / role_deal) */}
        {'prompt' in draft && (
          <div className="flex flex-col gap-1">
            <span className="text-zinc-500">prompt</span>
            <textarea value={(draft as { prompt: string }).prompt}
              onChange={(e) => field('prompt' as keyof RuleNode, e.target.value as never)}
              rows={2}
              className="w-full px-2 py-1 rounded bg-zinc-800 border border-zinc-700 text-zinc-200 focus:outline-none focus:border-violet-500 text-xs resize-none" />
          </div>
        )}

        {/* timeoutSec */}
        {'timeoutSec' in draft && (
          <div className="flex items-center gap-2">
            <span className="text-zinc-500 w-20 shrink-0">timeout (s)</span>
            <input type="number" min={5} max={120}
              value={(draft as { timeoutSec: number }).timeoutSec}
              onChange={(e) => field('timeoutSec' as keyof RuleNode, Number(e.target.value) as never)}
              className="w-20 px-2 py-1 rounded bg-zinc-800 border border-zinc-700 text-zinc-200 focus:outline-none focus:border-violet-500 text-xs" />
          </div>
        )}

        {/* afkPolicy */}
        {'afkPolicy' in draft && (
          <div className="flex items-center gap-2">
            <span className="text-zinc-500 w-20 shrink-0">afkPolicy</span>
            <select value={(draft as { afkPolicy: AfkPolicy }).afkPolicy}
              onChange={(e) => field('afkPolicy' as keyof RuleNode, e.target.value as never)}
              className="flex-1 px-2 py-1 rounded bg-zinc-800 border border-zinc-700 text-zinc-200 focus:outline-none focus:border-violet-500 text-xs">
              <option value="auto_abstain">auto_abstain</option>
              <option value="auto_random">auto_random</option>
            </select>
          </div>
        )}

        {/* advancesRound */}
        {'advancesRound' in draft && (
          <div className="flex items-center gap-2">
            <span className="text-zinc-500 w-20 shrink-0">advancesRound</span>
            <input type="checkbox"
              checked={(draft as { advancesRound: boolean }).advancesRound}
              onChange={(e) => field('advancesRound' as keyof RuleNode, e.target.checked as never)}
              className="accent-violet-500" />
          </div>
        )}

        {/* tieResolution */}
        {'tieResolution' in draft && (
          <div className="flex items-center gap-2">
            <span className="text-zinc-500 w-20 shrink-0">tie</span>
            <select value={(draft as { tieResolution: TieResolution }).tieResolution}
              onChange={(e) => field('tieResolution' as keyof RuleNode, e.target.value as never)}
              className="flex-1 px-2 py-1 rounded bg-zinc-800 border border-zinc-700 text-zinc-200 focus:outline-none focus:border-violet-500 text-xs">
              <option value="no_elimination">no_elimination</option>
              <option value="seeded_random">seeded_random</option>
              <option value="curse_all">curse_all</option>
            </select>
          </div>
        )}

        {/* condition (curse_gate) */}
        {'condition' in draft && (
          <div className="flex items-center gap-2">
            <span className="text-zinc-500 w-20 shrink-0">condition</span>
            <select value={(draft as { condition: CurseCondition }).condition}
              onChange={(e) => field('condition' as keyof RuleNode, e.target.value as never)}
              className="flex-1 px-2 py-1 rounded bg-zinc-800 border border-zinc-700 text-zinc-200 focus:outline-none focus:border-violet-500 text-xs">
              <option value="cursed_majority">cursed_majority</option>
              <option value="cursed_any">cursed_any</option>
              <option value="cursed_none">cursed_none</option>
              <option value="round_gte_max">round_gte_max</option>
              <option value="alive_lte_two">alive_lte_two</option>
            </select>
          </div>
        )}

        {/* winCondition (verdict_end) */}
        {'winCondition' in draft && (
          <div className="flex items-center gap-2">
            <span className="text-zinc-500 w-20 shrink-0">win</span>
            <select value={(draft as { winCondition: WinCondition }).winCondition}
              onChange={(e) => field('winCondition' as keyof RuleNode, e.target.value as never)}
              className="flex-1 px-2 py-1 rounded bg-zinc-800 border border-zinc-700 text-zinc-200 focus:outline-none focus:border-violet-500 text-xs">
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
// markErrorNodes helper
// ---------------------------------------------------------------------------

function markErrorNodes(nodes: ForgeNode[], predicate: (id: string) => boolean): ForgeNode[] {
  return nodes.map((n) => ({ ...n, data: { ...n.data, isError: predicate(n.id) } }));
}

// ---------------------------------------------------------------------------
// LaboratoryEditor
// ---------------------------------------------------------------------------

interface LaboratoryEditorProps {
  onStartSoloPlay: (graph: RuleGraph, roomCode: string) => void;
  onHostMultiplayer: (graph: RuleGraph) => void;
  onJoinRoom: (roomCode: string) => void;
}

export function LaboratoryEditor({ onStartSoloPlay, onHostMultiplayer, onJoinRoom }: LaboratoryEditorProps) {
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
  const [joinCode, setJoinCode] = useState('');
  const initRan = useRef(false);

  // Wire worker error handler to clear spinner
  useEffect(() => {
    _onError = () => setVerifying(false);
    // Terminate worker on unmount to free memory
    return () => {
      _onError = null;
      if (_worker) { _worker.terminate(); _worker = null; }
    };
  }, []);

  const loadGraph = useCallback((graph: RuleGraph, errorNodeId?: string | null) => {
    const { nodes: n, edges: e } = graphToFlow(graph, errorNodeId);
    setNodes(n);
    setEdges(e);
    setCurrentGraph(graph);
    setInspectorNode(null);
  }, [setNodes, setEdges]);

  // Fix 2: NO playVerifyPassSfx on mount — only load the canvas silently
  useEffect(() => {
    if (initRan.current) return;
    initRan.current = true;
    loadGraph(PRESET_SEANCE_OF_SUSPECTS);
    // Auto-open drawer and kick off verification without SFX
    setVerifying(true);
    setDrawerOpen(true);
    runVerifier(PRESET_SEANCE_OF_SUSPECTS, 150).then((r) => {
      setReport(r);
      setVerifying(false);
      // No SFX here — user hasn't interacted yet
    });
  }, [loadGraph]);

  const handleHighlightNode = useCallback((id: string | null) => {
    setNodes((ns) => markErrorNodes(ns, (nid) => id !== null && nid === id));
  }, [setNodes]);

  const handleVerify = useCallback(() => {
    const graph = flowToGraph(currentGraph, nodes, edges);
    setVerifying(true);
    setDrawerOpen(true);
    runVerifier(graph, 150).then((r) => {
      setReport(r);
      setVerifying(false);
      if (r.overallPassed) {
        playVerifyPassSfx(); // user-triggered ✓
        setNodes((ns) => markErrorNodes(ns, () => false));
      } else {
        playDeadlockSfx();
        if (!r.compileResult.ok) {
          const nid = (r.compileResult as { nodeId?: string }).nodeId;
          if (nid) setNodes((ns) => markErrorNodes(ns, (id) => id === nid));
        }
      }
    });
  }, [currentGraph, nodes, edges, setNodes]);

  const handleInjectDeadlock = useCallback(() => {
    if (deadlockActive) {
      if (preOrigGraph) {
        loadGraph(preOrigGraph);
        setPreOrigGraph(null);
        setDeadlockActive(false);
        setReport(null);
      }
      return;
    }
    const graph = flowToGraph(currentGraph, nodes, edges);
    setPreOrigGraph(graph);
    const mutated = injectDeadlockMutation(graph);
    setDeadlockActive(true);
    loadGraph(mutated);
    playDeadlockSfx(); // user-triggered ✓
    setVerifying(true);
    setDrawerOpen(true);
    runVerifier(mutated, 50).then((r) => {
      setReport(r);
      setVerifying(false);
      if (!r.overallPassed) {
        const p2 = r.properties.find((p) => p.name.includes('Bounded'));
        const ce = p2?.counterexample as { offendingNodeIds?: string[] } | null;
        if (ce?.offendingNodeIds?.length) {
          const badIds = new Set(ce.offendingNodeIds);
          setNodes((ns) => markErrorNodes(ns, (id) => badIds.has(id)));
        }
      }
    });
  }, [deadlockActive, preOrigGraph, currentGraph, nodes, edges, loadGraph, setNodes]);

  const handleSoloPlay = useCallback(async () => {
    const graph = flowToGraph(currentGraph, nodes, edges);
    const compiled = compileGraph(graph);
    if (isCompileError(compiled)) { alert(`Cannot start: ${compiled.message}`); return; }
    setSoloLoading(true);
    try {
      const res = await fetch('/api/rooms', { method: 'POST' });
      const { roomCode } = await res.json() as { roomCode: string };
      onStartSoloPlay(graph, roomCode);
    } catch { alert('Failed to create room.'); }
    finally { setSoloLoading(false); }
  }, [currentGraph, nodes, edges, onStartSoloPlay]);

  // Fix 2: derive sourceHandle from pass/fail and colour accordingly
  const onConnect = useCallback(
    (params: Connection) => {
      const srcHandle = params.sourceHandle;
      const label: 'pass' | 'fail' | undefined =
        srcHandle === 'pass' ? 'pass' : srcHandle === 'fail' ? 'fail' : undefined;
      const style = {
        stroke: label === 'fail' ? '#ef4444' : label === 'pass' ? '#10b981' : '#8b5cf6',
        strokeWidth: 2,
      };
      setEdges((es) =>
        addEdge({ ...params, label, animated: label === 'fail', style } as ForgeEdge, es),
      );
    },
    [setEdges],
  );

  const handleNodeClick = useCallback(
    (_: React.MouseEvent, flowNode: ForgeNode) => {
      const ruleNode = currentGraph.nodes.find((n) => n.id === flowNode.id);
      if (ruleNode) setInspectorNode(ruleNode);
    },
    [currentGraph],
  );

  // Add a new node of the given type to the canvas
  const handleAddNode = useCallback(
    (nodeType: typeof NODE_TYPES_MENU[number]) => {
      setShowAddMenu(false);
      const id = `${nodeType}-${Date.now()}`;
      const position = { x: 200 + Math.random() * 400, y: 200 + Math.random() * 200 };
      const newFlowNode: ForgeNode = {
        id, position, type: 'forgeNode',
        data: { label: nodeType.replace(/_/g, ' '), nodeType, isError: false },
      };

      // Build the base RuleNode stub
      let newRuleNode: RuleNode;
      switch (nodeType) {
        case 'ritual_start': newRuleNode = { type: 'ritual_start', id, label: 'Ritual Start', position }; break;
        case 'role_deal': newRuleNode = { type: 'role_deal', id, label: 'Role Deal', position, roles: ['Role A', 'Role B'] }; break;
        case 'prompt_phase': newRuleNode = { type: 'prompt_phase', id, label: 'Prompt Phase', position, prompt: 'Say something.', timeoutSec: 30, afkPolicy: 'auto_abstain', advancesRound: true }; break;
        case 'vote_tally': newRuleNode = { type: 'vote_tally', id, label: 'Vote Tally', position, tieResolution: 'no_elimination', timeoutSec: 30, afkPolicy: 'auto_abstain', advancesRound: false }; break;
        case 'curse_gate': newRuleNode = { type: 'curse_gate', id, label: 'Curse Gate', position, condition: 'cursed_majority' }; break;
        case 'verdict_end': newRuleNode = { type: 'verdict_end', id, label: 'Verdict End', position, winCondition: 'chaos_draw' }; break;
      }

      setNodes((ns) => [...ns, newFlowNode]);
      setCurrentGraph((g) => ({ ...g, nodes: [...g.nodes, newRuleNode] }));
    },
    [setNodes],
  );

  // Inspector: update a node in both currentGraph and canvas
  const handleInspectorUpdate = useCallback((updated: RuleNode) => {
    setCurrentGraph((g) => ({
      ...g,
      nodes: g.nodes.map((n) => (n.id === updated.id ? updated : n)),
    }));
    setNodes((ns) =>
      ns.map((n) =>
        n.id === updated.id
          ? { ...n, data: { ...n.data, label: updated.label } }
          : n,
      ),
    );
  }, [setNodes]);

  // Inspector: delete a node AND its incident edges (no dangling edges)
  const handleInspectorDelete = useCallback((nodeId: string) => {
    setNodes((ns) => ns.filter((n) => n.id !== nodeId));
    setEdges((es) => es.filter((e) => e.source !== nodeId && e.target !== nodeId));
    setCurrentGraph((g) => ({
      ...g,
      nodes: g.nodes.filter((n) => n.id !== nodeId),
      edges: g.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
    }));
    setInspectorNode(null);
  }, [setNodes, setEdges]);

  return (
    // Fix 2: flex-col flex-1 min-h-0 so the canvas gets explicit height
    <div className="flex flex-col flex-1 min-h-0 bg-zinc-950">
      {/* Toolbar */}
      <div className="shrink-0 flex flex-wrap items-center gap-2 px-4 py-2 bg-zinc-900/80 border-b border-zinc-800 backdrop-blur">
        {/* Preset switcher */}
        <div className="relative">
          <button onClick={() => setShowPresetMenu((v) => !v)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-sm text-zinc-200 border border-zinc-700 transition-colors">
            {PRESETS[presetIndex]?.label ?? 'Preset'}<ChevronDown size={12} />
          </button>
          {showPresetMenu && (
            <div className="absolute top-full left-0 mt-1 w-56 bg-zinc-800 border border-zinc-700 rounded-lg shadow-xl z-50 overflow-hidden">
              {PRESETS.map((p, i) => (
                <button key={i} onClick={() => {
                  setPresetIndex(i); setShowPresetMenu(false);
                  setDeadlockActive(false); setPreOrigGraph(null); setReport(null);
                  loadGraph(p.graph);
                }}
                  className={`w-full text-left px-4 py-2.5 text-sm transition-colors ${i === presetIndex ? 'bg-violet-900/40 text-violet-200' : 'text-zinc-300 hover:bg-zinc-700'}`}>
                  {p.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Add Node */}
        <div className="relative">
          <button onClick={() => setShowAddMenu((v) => !v)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-sm text-zinc-200 border border-zinc-700 transition-colors">
            <Plus size={12} />Add Node
          </button>
          {showAddMenu && (
            <div className="absolute top-full left-0 mt-1 w-44 bg-zinc-800 border border-zinc-700 rounded-lg shadow-xl z-50 overflow-hidden">
              {NODE_TYPES_MENU.map((t) => (
                <button key={t} onClick={() => handleAddNode(t)}
                  className="w-full text-left px-4 py-2 text-xs text-zinc-300 hover:bg-zinc-700 transition-colors font-mono">
                  {t}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Verify */}
        <button onClick={handleVerify} disabled={verifying}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-600 disabled:opacity-50 text-sm text-white font-medium border border-violet-500 transition-colors">
          <Zap size={13} />{verifying ? 'Verifying…' : '⚡ Verify Stitch'}
        </button>

        {/* Deadlock toggle */}
        <button onClick={handleInjectDeadlock}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors ${deadlockActive ? 'bg-emerald-800 hover:bg-emerald-700 text-emerald-100 border-emerald-600' : 'bg-red-900/60 hover:bg-red-800/60 text-red-200 border-red-700/50'}`}>
          <Skull size={13} />{deadlockActive ? '🔧 Restore Valid Graph' : '💥 Inject Deadlock'}
        </button>

        <div className="flex-1" />

        {/* Join input */}
        <div className="flex items-center gap-1">
          <input value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 4))}
            placeholder="ROOM"
            className="w-16 px-2 py-1.5 rounded-lg bg-zinc-800 border border-zinc-700 text-sm font-mono text-zinc-200 placeholder-zinc-600 uppercase focus:outline-none focus:border-violet-500" />
          <button onClick={() => { if (joinCode.length === 4) onJoinRoom(joinCode); }}
            disabled={joinCode.length !== 4}
            className="px-2 py-1.5 rounded-lg bg-zinc-700 hover:bg-zinc-600 disabled:opacity-30 text-sm border border-zinc-600 transition-colors">
            <DoorOpen size={13} />
          </button>
        </div>

        {/* Host room */}
        <button onClick={() => onHostMultiplayer(flowToGraph(currentGraph, nodes, edges))}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-700 hover:bg-zinc-600 text-sm text-zinc-200 border border-zinc-600 transition-colors">
          <Users size={13} />🚪 Host Room
        </button>

        {/* Solo Play hero CTA */}
        <button onClick={handleSoloPlay} disabled={soloLoading}
          className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-sm text-white font-semibold border border-emerald-500 transition-colors shadow-md shadow-emerald-900/40">
          {soloLoading ? '…' : '👻 Solo Play + 3 Haunted Bots'}
        </button>
      </div>

      {/* Fix 1: horizontal flex row keeps drawer in-flow; no fixed positioning needed */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Canvas */}
        <div className="flex-1 min-h-0 relative">
          <div className="absolute inset-0">
            <ReactFlow<ForgeNode, ForgeEdge>
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onNodeClick={handleNodeClick}
              nodeTypes={nodeTypes}
              fitView
              proOptions={{ hideAttribution: true }}
            >
              <Background color="#27272a" gap={24} />
              <Controls />
            </ReactFlow>
          </div>

          {/* Verification status chip */}
          {report && !drawerOpen && (
            <button onClick={() => setDrawerOpen(true)}
              className={`absolute top-3 right-3 flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border z-20 ${report.overallPassed ? 'bg-emerald-900/80 border-emerald-700 text-emerald-300' : 'bg-red-900/80 border-red-700 text-red-300'}`}>
              {report.overallPassed ? '✅' : '❌'}
              {report.properties.filter((p) => p.passed).length}/{report.properties.length} Properties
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

        {/* Fix 1: Verification drawer is in-flow (not fixed), sits right of canvas */}
        {drawerOpen && (
          <VerificationDrawer
            report={report} loading={verifying}
            onHighlightNode={handleHighlightNode}
            onClose={() => setDrawerOpen(false)}
          />
        )}
      </div>
    </div>
  );
}
