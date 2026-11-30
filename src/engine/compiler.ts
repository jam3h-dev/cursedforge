/**
 * src/engine/compiler.ts
 * Graph compiler: validates structural correctness and builds CompiledMachine.
 * FORBIDDEN: DOM, Cloudflare, Math.random(), Date.now(), global state.
 */

import type {
  RuleGraph,
  RuleNode,
  RuleEdge,
} from '../shared/index.js';

// ---------------------------------------------------------------------------
// Output types
// ---------------------------------------------------------------------------

export type CompileErrorType =
  | 'missing_start'
  | 'multiple_starts'
  | 'unreachable_end'
  | 'incomplete_curse_gate'
  | 'non_advancing_cycle';

export interface CompileError {
  readonly _tag: 'CompileError';
  readonly type: CompileErrorType;
  readonly nodeId?: string;
  readonly edgeId?: string;
  readonly message: string;
}

export function isCompileError(v: unknown): v is CompileError {
  return (
    typeof v === 'object' &&
    v !== null &&
    (v as Record<string, unknown>)['_tag'] === 'CompileError'
  );
}

export interface CompiledMachine {
  readonly graph: RuleGraph;
  /** node id → RuleNode */
  readonly nodeMap: ReadonlyMap<string, RuleNode>;
  /** source node id → outgoing edges (order matches graph.edges) */
  readonly edgeMap: ReadonlyMap<string, readonly RuleEdge[]>;
  readonly startNodeId: string;
  readonly endNodeIds: ReadonlySet<string>;
  readonly reachableNodeIds: ReadonlySet<string>;
  readonly cycleMetadata: {
    readonly hasCycles: boolean;
    /** node ids whose outgoing edge traversal increments round */
    readonly roundAdvancingNodes: ReadonlySet<string>;
  };
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function makeError(
  type: CompileErrorType,
  message: string,
  nodeId?: string,
  edgeId?: string,
): CompileError {
  return { _tag: 'CompileError', type, message, nodeId, edgeId };
}

function bfsReachable(startId: string, edgeMap: Map<string, RuleEdge[]>): Set<string> {
  const visited = new Set<string>([startId]);
  const queue = [startId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const e of edgeMap.get(cur) ?? []) {
      if (!visited.has(e.target)) {
        visited.add(e.target);
        queue.push(e.target);
      }
    }
  }
  return visited;
}

/** Collect all node ids that participate in at least one cycle (DFS back-edge). */
function collectCyclicNodes(
  reachable: Set<string>,
  edgeMap: Map<string, RuleEdge[]>,
): Set<string> {
  const color = new Map<string, 'white' | 'gray' | 'black'>();
  const inCycle = new Set<string>();

  for (const id of reachable) color.set(id, 'white');

  function dfs(id: string): void {
    color.set(id, 'gray');
    for (const e of edgeMap.get(id) ?? []) {
      const tgt = e.target;
      if (color.get(tgt) === 'gray') {
        // back-edge — trace the cycle path in the gray stack
        inCycle.add(tgt);
        inCycle.add(id);
        // mark all gray ancestors that lead to tgt
        // (simple approximation sufficient for our validation)
      } else if (color.get(tgt) === 'white') {
        dfs(tgt);
      }
    }
    color.set(id, 'black');
  }

  for (const id of reachable) {
    if (color.get(id) === 'white') dfs(id);
  }

  // Second pass: for each back-edge target that is in a cycle, trace
  // forward from it until we hit it again to include all cycle members.
  function traceCycle(startId: string): void {
    const visited = new Set<string>();
    const stack = [startId];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (visited.has(cur)) continue;
      visited.add(cur);
      for (const e of edgeMap.get(cur) ?? []) {
        if (inCycle.has(e.target) || e.target === startId) {
          inCycle.add(cur);
        }
        if (!visited.has(e.target) && inCycle.has(e.target)) {
          stack.push(e.target);
        }
      }
    }
  }

  for (const id of [...inCycle]) traceCycle(id);
  return inCycle;
}

/** Check if any cycle has no round-advancing node (prompt_phase/vote_tally with advancesRound). */
function findNonAdvancingCycle(
  reachable: Set<string>,
  nodeMap: Map<string, RuleNode>,
  edgeMap: Map<string, RuleEdge[]>,
): string | null {
  // Tarjan SCC
  let index = 0;
  const indexMap = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Map<string, boolean>();
  const stack: string[] = [];
  const sccs: string[][] = [];

  function strongConnect(v: string): void {
    indexMap.set(v, index);
    lowlink.set(v, index);
    index++;
    stack.push(v);
    onStack.set(v, true);

    for (const e of edgeMap.get(v) ?? []) {
      const w = e.target;
      if (!reachable.has(w)) continue;
      if (!indexMap.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.get(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indexMap.get(w)!));
      }
    }

    if (lowlink.get(v) === indexMap.get(v)) {
      const scc: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.set(w, false);
        scc.push(w);
      } while (w !== v);
      sccs.push(scc);
    }
  }

  for (const id of reachable) {
    if (!indexMap.has(id)) strongConnect(id);
  }

  // Check each SCC with >1 node (or a self-loop) for round advancement
  for (const scc of sccs) {
    // Determine if this SCC is a real cycle (> 1 node, or single node with self-loop)
    const isRealCycle =
      scc.length > 1 ||
      (scc.length === 1 &&
        (edgeMap.get(scc[0]!) ?? []).some((e) => e.target === scc[0]));

    if (!isRealCycle) continue;

    const hasAdvancing = scc.some((id) => {
      const node = nodeMap.get(id);
      if (!node) return false;
      return (
        (node.type === 'prompt_phase' || node.type === 'vote_tally') &&
        node.advancesRound === true
      );
    });

    if (!hasAdvancing) {
      return scc[0] ?? null;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// compileGraph — full validated compile
// ---------------------------------------------------------------------------

export function compileGraph(graph: RuleGraph): CompiledMachine | CompileError {
  const nodeMap = new Map<string, RuleNode>(graph.nodes.map((n) => [n.id, n]));
  const edgeMap = new Map<string, RuleEdge[]>();
  for (const n of graph.nodes) edgeMap.set(n.id, []);
  for (const e of graph.edges) {
    (edgeMap.get(e.source) ?? []).push(e);
  }

  // 1. Exactly one ritual_start with 0 incoming edges
  const starts = graph.nodes.filter((n) => n.type === 'ritual_start');
  if (starts.length === 0) {
    return makeError('missing_start', 'Graph has no ritual_start node');
  }
  if (starts.length > 1) {
    return makeError(
      'multiple_starts',
      `Graph has ${starts.length} ritual_start nodes; exactly 1 required`,
      starts[1]!.id,
    );
  }
  const startNode = starts[0]!;
  const incomingToStart = graph.edges.filter((e) => e.target === startNode.id);
  if (incomingToStart.length > 0) {
    return makeError(
      'missing_start',
      `ritual_start node '${startNode.id}' has ${incomingToStart.length} incoming edge(s); must have 0`,
      startNode.id,
    );
  }

  // 2. BFS reachability — ≥1 verdict_end reachable, every reachable verdict_end has 0 outgoing
  const reachable = bfsReachable(startNode.id, edgeMap);
  const reachableEnds = graph.nodes.filter(
    (n) => n.type === 'verdict_end' && reachable.has(n.id),
  );
  if (reachableEnds.length === 0) {
    return makeError(
      'unreachable_end',
      'No verdict_end node is reachable from ritual_start',
    );
  }
  for (const end of reachableEnds) {
    const outgoing = edgeMap.get(end.id) ?? [];
    if (outgoing.length > 0) {
      return makeError(
        'unreachable_end',
        `verdict_end node '${end.id}' has ${outgoing.length} outgoing edge(s); must have 0`,
        end.id,
      );
    }
  }

  // 3. Edge completeness per reachable node type
  for (const id of reachable) {
    const node = nodeMap.get(id)!;
    const out = edgeMap.get(id) ?? [];

    if (node.type === 'curse_gate') {
      const passEdges = out.filter((e) => e.label === 'pass');
      const failEdges = out.filter((e) => e.label === 'fail');
      if (passEdges.length !== 1 || failEdges.length !== 1) {
        return makeError(
          'incomplete_curse_gate',
          `curse_gate '${id}' must have exactly 1 'pass' and 1 'fail' outgoing edge ` +
            `(found ${passEdges.length} pass, ${failEdges.length} fail)`,
          id,
        );
      }
    } else if (
      node.type === 'ritual_start' ||
      node.type === 'role_deal' ||
      node.type === 'prompt_phase' ||
      node.type === 'vote_tally'
    ) {
      if (out.length !== 1) {
        return makeError(
          'incomplete_curse_gate',
          `Node '${id}' (${node.type}) must have exactly 1 outgoing edge (found ${out.length})`,
          id,
        );
      }
    }
    // verdict_end: 0 outgoing already checked above
  }

  // 4. Cycle check — every cycle must contain a round-advancing node
  const badCycleNodeId = findNonAdvancingCycle(reachable, nodeMap, edgeMap);
  if (badCycleNodeId !== null) {
    return makeError(
      'non_advancing_cycle',
      `Graph contains a cycle with no round-advancing node (found near '${badCycleNodeId}'). ` +
        'Add a prompt_phase or vote_tally with advancesRound:true inside the cycle.',
      badCycleNodeId,
    );
  }

  return _buildMachine(graph, nodeMap, edgeMap, reachable);
}

// ---------------------------------------------------------------------------
// buildUncheckedMachine — skips cycle check; used by verifier for PBT on
// deliberately-broken graphs so fast-check can shrink counterexamples.
// ---------------------------------------------------------------------------

export function buildUncheckedMachine(graph: RuleGraph): CompiledMachine | null {
  const nodeMap = new Map<string, RuleNode>(graph.nodes.map((n) => [n.id, n]));
  const edgeMap = new Map<string, RuleEdge[]>();
  for (const n of graph.nodes) edgeMap.set(n.id, []);
  for (const e of graph.edges) {
    (edgeMap.get(e.source) ?? []).push(e);
  }

  const starts = graph.nodes.filter((n) => n.type === 'ritual_start');
  if (starts.length !== 1) return null;
  const startNode = starts[0]!;
  if (graph.edges.filter((e) => e.target === startNode.id).length > 0) return null;

  const reachable = bfsReachable(startNode.id, edgeMap);
  const reachableEnds = graph.nodes.filter(
    (n) => n.type === 'verdict_end' && reachable.has(n.id),
  );
  if (reachableEnds.length === 0) return null;

  // Validate curse_gate edges (we still need them for deterministic traversal)
  for (const id of reachable) {
    const node = nodeMap.get(id)!;
    const out = edgeMap.get(id) ?? [];
    if (node.type === 'curse_gate') {
      const passEdges = out.filter((e) => e.label === 'pass');
      const failEdges = out.filter((e) => e.label === 'fail');
      if (passEdges.length !== 1 || failEdges.length !== 1) return null;
    } else if (
      node.type === 'ritual_start' ||
      node.type === 'role_deal' ||
      node.type === 'prompt_phase' ||
      node.type === 'vote_tally'
    ) {
      if (out.length !== 1) return null;
    }
  }

  return _buildMachine(graph, nodeMap, edgeMap, reachable);
}

function _buildMachine(
  graph: RuleGraph,
  nodeMap: Map<string, RuleNode>,
  edgeMap: Map<string, RuleEdge[]>,
  reachable: Set<string>,
): CompiledMachine {
  const cyclicNodes = collectCyclicNodes(reachable, edgeMap);
  const roundAdvancingNodes = new Set<string>();
  for (const id of cyclicNodes) {
    const n = nodeMap.get(id);
    if (n && (n.type === 'prompt_phase' || n.type === 'vote_tally') && n.advancesRound) {
      roundAdvancingNodes.add(id);
    }
  }

  const endNodeIds = new Set<string>(
    graph.nodes.filter((n) => n.type === 'verdict_end' && reachable.has(n.id)).map((n) => n.id),
  );

  // Freeze the edgeMap values
  const frozenEdgeMap = new Map<string, readonly RuleEdge[]>();
  for (const [k, v] of edgeMap) frozenEdgeMap.set(k, Object.freeze([...v]));

  return {
    graph,
    nodeMap: new Map(nodeMap),
    edgeMap: frozenEdgeMap,
    startNodeId: graph.nodes.find((n) => n.type === 'ritual_start')!.id,
    endNodeIds,
    reachableNodeIds: new Set(reachable),
    cycleMetadata: {
      hasCycles: cyclicNodes.size > 0,
      roundAdvancingNodes,
    },
  };
}
