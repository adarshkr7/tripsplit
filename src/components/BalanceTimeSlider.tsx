'use client';

import { ChevronRight, Clock, Info, Plus } from 'lucide-react';
import { MemberAvatar } from '@/components/ui/Primitives';
import type { TimelineTickSnapshot } from '@/lib/finance/analytics';
import { formatMinorToCurrency } from '@/lib/finance/splitter';
import type { MemberBalance } from '@/lib/finance/types';

interface BalanceTimeSliderProps {
  currency: string;
  tripStatus: 'active' | 'closed';
  timeline: TimelineTickSnapshot[];
  activeTickIndex: number;
  displayedBalances: MemberBalance[];
  totalTripSpendMinor: number;
  onSelectTick: (tickIndex: number) => void;
  onAddExpense: () => void;
  onOpenAudit: (memberId: string) => void;
}

export function BalanceTimeSlider({
  currency,
  tripStatus,
  timeline,
  activeTickIndex,
  displayedBalances,
  totalTripSpendMinor,
  onSelectTick,
  onAddExpense,
  onOpenAudit,
}: BalanceTimeSliderProps) {
  const activeSnapshot = timeline[activeTickIndex];

  return (
    <section className="min-w-0 rounded-[24px] bg-[#7B7FF6] p-4 text-[#141416] sm:rounded-[28px] sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold uppercase text-[#141416]">
            LIVE RUNNING BALANCES
          </h2>
          <p className="font-mono-tech text-[11px] font-medium text-[#141416]">
            Tap any member to inspect their audit breakdown or slide across days
          </p>
        </div>
        {tripStatus === 'active' && (
          <button
            type="button"
            onClick={onAddExpense}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#FA6754] px-4 py-2 font-display text-xs font-bold uppercase text-[#141416] transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#141416]"
          >
            <Plus className="h-4 w-4 stroke-[2.5]" />
            Add Expense
          </button>
        )}
      </div>

      {timeline.length > 1 && (
        <div className="mt-4 rounded-[22px] bg-[#161618] p-3.5 text-white">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5 font-mono-tech font-semibold text-white">
              <Clock className="h-3.5 w-3.5 text-[#BCEBF3]" />
              <span>
                {activeSnapshot?.label} ({activeSnapshot?.subLabel})
              </span>
              <span
                title="Effective Financial History: expenses dated on or before the selected day (with approved reconciliation adjustments) plus settlements paid by that date."
                className="cursor-help text-[#BCEBF3]"
              >
                <Info className="h-3.5 w-3.5" />
              </span>
            </div>

            <span className="rounded-full bg-[#2C2C30] px-3 py-1 font-mono-tech text-[11px] font-bold text-[#BCEBF3]">
              Spend:{' '}
              {formatMinorToCurrency(activeSnapshot?.totalSpendMinor ?? totalTripSpendMinor, currency)}
            </span>
          </div>

          <input
            type="range"
            aria-label="Effective balance time slider"
            min={0}
            max={timeline.length - 1}
            step={1}
            value={activeTickIndex}
            onChange={(e) => onSelectTick(Number(e.target.value))}
            className="mt-3 h-2 w-full cursor-pointer accent-[#FA6754]"
          />

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {timeline.map((tick) => {
              const hasMilestone = tick.milestones.length > 0;
              const active = tick.tickIndex === activeTickIndex;
              return (
                <button
                  key={tick.key}
                  type="button"
                  onClick={() => onSelectTick(tick.tickIndex)}
                  className={`rounded-full px-2.5 py-1 font-mono-tech text-[10px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3] ${
                    active
                      ? 'bg-[#BCEBF3] text-[#141416]'
                      : hasMilestone
                      ? 'bg-[#FCD866] text-[#141416]'
                      : 'bg-[#2C2C30] text-white hover:bg-[#3A3A40]'
                  }`}
                >
                  {tick.label}
                  {hasMilestone ? ` — ${tick.milestones.join(', ')}` : ''}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {displayedBalances.map((b, idx) => {
          const positive = b.netMinor > 0;
          const negative = b.netMinor < 0;
          return (
            <button
              key={b.memberId}
              type="button"
              onClick={() => onOpenAudit(b.memberId)}
              className="flex items-center justify-between rounded-[20px] bg-[#222225] p-3.5 text-left text-white transition hover:bg-[#2C2C30] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <MemberAvatar name={b.displayName} index={idx} size="sm" />
                <div className="min-w-0">
                  <p className="truncate font-display text-sm font-bold">{b.displayName}</p>
                  <p className="font-mono-tech text-[10px] text-[#A8A8B3]">
                    Paid {formatMinorToCurrency(b.paidMinor, currency)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <span
                  className={`font-mono-tech text-xs font-bold tabular-nums ${
                    positive
                      ? 'text-[#BCEBF3]'
                      : negative
                      ? 'text-[#FA6754]'
                      : 'text-[#A8A8B3]'
                  }`}
                >
                  {positive ? '+' : ''}
                  {formatMinorToCurrency(b.netMinor, currency)}
                </span>
                <ChevronRight className="h-4 w-4 text-[#A8A8B3]" />
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
