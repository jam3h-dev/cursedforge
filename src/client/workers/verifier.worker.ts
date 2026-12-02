/**
 * src/client/workers/verifier.worker.ts  (Task 24)
 * Web Worker that runs verifyRuleGraph() off the main thread.
 *
 * Message in:  { id: number; graph: RuleGraph; numRuns?: number }
 * Message out: { id: number; report: SerializableVerificationReport }
 *
 * Wall-clock timing is measured HERE in the worker wrapper so src/engine/
 * stays pure (no Date.now() / performance.now() inside verifyRuleGraph).
 *
 * compileResult is converted to a plain serializable summary before postMessage
 * so no ReadonlyMap / ReadonlySet crosses the structured-clone boundary.
 */

import { verifyRuleGraph, type VerificationReport } from '../../engine/index.js';
import { isCompileError } from '../../engine/compiler.js';
import type { RuleGraph } from '../../shared/index.js';

// ---------------------------------------------------------------------------
// Serializable shapes (strip ReadonlyMap/Set from CompiledMachine)
// ---------------------------------------------------------------------------

interface SerializableCompileOk {
  ok: true;
  startNodeId: string;
  endNodeIds: string[];
  reachableCount: number;
  reachableNodeIds: string[];
}

interface SerializableCompileError {
  ok: false;
  type: string;
  message: string;
  nodeId?: string;
}

export type SerializableCompileResult = SerializableCompileOk | SerializableCompileError;

export interface SerializableVerificationReport {
  compileResult: SerializableCompileResult;
  properties: VerificationReport['properties'];
  overallPassed: boolean;
  durationMs: number;
}

// ---------------------------------------------------------------------------
// Message handler
// ---------------------------------------------------------------------------

self.onmessage = (
  ev: MessageEvent<{ id: number; graph: RuleGraph; numRuns?: number }>,
) => {
  const { id, graph, numRuns } = ev.data;

  const t0 = performance.now();
  const report = verifyRuleGraph(graph, { numRuns: numRuns ?? 150 });
  const durationMs = performance.now() - t0;

  const compileResult: SerializableCompileResult = isCompileError(report.compileResult)
    ? {
        ok: false,
        type: report.compileResult.type,
        message: report.compileResult.message,
        nodeId: report.compileResult.nodeId,
      }
      : {
          ok: true,
          startNodeId: report.compileResult.startNodeId,
          endNodeIds: [...report.compileResult.endNodeIds],
          reachableCount: report.compileResult.reachableNodeIds.size,
          reachableNodeIds: [...report.compileResult.reachableNodeIds],
        };

  const serializable: SerializableVerificationReport = {
    compileResult,
    properties: report.properties,
    overallPassed: report.overallPassed,
    durationMs: Math.round(durationMs),
  };

  self.postMessage({ id, report: serializable });
};
