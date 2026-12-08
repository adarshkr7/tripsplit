'use client';

import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import { formatMinorToCurrency } from '@/lib/finance/splitter';
import type {
  BilateralDebtEdge,
  MemberBalance,
  TransferInstruction,
} from '@/lib/finance/types';

interface DebtSimplificationGraphProps {
  balances: MemberBalance[];
  bilateralEdges: BilateralDebtEdge[];
  transfers: TransferInstruction[];
  kActiveMembers: number;
  kSubgroups: number;
  currency: string;
}

interface PositionedNode {
  memberId: string;
  label: string;
  netMinor: number;
  x: number;
  y: number;
}

function layoutCircularNodes(balances: MemberBalance[], width: number, height: number): PositionedNode[] {
  const cx = width / 2;
  const cy = height / 2;
  const rx = Math.min(width, height) * 0.34;
  const ry = Math.min(width, height) * 0.33;
  const n = Math.max(1, balances.length);

  return balances.map((b, idx) => {
    const angle = (2 * Math.PI * idx) / n - Math.PI / 2;
    return {
      memberId: b.memberId,
      label: b.displayName,
      netMinor: b.netMinor,
      x: cx + rx * Math.cos(angle),
      y: cy + ry * Math.sin(angle),
    };
  });
}

function computeCurvedEdgePath(
  from: PositionedNode,
  to: PositionedNode,
  curveSign = 1
): { path: string; labelX: number; labelY: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy) || 1;
  const nx = -dy / dist;
  const ny = dx / dist;

  // Trim endpoints by node radius (22px)
  const r = 24;
  const sx = from.x + (dx / dist) * r;
  const sy = from.y + (dy / dist) * r;
  const ex = to.x - (dx / dist) * (r + 4);
  const ey = to.y - (dy / dist) * (r + 4);

  const offset = Math.min(28, dist * 0.16) * curveSign;
  const cx = (sx + ex) / 2 + nx * offset;
  const cy = (sy + ey) / 2 + ny * offset;

  // Quadratic Bezier midpoint t=0.5
  const lx = 0.25 * sx + 0.5 * cx + 0.25 * ex;
  const ly = 0.25 * sy + 0.5 * cy + 0.25 * ey;

  return {
    path: `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`,
    labelX: lx,
    labelY: ly,
  };
}

export function DebtSimplificationGraph({
  balances,
  bilateralEdges,
  transfers,
  kActiveMembers,
  kSubgroups,
  currency,
}: DebtSimplificationGraphProps) {
  const [hoveredMemberId, setHoveredMemberId] = useState<string | null>(null);

  const W = 380;
  const H = 270;
  const nodes = layoutCircularNodes(balances, W, H);
  const nodeMap = new Map(nodes.map((n) => [n.memberId, n]));
  const hasCycles = bilateralEdges.some((e) => e.inCycle);
  const eliminated = Math.max(0, bilateralEdges.length - transfers.length);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 text-base font-bold text-slate-900 dark:text-slate-100">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            Before vs. After Debt Simplification Graph
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Hover or focus any member node to trace their obligations across both graphs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
          <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
            k={kActiveMembers} active • K={kSubgroups} subgroups → {transfers.length} transfers (k−K)
          </span>
          {eliminated > 0 && (
            <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
              {eliminated} transfer{eliminated === 1 ? '' : 's'} eliminated
            </span>
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {/* Left: Outstanding Bilateral Debts */}
        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="mb-1 flex items-center justify-between px-1">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
              Before: Bilateral Debts ({bilateralEdges.length})
            </h3>
            {hasCycles && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                Cycle Detected
              </span>
            )}
          </div>

          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-64 w-full"
            role="img"
            aria-label="Outstanding bilateral debts before simplification"
          >
            <defs>
              <marker id="arrow-slate" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
                <path d="M0,0 L0,6 L7,3 z" fill="#64748b" />
              </marker>
              <marker id="arrow-amber" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
                <path d="M0,0 L0,6 L7,3 z" fill="#d97706" />
              </marker>
            </defs>

            {bilateralEdges.map((edge, idx) => {
              const from = nodeMap.get(edge.fromMemberId);
              const to = nodeMap.get(edge.toMemberId);
              if (!from || !to) return null;
              const isHighlighted =
                !hoveredMemberId ||
                hoveredMemberId === edge.fromMemberId ||
                hoveredMemberId === edge.toMemberId;
              const { path, labelX, labelY } = computeCurvedEdgePath(
                from,
                to,
                idx % 2 === 0 ? 1 : -1
              );

              return (
                <g key={`${edge.fromMemberId}-${edge.toMemberId}`} opacity={isHighlighted ? 1 : 0.2}>
                  <path
                    d={path}
                    fill="none"
                    stroke={edge.inCycle ? '#d97706' : '#64748b'}
                    strokeWidth={isHighlighted ? 2.2 : 1.5}
                    strokeDasharray={edge.inCycle ? '5 4' : undefined}
                    markerEnd={edge.inCycle ? 'url(#arrow-amber)' : 'url(#arrow-slate)'}
                  />
                  <rect
                    x={labelX - 28}
                    y={labelY - 9}
                    width={56}
                    height={16}
                    rx={6}
                    fill="#ffffff"
                    stroke={edge.inCycle ? '#fcd34d' : '#cbd5e1'}
                  />
                  <text
                    x={labelX}
                    y={labelY + 2.5}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="700"
                    fill={edge.inCycle ? '#b45309' : '#334155'}
                  >
                    {formatMinorToCurrency(edge.amountMinor, currency)}
                  </text>
                </g>
              );
            })}

            {nodes.map((node) => {
              const active = hoveredMemberId === node.memberId;
              const fill =
                node.netMinor > 0 ? '#ecfdf5' : node.netMinor < 0 ? '#fff1f2' : '#f1f5f9';
              const stroke =
                active
                  ? '#4f46e5'
                  : node.netMinor > 0
                  ? '#10b981'
                  : node.netMinor < 0
                  ? '#f43f5e'
                  : '#94a3b8';

              return (
                <g
                  key={node.memberId}
                  tabIndex={0}
                  onMouseEnter={() => setHoveredMemberId(node.memberId)}
                  onMouseLeave={() => setHoveredMemberId(null)}
                  onFocus={() => setHoveredMemberId(node.memberId)}
                  onBlur={() => setHoveredMemberId(null)}
                  className="cursor-pointer outline-none"
                >
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r={21}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={active ? 3 : 2}
                  />
                  <text
                    x={node.x}
                    y={node.y + 3}
                    textAnchor="middle"
                    fontSize="10.5"
                    fontWeight="700"
                    fill="#0f172a"
                  >
                    {node.label.slice(0, 7)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Right: Exact DP Optimal Plan */}
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-3 dark:border-indigo-900 dark:bg-indigo-950/30">
          <div className="mb-1 flex items-center justify-between px-1">
            <h3 className="text-xs font-bold uppercase tracking-wide text-indigo-800 dark:text-indigo-300">
              After: Exact DP Plan ({transfers.length})
            </h3>
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
              Cycle-Free Minimum
            </span>
          </div>

          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-64 w-full"
            role="img"
            aria-label="Minimized settlement transfers after Exact DP simplification"
          >
            <defs>
              <marker id="arrow-indigo" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
                <path d="M0,0 L0,6 L7,3 z" fill="#4f46e5" />
              </marker>
            </defs>

            {transfers.map((t) => {
              const from = nodeMap.get(t.fromMemberId);
              const to = nodeMap.get(t.toMemberId);
              if (!from || !to) return null;
              const isHighlighted =
                !hoveredMemberId ||
                hoveredMemberId === t.fromMemberId ||
                hoveredMemberId === t.toMemberId;
              const { path, labelX, labelY } = computeCurvedEdgePath(from, to, 1);

              return (
                <g key={`${t.fromMemberId}-${t.toMemberId}`} opacity={isHighlighted ? 1 : 0.2}>
                  <path
                    d={path}
                    fill="none"
                    stroke="#4f46e5"
                    strokeWidth={isHighlighted ? 2.5 : 1.75}
                    markerEnd="url(#arrow-indigo)"
                  />
                  <rect
                    x={labelX - 30}
                    y={labelY - 9}
                    width={60}
                    height={16}
                    rx={6}
                    fill="#ffffff"
                    stroke="#a5b4fc"
                  />
                  <text
                    x={labelX}
                    y={labelY + 2.5}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="700"
                    fill="#3730a3"
                  >
                    {formatMinorToCurrency(t.amountMinor, currency)}
                  </text>
                </g>
              );
            })}

            {nodes.map((node) => {
              const active = hoveredMemberId === node.memberId;
              const fill =
                node.netMinor > 0 ? '#ecfdf5' : node.netMinor < 0 ? '#fff1f2' : '#f1f5f9';
              const stroke =
                active
                  ? '#4f46e5'
                  : node.netMinor > 0
                  ? '#10b981'
                  : node.netMinor < 0
                  ? '#f43f5e'
                  : '#94a3b8';

              return (
                <g
                  key={node.memberId}
                  tabIndex={0}
                  onMouseEnter={() => setHoveredMemberId(node.memberId)}
                  onMouseLeave={() => setHoveredMemberId(null)}
                  onFocus={() => setHoveredMemberId(node.memberId)}
                  onBlur={() => setHoveredMemberId(null)}
                  className="cursor-pointer outline-none"
                >
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r={21}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={active ? 3 : 2}
                  />
                  <text
                    x={node.x}
                    y={node.y + 3}
                    textAnchor="middle"
                    fontSize="10.5"
                    fontWeight="700"
                    fill="#0f172a"
                  >
                    {node.label.slice(0, 7)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border-2 border-emerald-500 bg-emerald-50" />
          Creditor (owed money)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border-2 border-rose-500 bg-rose-50" />
          Debtor (owes money)
        </span>
        {hasCycles && (
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-b-2 border-dashed border-amber-600" />
            Cyclic debt collapsed by solver
          </span>
        )}
      </div>
    </section>
  );
}
