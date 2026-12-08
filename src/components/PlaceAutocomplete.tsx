'use client';

import { MapPin, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export interface PlaceSelection {
  name: string;
  lat: number | null;
  lng: number | null;
}

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: {
    name?: string;
    city?: string;
    state?: string;
    country?: string;
  };
}

interface PlaceAutocompleteProps {
  value: string;
  onChange: (val: PlaceSelection) => void;
  placeholder?: string;
  className?: string;
  required?: boolean;
  biasLat?: number | null;
  biasLng?: number | null;
}

export function PlaceAutocomplete({
  value,
  onChange,
  placeholder = 'Search city or stop...',
  className = '',
  required = false,
  biasLat = null,
  biasLng = null,
}: PlaceAutocompleteProps) {
  const [results, setResults] = useState<PlaceSelection[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const trimmed = value.trim();
    if (trimmed.length < 2 || !open) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const hasBias =
          biasLat != null &&
          biasLng != null &&
          Number.isFinite(biasLat) &&
          Number.isFinite(biasLng);
        const biasParams = hasBias
          ? `&lat=${biasLat.toFixed(4)}&lon=${biasLng.toFixed(4)}`
          : '';
        const res = await fetch(
          `https://photon.komoot.io/api/?q=${encodeURIComponent(trimmed)}&limit=5${biasParams}`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { features?: PhotonFeature[] };
        const mapped: PlaceSelection[] = (data.features ?? []).map((f) => {
          const p = f.properties;
          const labelParts = [p.name || p.city, p.state, p.country].filter(Boolean);
          const uniqueParts = [...new Set(labelParts)];
          return {
            name: uniqueParts.slice(0, 2).join(', ') || trimmed,
            lng: f.geometry.coordinates[0],
            lat: f.geometry.coordinates[1],
          };
        });
        setResults(mapped);
      } catch {
        // Ignore abort / offline Photon errors cleanly
      } finally {
        setLoading(false);
      }
    }, 280);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [value, open, biasLat, biasLng]);

  const showDropdown = open && value.trim().length >= 2 && (results.length > 0 || loading);

  return (
    <div ref={wrapperRef} className={`relative ${className}`}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9B9BA3]" />
        <input
          type="text"
          value={value}
          required={required}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            const next = e.target.value;
            setOpen(true);
            if (next.trim().length < 2) setResults([]);
            onChange({ name: next, lat: null, lng: null });
          }}
          className="w-full rounded-full border border-white/10 bg-[#2C2C30] py-2.5 pl-10 pr-4 font-mono-tech text-sm text-white placeholder:text-[#9B9BA3] outline-none transition focus:border-[#BCEBF3] focus:ring-2 focus:ring-[#BCEBF3]/30"
        />
      </div>

      {showDropdown && (
        <div className="absolute z-50 mt-2 max-h-56 w-full overflow-y-auto rounded-[20px] border border-white/10 bg-[#222225] p-1.5">
          {loading && results.length === 0 && (
            <div className="px-3 py-2 font-mono-tech text-xs text-[#9B9BA3]">
              Searching places...
            </div>
          )}
          {results.map((item, idx) => (
            <button
              key={`${item.name}-${idx}`}
              type="button"
              onClick={() => {
                onChange(item);
                setOpen(false);
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left font-mono-tech text-xs text-white transition hover:bg-[#2C2C30] hover:text-[#BCEBF3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3]"
            >
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#FA6754]" />
              <span className="truncate">{item.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
