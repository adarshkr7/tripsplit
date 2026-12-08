'use client';

import * as maplibregl from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import { TRAVEL_MODE_CONFIG } from '@/lib/finance/haversine';
import type { RouteLeg, RouteStop } from '@/types/trip';

const SATELLITE_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    'esri-satellite': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
    },
    'esri-labels': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 19,
    },
  },
  layers: [
    { id: 'esri-satellite-layer', type: 'raster', source: 'esri-satellite' },
    { id: 'esri-labels-layer', type: 'raster', source: 'esri-labels' },
  ],
};

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
interface RouteMapProps {
  stops: RouteStop[];
  legs: RouteLeg[];
  spendByStop?: Record<string, string>;
  compact?: boolean;
  onSelectStop?: (stopId: string) => void;
}

export function RouteMap({
  stops,
  legs,
  spendByStop = {},
  compact = false,
  onSelectStop,
}: RouteMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState(false);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    try {
      // Serve MapLibre's self-contained worker bundle from same-origin /public so Next.js 16 Turbopack never resolves broken chunk-relative worker URLs
      maplibregl.setWorkerUrl('/maplibre-gl-worker.mjs');

      const map = new maplibregl.Map({
        container: containerRef.current,
        style: SATELLITE_STYLE,
        center: [75.7873, 26.9124], // Default Rajasthan center
        zoom: 5,
      });

      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

      map.on('style.load', () => {
        setMapReady(true);
        setMapError(false);
      });

      map.on('load', () => {
        setMapReady(true);
        setMapError(false);
      });

      map.on('error', () => {
        if (!map.isStyleLoaded()) {
          setMapError(true);
        }
      });

      mapRef.current = map;
      return () => {
        map.remove();
        mapRef.current = null;
        setMapReady(false);
      };
    } catch {
      queueMicrotask(() => setMapError(true));
    }
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Clear previous markers
    for (const m of markersRef.current) m.remove();
    markersRef.current = [];

    const stopMap = new Map(stops.map((s) => [s.id, s]));
    const geocodedStops = stops.filter((s) => s.lat != null && s.lng != null);

    // Render numbered stop markers (keep MapLibre's root element free of CSS transform overrides)
    stops.forEach((stop, index) => {
      if (stop.lat == null || stop.lng == null) return;
      const wrapper = document.createElement('button');
      wrapper.type = 'button';
      wrapper.className = 'flex h-8 w-8 cursor-pointer items-center justify-center bg-transparent p-0 focus:outline-none';
      wrapper.title = stop.name;
      wrapper.setAttribute('aria-label', `${index + 1}. ${stop.name}`);
      wrapper.onclick = () => onSelectStop?.(stop.id);

      const badge = document.createElement('span');
      const isHighlight = index === 1 || index === 0;
      badge.className = `flex h-7 w-7 items-center justify-center rounded-full border-2 border-white shadow-md text-xs font-bold transition-transform duration-150 hover:scale-110 ${
        isHighlight ? 'bg-[#FA6754] text-[#141416]' : 'bg-[#141416] text-white'
      }`;
      badge.textContent = String(index + 1);
      wrapper.appendChild(badge);

      const spendLabel = spendByStop[stop.id];
      const popup = new maplibregl.Popup({ offset: 18 }).setHTML(
        `<div style="font-family:sans-serif;font-size:12px;"><strong>${index + 1}. ${escapeHtml(
          stop.name
        )}</strong>${
          spendLabel
            ? `<div style="color:#4f46e5;font-weight:700;margin-top:2px;">Spend: ${escapeHtml(
                spendLabel
              )}</div>`
            : ''
        }${
          stop.notes
            ? `<div style="color:#475569;margin-top:2px;">${escapeHtml(stop.notes)}</div>`
            : ''
        }</div>`
      );

      const marker = new maplibregl.Marker({ element: wrapper })
        .setLngLat([stop.lng, stop.lat])
        .setPopup(popup)
        .addTo(map);
      markersRef.current.push(marker);
    });

    if (geocodedStops.length >= 2) {
      const bounds = new maplibregl.LngLatBounds();
      geocodedStops.forEach((s) => bounds.extend([s.lng!, s.lat!]));
      map.fitBounds(bounds, { padding: 48, maxZoom: 10, duration: 500 });
    } else if (geocodedStops.length === 1) {
      map.flyTo({ center: [geocodedStops[0].lng!, geocodedStops[0].lat!], zoom: 9 });
    }

    if (!mapReady) return;

    // Remove previous leg sources/layers
    const style = map.getStyle();
    if (style?.layers) {
      for (const layer of style.layers) {
        if (layer.id.startsWith('tripsplit-leg-')) {
          map.removeLayer(layer.id);
        }
      }
    }
    if (style?.sources) {
      for (const srcId of Object.keys(style.sources)) {
        if (srcId.startsWith('tripsplit-leg-')) {
          map.removeSource(srcId);
        }
      }
    }

    // Add leg polylines styled by travel mode
    for (let i = 0; i < stops.length - 1; i += 1) {
      const from = stops[i];
      const to = stops[i + 1];
      if (from.lat == null || from.lng == null || to.lat == null || to.lng == null) {
        continue;
      }

      const leg = legs.find((l) => l.from_stop_id === from.id && l.to_stop_id === to.id);
      const mode = leg?.travel_mode ?? 'car';
      const cfg = TRAVEL_MODE_CONFIG[mode];
      const layerId = `tripsplit-leg-${from.id}-${to.id}`;

      const geometry =
        leg?.polyline_geojson && typeof leg.polyline_geojson === 'object'
          ? leg.polyline_geojson
          : {
              type: 'LineString',
              coordinates: [
                [from.lng, from.lat],
                [to.lng, to.lat],
              ],
            };

      const fromStop = stopMap.get(from.id);
      const toStop = stopMap.get(to.id);
      if (!fromStop || !toStop) continue;

      map.addSource(layerId, {
        type: 'geojson',
        data: {
          type: 'Feature',
          properties: { mode },
          geometry: geometry as GeoJSON.Geometry,
        },
      });

      map.addLayer({
        id: layerId,
        type: 'line',
        source: layerId,
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': cfg.color,
          'line-width': 4,
          'line-opacity': 0.95,
          ...(cfg.dashed ? { 'line-dasharray': [2, 2] } : {}),
        },
      });
    }
  }, [stops, legs, mapReady, onSelectStop, spendByStop]);

  const geocodedCount = stops.filter((s) => s.lat != null && s.lng != null).length;

  return (
    <div
      className={`relative overflow-hidden border border-[#141416]/15 bg-[#D7F4F9] ${
        compact ? 'rounded-[20px]' : 'rounded-[24px] border-white/10 bg-[#222225]'
      }`}
    >
      <div ref={containerRef} className={compact ? 'h-40 w-full sm:h-44' : 'h-52 w-full sm:h-80'} />

      {geocodedCount < 2 && (
        <div className="pointer-events-none absolute inset-x-3 bottom-3 rounded-xl bg-[#141416]/85 px-3 py-2 font-mono-tech text-[11px] text-white backdrop-blur-xs">
          Pick stop suggestions from search to plot coordinates and route legs.
        </div>
      )}

      {mapError && geocodedCount >= 2 && (
        <div className="pointer-events-none absolute left-3 top-3 rounded-full bg-[#FCD866] px-2.5 py-1 font-mono-tech text-[10px] font-semibold text-[#141416]">
          Map tiles offline — Haversine ETAs active
        </div>
      )}

      {!compact && (
        <div className="flex flex-wrap items-center gap-3 border-t border-white/10 bg-[#222225] px-4 py-2.5 font-mono-tech text-[11px] text-[#9B9BA3]">
          {(['train', 'car', 'bus', 'bike', 'flight', 'walking'] as const).map((mode) => {
            const cfg = TRAVEL_MODE_CONFIG[mode];
            return (
              <span key={mode} className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block h-1.5 w-4 rounded-full"
                  style={{
                    backgroundColor: cfg.color,
                    borderBottom: cfg.dashed ? `2px dashed ${cfg.color}` : undefined,
                  }}
                />
                {cfg.label}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
