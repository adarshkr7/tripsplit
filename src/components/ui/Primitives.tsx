'use client';

import { ArrowLeft, ArrowUpRight, ChevronDown, Palette } from 'lucide-react';
import type { ReactNode } from 'react';

export function ActionCircleButton({
  onClick,
  ariaLabel,
  variant = 'white',
  className = '',
}: {
  onClick?: () => void;
  ariaLabel: string;
  variant?: 'white' | 'dark';
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3] ${
        variant === 'dark'
          ? 'bg-[#141416] text-white hover:bg-[#2C2C30]'
          : 'bg-white text-[#141416] hover:bg-[#D7F4F9]'
      } ${className}`}
    >
      <ArrowUpRight className="h-4 w-4 stroke-[2.25]" />
    </button>
  );
}

export function BackCircleButton({
  onClick,
  ariaLabel = 'Go back',
}: {
  onClick?: () => void;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-[#141416] transition hover:bg-[#D7F4F9] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3]"
    >
      <ArrowLeft className="h-4 w-4 stroke-[2.25]" />
    </button>
  );
}

export function FilterPill({
  label,
  tone = 'white',
  onClick,
  children,
}: {
  label?: string;
  tone?: 'white' | 'coral' | 'periwinkle' | 'cyan' | 'sage' | 'dark';
  onClick?: () => void;
  children?: ReactNode;
}) {
  const toneClass: Record<string, string> = {
    white: 'bg-white text-[#141416]',
    coral: 'bg-[#FF8675] text-[#141416]',
    periwinkle: 'bg-[#9699FA]/55 text-white',
    cyan: 'bg-[#D7F4F9] text-[#141416]',
    sage: 'bg-[#B1C0B5] text-[#141416]',
    dark: 'bg-[#2C2C30] text-white border border-white/10',
  };

  if (children) {
    return (
      <div
        className={`inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 font-mono-tech text-[11px] font-medium ${toneClass[tone]}`}
      >
        {children}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-mono-tech text-[11px] font-medium transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3] ${toneClass[tone]}`}
    >
      <span>{label}</span>
      <ChevronDown className="h-3.5 w-3.5 opacity-75" />
    </button>
  );
}

export function NestedStatTile({
  label,
  badge,
  value,
  subtext,
  tone = 'coral',
}: {
  label: string;
  badge?: string;
  value: string;
  subtext?: string;
  tone?: 'coral' | 'sage' | 'cyan';
}) {
  const bg =
    tone === 'coral'
      ? 'bg-[#FF8675] text-[#141416]'
      : tone === 'sage'
      ? 'bg-[#B1C0B5] text-[#141416]'
      : 'bg-[#D7F4F9] text-[#141416]';

  return (
    <div className={`min-w-0 rounded-[18px] p-3 sm:rounded-[20px] sm:p-4 ${bg}`}>
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="font-display text-[10px] font-bold uppercase tracking-wider text-[#141416] sm:text-[11px]">
          {label}
        </span>
        {badge && (
          <span className="rounded-full bg-[#141416] px-2 py-0.5 font-mono-tech text-[9px] font-semibold text-white sm:px-2.5 sm:text-[10px]">
            {badge}
          </span>
        )}
      </div>
      <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 sm:mt-2">
        <span className="font-display text-lg font-bold tabular-nums tracking-tight text-[#141416] sm:text-[26px]">
          {value}
        </span>
        {subtext && (
          <span className="font-mono-tech text-[9px] font-medium leading-tight text-[#141416]/90 sm:text-[10px]">
            {subtext}
          </span>
        )}
      </div>
    </div>
  );
}

const AVATAR_PALETTE = ['#BCEBF3', '#FCD866', '#C6D3C9', '#9699FA', '#FF8675'];

export function MemberAvatar({
  name,
  index = 0,
  size = 'md',
}: {
  name: string;
  index?: number;
  size?: 'sm' | 'md' | 'lg';
}) {
  const bg = AVATAR_PALETTE[index % AVATAR_PALETTE.length];
  const dims =
    size === 'sm' ? 'h-8 w-8 text-xs' : size === 'lg' ? 'h-12 w-12 text-sm' : 'h-10 w-10 text-xs';
  const initials = name
    .split(/\s+/)
    .map((p) => p[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full border-2 border-[#141416] font-display font-bold text-[#141416] ${dims}`}
      style={{ backgroundColor: bg }}
      aria-hidden="true"
    >
      {initials || 'TS'}
    </span>
  );
}

export function PresentationFrameToggle({
  sageFrame,
  onToggle,
}: {
  sageFrame: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={sageFrame ? 'Switch to dark presentation frame' : 'Switch to sage presentation frame'}
      title={sageFrame ? 'Frame: Sage (#C6D3C9)' : 'Frame: Charcoal (#161618)'}
      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-[#141416] transition hover:bg-[#D7F4F9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3]"
    >
      <Palette className="h-4 w-4" />
    </button>
  );
}
