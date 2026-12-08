'use client';

import { Compass, MapPin, Sparkles, Utensils, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import type { StopGuideData } from '@/lib/ai/staticGuides';
import { getAuthHeaders } from '@/lib/supabase/client';

interface StopGuideDrawerProps {
  cityName: string | null;
  tripId?: string;
  onClose: () => void;
}

export function StopGuideDrawer({ cityName, tripId, onClose }: StopGuideDrawerProps) {
  const [loadedState, setLoadedState] = useState<{
    cityName: string;
    guide: StopGuideData;
  } | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogA11y(Boolean(cityName), dialogRef, onClose);

  useEffect(() => {
    if (!cityName) return;
    let cancelled = false;

    (async () => {
      try {
        const authHeaders = await getAuthHeaders();
        const res = await fetch('/api/ai/stop-guide', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({ cityName, tripId }),
        });
        const data = (await res.json()) as StopGuideData;
        if (!cancelled && data?.placesToVisit) {
          setLoadedState({ cityName, guide: data });
        }
      } catch {
        // Ignore transient fetch errors
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [cityName, tripId]);

  if (!cityName) return null;

  const guide = loadedState?.cityName === cityName ? loadedState.guide : null;
  const loading = guide === null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#141416]/80 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Stop guide for ${cityName}`}
    >
      <div
        ref={dialogRef}
        className="max-h-[86vh] w-full max-w-lg overflow-y-auto rounded-t-[28px] border border-white/10 bg-[#222225] p-5 text-white sm:rounded-[28px] sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#BCEBF3] px-3 py-1 font-mono-tech text-[11px] font-semibold text-[#141416]">
              <Sparkles className="h-3 w-3" />
              STOP GUIDE {guide?.source ? `(${guide.source})` : ''}
            </span>
            <h3 className="mt-2.5 font-display text-2xl font-bold uppercase tracking-[-0.02em] text-white">
              {cityName}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close stop guide"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#2C2C30] text-white transition hover:bg-white hover:text-[#141416] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {loading && (
          <div className="mt-6 space-y-3">
            <div className="h-16 animate-pulse rounded-[20px] bg-[#2C2C30]" />
            <div className="h-16 animate-pulse rounded-[20px] bg-[#2C2C30]" />
            <div className="h-14 animate-pulse rounded-[20px] bg-[#2C2C30]" />
          </div>
        )}

        {guide && (
          <div className="mt-5 space-y-5">
            <div>
              <h4 className="flex items-center gap-1.5 font-mono-tech text-[11px] font-semibold uppercase tracking-wider text-[#BCEBF3]">
                <MapPin className="h-3.5 w-3.5 text-[#FA6754]" />
                PLACES TO VISIT
              </h4>
              <div className="mt-2.5 space-y-2">
                {guide.placesToVisit.map((p) => (
                  <div
                    key={p.name}
                    className="rounded-[20px] border border-white/10 bg-[#2C2C30] p-3.5"
                  >
                    <p className="font-display text-sm font-bold text-white">{p.name}</p>
                    <p className="mt-1 font-mono-tech text-xs text-[#9B9BA3]">{p.highlight}</p>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="flex items-center gap-1.5 font-mono-tech text-[11px] font-semibold uppercase tracking-wider text-[#FCD866]">
                <Utensils className="h-3.5 w-3.5 text-[#FA6754]" />
                LOCAL FOOD TO TRY
              </h4>
              <div className="mt-2.5 space-y-2">
                {guide.localFood.map((f) => (
                  <div
                    key={f.dish}
                    className="rounded-[20px] border border-white/10 bg-[#2C2C30] p-3.5"
                  >
                    <p className="font-display text-sm font-bold text-white">{f.dish}</p>
                    <p className="mt-1 font-mono-tech text-xs text-[#9B9BA3]">{f.whereToTry}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-[20px] bg-[#C6D3C9] p-4 text-[#141416]">
              <div className="flex items-center gap-1.5 font-display text-xs font-bold uppercase tracking-wider">
                <Compass className="h-3.5 w-3.5" />
                LOGISTICS TIP
              </div>
              <p className="mt-1 font-mono-tech text-xs leading-relaxed text-[#141416]/85">
                {guide.travelTip}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
