'use client';

import { Sparkles, Table2 } from 'lucide-react';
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

function layoutCircularNodes(
  balances: MemberBalance[],
  width: number,
  height: number
): PositionedNode[] {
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

  const r = 24;
  const sx = from.x + (dx / dist) * r;
  const sy = from.y + (dy / dist) * r;
  const ex = to.x - (dx / dist) * (r + 4);
  const ey = to.y - (dy / dist) * (r + 4);

  const offset = Math.min(28, dist * 0.16) * curveSign;
  const cx = (sx + ex) / 2 + nx * offset;
  const cy = (sy + ey) / 2 + ny * offset;

  const lx = 0.25 * sx + 0.5 * cx + 0.25 * ex;
  const ly = 0.25 * sy + 0.5 * cy + 0.25 * ey;

  return {
    path: `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(
      1
    )} ${ey.toFixed(1)}`,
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
  const [tableView, setTableView] = useState(false);

  const W = 380;
  const H = 270;
  const nodes = layoutCircularNodes(balances, W, H);
  const nodeMap = new Map(nodes.map((n) => [n.memberId, n]));
  const hasCycles = bilateralEdges.some((e) => e.inCycle);
  const eliminated = Math.max(0, bilateralEdges.length - transfers.length);

  return (
    <section className="rounded-[28px] border border-white/10 bg-[#222225] p-5 text-white">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-display text-lg font-bold uppercase tracking-[-0.02em]">
            <Sparkles className="h-4 w-4 text-[#BCEBF3]" />
            BEFORE VS. AFTER DEBT SIMPLIFICATION
          </h2>
          <p className="font-mono-tech text-xs text-[#9B9BA3]">
            Hover or focus any member node to trace obligations across both graphs.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tech text-[11px] font-semibold">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-[#BCEBF3] px-3 py-1 text-[#141416]">
              {kActiveMembers} active, {kSubgroups} subgroups → {transfers.length} transfers (k−K)
            </span>
            {eliminated > 0 && (
              <span className="rounded-full bg-[#C6D3C9] px-3 py-1 text-[#141416]">
                {eliminated} transfer{eliminated === 1 ? '' : 's'} eliminated
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setTableView((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#2C2C30] px-3 py-1.5 font-mono-tech text-[11px] font-semibold text-[#BCEBF3] transition hover:bg-white hover:text-[#141416] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3]"
          >
            <Table2 className="h-3.5 w-3.5" />
            {tableView ? 'Show Graph' : 'Show as Table'}
          </button>
        </div>
      </div>

      {tableView ? (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="rounded-[24px] border border-white/10 bg-[#161618] p-4">
            <h3 className="font-display text-xs font-bold uppercase tracking-wider text-white">
              BEFORE: BILATERAL DEBTS ({bilateralEdges.length})
            </h3>
            <table className="mt-2.5 w-full text-left font-mono-tech text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[#A8A8B3]">
                  <th className="py-1.5">From</th>
                  <th className="py-1.5">To</th>
                  <th className="py-1.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {bilateralEdges.map((edge) => (
                  <tr key={`${edge.fromMemberId}-${edge.toMemberId}`}>
                    <td className="py-1.5 text-white">{edge.fromName}</td>
                    <td className="py-1.5 text-white">{edge.toName}</td>
                    <td className="py-1.5 text-right font-bold text-[#FCD866]">
                      {formatMinorToCurrency(edge.amountMinor, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="rounded-[24px] border border-white/10 bg-[#161618] p-4">
            <h3 className="font-display text-xs font-bold uppercase tracking-wider text-[#BCEBF3]">
              AFTER: EXACT DP PLAN ({transfers.length})
            </h3>
            <table className="mt-2.5 w-full text-left font-mono-tech text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[#A8A8B3]">
                  <th className="py-1.5">From</th>
                  <th className="py-1.5">To</th>
                  <th className="py-1.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {transfers.map((t) => (
                  <tr key={`${t.fromMemberId}-${t.toMemberId}`}>
                    <td className="py-1.5 text-white">{t.fromName}</td>
                    <td className="py-1.5 text-white">{t.toName}</td>
                    <td className="py-1.5 text-right font-bold text-[#BCEBF3]">
                      {formatMinorToCurrency(t.amountMinor, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {/* Left: Outstanding Bilateral Debts (Charcoal Surface) */}
        <div className="rounded-[24px] border border-white/10 bg-[#161618] p-3.5">
          <div className="mb-1.5 flex items-center justify-between px-1">
            <h3 className="font-display text-xs font-bold uppercase tracking-wider text-white/90">
              BEFORE: BILATERAL DEBTS ({bilateralEdges.length})
            </h3>
            {hasCycles && (
              <span className="rounded-full bg-[#FCD866] px-2.5 py-0.5 font-mono-tech text-[10px] font-bold text-[#141416]">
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
            <title>Before: Bilateral Debts ({bilateralEdges.length} edges)</title>
            <desc>
              Directed obligations before subset-sum optimization. Dashed amber edges indicate
              debt cycles across group members.
            </desc>
            <defs>
              <marker id="arrow-muted" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
                <path d="M0,0 L0,6 L7,3 z" fill="#9B9BA3" />
              </marker>
              <marker id="arrow-yellow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
                <path d="M0,0 L0,6 L7,3 z" fill="#FCD866" />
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
                    stroke={edge.inCycle ? '#FCD866' : '#9B9BA3'}
                    strokeWidth={isHighlighted ? 2.2 : 1.5}
                    strokeDasharray={edge.inCycle ? '5 4' : undefined}
                    markerEnd={edge.inCycle ? 'url(#arrow-yellow)' : 'url(#arrow-muted)'}
                  />
                  <rect
                    x={labelX - 28}
                    y={labelY - 9}
                    width={56}
                    height={16}
                    rx={8}
                    fill={edge.inCycle ? '#FCD866' : '#2C2C30'}
                    stroke="#141416"
                    strokeWidth="1"
                  />
                  <text
                    x={labelX}
                    y={labelY + 2.5}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="700"
                    fill={edge.inCycle ? '#141416' : '#FFFFFF'}
                  >
                    {formatMinorToCurrency(edge.amountMinor, currency)}
                  </text>
                </g>
              );
            })}

            {nodes.map((node) => {
              const active = hoveredMemberId === node.memberId;
              const fill =
                node.netMinor > 0 ? '#BCEBF3' : node.netMinor < 0 ? '#FA6754' : '#2C2C30';
              const textColor = node.netMinor === 0 ? '#FFFFFF' : '#141416';
              const stroke = active ? '#FFFFFF' : '#141416';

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
                    r={22}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={active ? 3 : 2}
                  />
                  <text
                    x={node.x}
                    y={node.y + 3.5}
                    textAnchor="middle"
                    fontSize="10.5"
                    fontWeight="700"
                    fill={textColor}
                  >
                    {node.label.slice(0, 7)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Right: Exact DP Optimal Plan (Periwinkle Bento Panel) */}
        <div className="rounded-[24px] bg-[#7B7FF6] p-3.5 text-[#141416]">
          <div className="mb-1.5 flex items-center justify-between px-1">
            <h3 className="font-display text-xs font-bold uppercase tracking-wider text-[#141416]">
              AFTER: EXACT DP PLAN ({transfers.length})
            </h3>
            <span className="rounded-full bg-[#C6D3C9] px-2.5 py-0.5 font-mono-tech text-[10px] font-bold text-[#141416]">
              Cycle-Free Minimum
            </span>
          </div>

          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-64 w-full"
            role="img"
            aria-label="Minimized settlement transfers after Exact DP simplification"
          >
            <title>After: Exact DP Settlement Plan ({transfers.length} transfers)</title>
            <desc>
              Optimal cycle-free transfers computed by Exact Subset-Sum Partition DP maximizing
              independent zero-sum subgroups.
            </desc>
            <defs>
              <marker id="arrow-cyan" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
                <path d="M0,0 L0,6 L7,3 z" fill="#BCEBF3" />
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
                <g key={`${t.fromMemberId}-${t.toMemberId}`} opacity={isHighlighted ? 1 : 0.25}>
                  <path
                    d={path}
                    fill="none"
                    stroke="#BCEBF3"
                    strokeWidth={isHighlighted ? 2.6 : 1.75}
                    markerEnd="url(#arrow-cyan)"
                  />
                  <rect
                    x={labelX - 30}
                    y={labelY - 9}
                    width={60}
                    height={16}
                    rx={8}
                    fill="#141416"
                  />
                  <text
                    x={labelX}
                    y={labelY + 2.5}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="700"
                    fill="#BCEBF3"
                  >
                    {formatMinorToCurrency(t.amountMinor, currency)}
                  </text>
                </g>
              );
            })}

            {nodes.map((node) => {
              const active = hoveredMemberId === node.memberId;
              const fill =
                node.netMinor > 0 ? '#BCEBF3' : node.netMinor < 0 ? '#FA6754' : '#FFFFFF';
              const stroke = active ? '#FFFFFF' : '#141416';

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
                    r={22}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={active ? 3 : 2}
                  />
                  <text
                    x={node.x}
                    y={node.y + 3.5}
                    textAnchor="middle"
                    fontSize="10.5"
                    fontWeight="700"
                    fill="#141416"
                  >
                    {node.label.slice(0, 7)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-4 font-mono-tech text-[11px] text-[#A8A8B3]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full bg-[#BCEBF3]" />
          Creditor (owed money)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full bg-[#FA6754]" />
          Debtor (owes money)
        </span>
        {hasCycles && (
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-b-2 border-dashed border-[#FCD866]" />
            Cyclic debt collapsed by solver
          </span>
        )}
      </div>
        </>
      )}
    </section>
  );
}
