/**
 * src/client/components/MiniLiveGraph.tsx
 * Live Execution Mirror — Compact collapsible brass-framed schematic inside the
 * Séance Room's Private Sanctum column.
 *
 * - When `graph` (`initialGraph`) is available (Solo Play & Host Room): renders
 *   the verified RuleGraph nodes & directed edges in miniature SVG form and
 *   lights up `currentNodeId` live as the Durable Object advances phases.
 * - When `graph` is `undefined` (4-letter room-code joiners): gracefully falls
 *   back to an Active Ritual Node Beacon without assuming `snapshot.graph` exists.
 */

import { useState, useMemo } from 'react';
import { Activity, ChevronDown, ChevronUp } from 'lucide-react';
import type { RuleGraph } from '../../shared/index.js';
import { cleanRitualLabel, getNodeVisualMeta } from '../utils/ritualUI.js';

interface MiniLiveGraphProps {
  graph?: RuleGraph;
  currentNodeId: string;
  currentNodeLabel: string;
  currentNodeType: string;
  round: number;
  stepCount: number;
  phase: 'lobby' | 'active' | 'finished';
}

export function MiniLiveGraph({
  graph,
  currentNodeId,
  currentNodeLabel,
  currentNodeType,
  round,
  stepCount,
  phase,
}: MiniLiveGraphProps) {
  const [open, setOpen] = useState(true);

  const activeMeta = getNodeVisualMeta(currentNodeType);
  const ActiveIcon = activeMeta.Icon;
  const isDangerNode = currentNodeType === 'curse_gate' || currentNodeType === 'vote_tally';
  const beaconColor =
    phase === 'lobby'
      ? '#c8a253'
      : isDangerNode
        ? '#e11d48'
        : currentNodeType === 'verdict_end' || currentNodeType === 'ritual_start'
          ? '#34d399'
          : '#c8a253';

  const layout = useMemo(() => {
    if (!graph || graph.nodes.length === 0) return null;

    const NODE_W = 150;
    const NODE_H = 52;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const n of graph.nodes) {
      minX = Math.min(minX, n.position.x);
      minY = Math.min(minY, n.position.y);
      maxX = Math.max(maxX, n.position.x + NODE_W);
      maxY = Math.max(maxY, n.position.y + NODE_H);
    }

    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);
    const VIEW_W = 280;
    const VIEW_H = 124;
    const PAD_X = 22;
    const PAD_Y = 20;

    const mapPoint = (x: number, y: number) => ({
      x: PAD_X + ((x - minX) / spanX) * (VIEW_W - PAD_X * 2),
      y: PAD_Y + ((y - minY) / spanY) * (VIEW_H - PAD_Y * 2),
    });

    const nodes = graph.nodes.map((n) => {
      const center = mapPoint(n.position.x + NODE_W * 0.5, n.position.y + NODE_H * 0.5);
      return {
        id: n.id,
        type: n.type,
        label: cleanRitualLabel(n.label),
        cx: center.x,
        cy: center.y,
        accent: getNodeVisualMeta(n.type).accent,
      };
    });

    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const edges = graph.edges
      .map((e) => {
        const s = nodeMap.get(e.source);
        const t = nodeMap.get(e.target);
        if (!s || !t) return null;
        const isBackLoop = t.cx < s.cx - 4;
        const cxMid = (s.cx + t.cx) * 0.5;
        const cyArc = isBackLoop ? Math.max(s.cy, t.cy) + 22 : (s.cy + t.cy) * 0.5;
        const d = isBackLoop
          ? `M ${s.cx} ${s.cy} Q ${cxMid} ${cyArc} ${t.cx} ${t.cy}`
          : `M ${s.cx} ${s.cy} L ${t.cx} ${t.cy}`;
        return {
          id: e.id,
          source: e.source,
          target: e.target,
          label: e.label,
          d,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return { VIEW_W, VIEW_H, nodes, edges };
  }, [graph]);

  return (
    <section
      aria-label="Live Rule-Graph Execution Mirror"
      className="brass-corners rounded-lg bg-[#0b0a0e]/85 border border-[rgba(200,162,83,0.3)] overflow-hidden"
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 bg-[#141219]/90 border-b border-[rgba(200,162,83,0.18)] text-left hover:bg-[#1b1822] transition-colors"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <Activity size={12} style={{ color: beaconColor }} className="shrink-0" />
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#f3ead8] truncate">
            LIVE RULE-GRAPH · {phase === 'lobby' ? 'STANDBY' : phase === 'finished' ? 'HALTED' : 'EXECUTING'}
          </span>
        </div>
        <span className="text-[#a8a093] shrink-0">
          {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </span>
      </button>

      {open && (
        <div className="p-3 space-y-2.5">
          {layout ? (
            <div className="rounded bg-[#141219]/90 border border-[rgba(200,162,83,0.18)] p-1.5">
              <svg
                viewBox={`0 0 ${layout.VIEW_W} ${layout.VIEW_H}`}
                className="w-full h-28 block overflow-visible"
                role="img"
                aria-label={`Live schematic for ${graph?.name ?? 'RuleGraph'}`}
              >
                {/* Directed schematic edges */}
                {layout.edges.map((e) => {
                  const isActiveOutgoing = e.source === currentNodeId && phase !== 'lobby';
                  const stroke =
                    e.label === 'fail'
                      ? '#e11d48'
                      : e.label === 'pass'
                        ? '#34d399'
                        : isActiveOutgoing
                          ? '#dfc079'
                          : 'rgba(200, 162, 83, 0.36)';
                  return (
                    <path
                      key={e.id}
                      d={e.d}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={isActiveOutgoing ? 2 : 1.25}
                      strokeDasharray={e.label === 'fail' ? '4 3' : undefined}
                      opacity={isActiveOutgoing ? 0.95 : 0.65}
                    />
                  );
                })}

                {/* Miniature RuleGraph nodes */}
                {layout.nodes.map((n) => {
                  const isActive =
                    phase === 'lobby' ? n.type === 'ritual_start' : n.id === currentNodeId;
                  return (
                    <g key={n.id} data-node-id={n.id} data-active={isActive ? 'true' : 'false'}>
                      {isActive && (
                        <>
                          <circle
                            cx={n.cx}
                            cy={n.cy}
                            r={14}
                            fill="none"
                            stroke={beaconColor}
                            strokeWidth={1.5}
                            opacity={0.35}
                            className="spectral-orb-ping"
                          />
                          <circle
                            cx={n.cx}
                            cy={n.cy}
                            r={10}
                            fill={beaconColor}
                            opacity={0.22}
                          />
                        </>
                      )}
                      <rect
                        x={n.cx - 11}
                        y={n.cy - 7}
                        width={22}
                        height={14}
                        rx={3.5}
                        fill={isActive ? '#1b1822' : '#0b0a0e'}
                        stroke={isActive ? beaconColor : n.accent}
                        strokeWidth={isActive ? 2 : 1.1}
                      />
                      <circle
                        cx={n.cx}
                        cy={n.cy}
                        r={isActive ? 3.2 : 2.1}
                        fill={isActive ? beaconColor : n.accent}
                      />
                    </g>
                  );
                })}
              </svg>
            </div>
          ) : null}

          {/* Active Node Beacon Bar (serves both schematic footer & 4-letter join fallback) */}
          <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded bg-[#141219] border border-[rgba(200,162,83,0.22)]">
            <div className="flex items-center gap-2 min-w-0">
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                <span
                  className="spectral-orb-ping absolute inline-flex h-full w-full rounded-full"
                  style={{ backgroundColor: beaconColor }}
                />
                <span
                  className="relative inline-flex rounded-full h-2.5 w-2.5"
                  style={{ backgroundColor: beaconColor }}
                />
              </span>
              <ActiveIcon size={13} style={{ color: activeMeta.accent }} className="shrink-0" />
              <div className="min-w-0">
                <div className="text-[11px] font-display font-semibold text-[#f3ead8] leading-tight truncate">
                  {phase === 'lobby'
                    ? 'Awaiting Ritual Start'
                    : cleanRitualLabel(currentNodeLabel) || currentNodeType}
                </div>
                <div className="text-[10px] font-mono text-[#a8a093] leading-tight">
                  {currentNodeType} · r{round} · step #{stepCount}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
