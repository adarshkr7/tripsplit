'use client';

import { MapPin, Sparkles, Utensils, X } from 'lucide-react';
import { useEffect, useState } from 'react';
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
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 p-0 backdrop-blur-xs sm:items-center sm:p-4">
      <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
              <Sparkles className="h-3 w-3" />
              Stop Guide {guide?.source ? `(${guide.source})` : ''}
            </span>
            <h3 className="mt-1.5 text-lg font-bold text-slate-900">{cityName}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {loading && (
          <div className="mt-6 space-y-3">
            <div className="h-14 animate-pulse rounded-2xl bg-slate-100" />
            <div className="h-14 animate-pulse rounded-2xl bg-slate-100" />
            <div className="h-12 animate-pulse rounded-2xl bg-slate-100" />
          </div>
        )}

        {guide && (
          <div className="mt-4 space-y-5">
            <div>
              <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                <MapPin className="h-3.5 w-3.5 text-indigo-600" />
                Places to Visit
              </h4>
              <div className="mt-2 space-y-2">
                {guide.placesToVisit.map((p) => (
                  <div key={p.name} className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                    <p className="text-sm font-semibold text-slate-900">{p.name}</p>
                    <p className="mt-0.5 text-xs text-slate-600">{p.highlight}</p>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                <Utensils className="h-3.5 w-3.5 text-orange-500" />
                Local Food to Try
              </h4>
              <div className="mt-2 space-y-2">
                {guide.localFood.map((f) => (
                  <div key={f.dish} className="rounded-xl border border-orange-100 bg-orange-50/50 p-3">
                    <p className="text-sm font-semibold text-slate-900">{f.dish}</p>
                    <p className="mt-0.5 text-xs text-slate-600">{f.whereToTry}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-indigo-100 bg-indigo-50/70 p-3.5 text-xs text-indigo-900">
              <span className="font-bold">Logistics Tip: </span>
              {guide.travelTip}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
