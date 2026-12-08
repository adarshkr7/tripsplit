'use client';

import { Compass, ExternalLink, Landmark, MapPin, Sparkles, Utensils, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import type { StopGuideData } from '@/lib/ai/staticGuides';
import { findRegionalFood, osmRestaurantsUrl } from '@/lib/finance/regionalFood';
import { getAuthHeaders } from '@/lib/supabase/client';

interface NearbyLandmark {
  title: string;
  pageid: number;
  lat: number;
  lon: number;
  dist: number;
  url: string;
}

interface StopGuideDrawerProps {
  cityName: string | null;
  lat?: number | null;
  lng?: number | null;
  tripId?: string;
  onClose: () => void;
}

export function StopGuideDrawer({
  cityName,
  lat = null,
  lng = null,
  tripId,
  onClose,
}: StopGuideDrawerProps) {
  const [loadedState, setLoadedState] = useState<{
    cityName: string;
    guide: StopGuideData;
  } | null>(null);
  const [landmarksState, setLandmarksState] = useState<{
    key: string;
    landmarks: NearbyLandmark[];
  } | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogA11y(Boolean(cityName), dialogRef, onClose);

  const coordKey =
    cityName && lat != null && lng != null ? `${cityName}|${lat.toFixed(4)}|${lng.toFixed(4)}` : '';

  useEffect(() => {
    if (!cityName) return;
    let cancelled = false;

    (async () => {
      try {
        const authHeaders = await getAuthHeaders();
        const guidePromise = fetch('/api/ai/stop-guide', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({ cityName, tripId }),
        }).then((r) => r.json() as Promise<StopGuideData>);

        const landmarkPromise =
          lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng)
            ? fetch(`/api/nearby-landmarks?lat=${lat}&lon=${lng}`)
                .then((r) => (r.ok ? r.json() : { landmarks: [] }))
                .catch(() => ({ landmarks: [] }))
            : Promise.resolve({ landmarks: [] });

        const [guideData, lmData] = await Promise.all([guidePromise, landmarkPromise]);
        if (!cancelled && guideData?.placesToVisit) {
          setLoadedState({ cityName, guide: guideData });
        }
        if (!cancelled && coordKey && Array.isArray(lmData?.landmarks)) {
          setLandmarksState({ key: coordKey, landmarks: lmData.landmarks as NearbyLandmark[] });
        }
      } catch {
        // Ignore transient fetch errors; regional food fallback remains available
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [cityName, tripId, lat, lng, coordKey]);

  const regionalEntries = useMemo(
    () => (cityName ? findRegionalFood(cityName.split(',')[0] ?? cityName) : []),
    [cityName]
  );

  if (!cityName) return null;

  const guide = loadedState?.cityName === cityName ? loadedState.guide : null;
  const loading = guide === null;
  const landmarks = landmarksState?.key === coordKey ? landmarksState.landmarks : [];
  const osmLink =
    lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng)
      ? osmRestaurantsUrl(lat, lng, 'restaurant')
      : `https://www.openstreetmap.org/search?query=${encodeURIComponent(`restaurants in ${cityName}`)}`;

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
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#BCEBF3] px-3 py-1 font-mono-tech text-[11px] font-semibold text-[#141416]">
              <Sparkles className="h-3 w-3" />
              STOP GUIDE {guide?.source ? `(${guide.source})` : ''}
            </span>
            <h3 className="mt-2.5 break-words font-display text-2xl font-bold uppercase tracking-[-0.02em] text-white">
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

        <div className="mt-5 space-y-5">
          {guide && (
            <>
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
            </>
          )}

          {/* Offline-First Regional Dishes Dataset (Feature 9) */}
          {regionalEntries.length > 0 && (
            <div>
              <h4 className="flex items-center gap-1.5 font-mono-tech text-[11px] font-semibold uppercase tracking-wider text-[#C6D3C9]">
                <Utensils className="h-3.5 w-3.5 text-[#C6D3C9]" />
                SIGNATURE REGIONAL DISHES ({regionalEntries[0].region})
              </h4>
              <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                {regionalEntries[0].dishes.slice(0, 4).map((d) => (
                  <div
                    key={d.name}
                    className="rounded-[18px] border border-white/10 bg-[#161618] p-3"
                  >
                    <p className="font-display text-xs font-bold uppercase text-[#FCD866]">
                      {d.name}
                    </p>
                    <p className="mt-1 font-mono-tech text-[11px] text-[#9B9BA3]">
                      {d.description}
                    </p>
                  </div>
                ))}
              </div>
              {regionalEntries[0].note && (
                <p className="mt-2 font-mono-tech text-[11px] text-[#9B9BA3]">
                  {regionalEntries[0].note}
                </p>
              )}
            </div>
          )}

          {/* Wikipedia Geosearch Nearby Landmarks (Feature 9) */}
          {landmarks.length > 0 && (
            <div>
              <h4 className="flex items-center gap-1.5 font-mono-tech text-[11px] font-semibold uppercase tracking-wider text-[#BCEBF3]">
                <Landmark className="h-3.5 w-3.5 text-[#BCEBF3]" />
                NEARBY LANDMARKS (WIKIPEDIA 10 KM)
              </h4>
              <div className="mt-2.5 space-y-1.5">
                {landmarks.slice(0, 6).map((lm) => (
                  <a
                    key={lm.pageid}
                    href={lm.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 rounded-[16px] border border-white/10 bg-[#2C2C30] px-3.5 py-2.5 text-xs transition hover:border-[#BCEBF3]"
                  >
                    <span className="truncate font-display font-bold text-white">{lm.title}</span>
                    <span className="inline-flex shrink-0 items-center gap-1 font-mono-tech text-[11px] text-[#BCEBF3]">
                      {lm.dist >= 1000 ? `${(lm.dist / 1000).toFixed(1)} km` : `${Math.round(lm.dist)} m`}
                      <ExternalLink className="h-3 w-3" />
                    </span>
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* OpenStreetMap Nearby Restaurants Direct Link */}
          <a
            href={osmLink}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between rounded-[18px] border border-[#BCEBF3]/30 bg-[#161618] px-4 py-3 font-mono-tech text-xs font-semibold text-[#BCEBF3] transition hover:bg-[#2C2C30]"
          >
            <span>Explore nearby restaurants on OpenStreetMap</span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
          </a>

          {guide && (
            <div className="rounded-[20px] bg-[#C6D3C9] p-4 text-[#141416]">
              <div className="flex items-center gap-1.5 font-display text-xs font-bold uppercase tracking-wider">
                <Compass className="h-3.5 w-3.5" />
                LOGISTICS TIP
              </div>
              <p className="mt-1 font-mono-tech text-xs leading-relaxed text-[#141416]/85">
                {guide.travelTip}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
