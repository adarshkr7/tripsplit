'use client';

import * as maplibregl from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import { TRAVEL_MODE_CONFIG } from '@/lib/finance/haversine';
import type { RouteLeg, RouteStop } from '@/types/trip';

interface RouteMapProps {
  stops: RouteStop[];
  legs: RouteLeg[];
  spendByStop?: Record<string, string>;
  onSelectStop?: (stopId: string) => void;
}

export function RouteMap({ stops, legs, spendByStop = {}, onSelectStop }: RouteMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState(false);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    try {
      const map = new maplibregl.Map({
        container: containerRef.current,
        style: 'https://tiles.openfreemap.org/styles/liberty',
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

    // Render numbered stop markers
    stops.forEach((stop, index) => {
      if (stop.lat == null || stop.lng == null) return;
      const el = document.createElement('button');
      el.type = 'button';
      el.className =
        'flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-indigo-600 text-xs font-bold text-white shadow-md transition hover:scale-110';
      el.textContent = String(index + 1);
      el.title = stop.name;
      el.onclick = () => onSelectStop?.(stop.id);

      const spendLabel = spendByStop[stop.id];
      const popup = new maplibregl.Popup({ offset: 18 }).setHTML(
        `<div style="font-family:sans-serif;font-size:12px;"><strong>${index + 1}. ${stop.name}</strong>${
          spendLabel
            ? `<div style="color:#4f46e5;font-weight:700;margin-top:2px;">Spend: ${spendLabel}</div>`
            : ''
        }${
          stop.notes ? `<div style="color:#475569;margin-top:2px;">${stop.notes}</div>` : ''
        }</div>`
      );

      const marker = new maplibregl.Marker({ element: el })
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
          'line-width': 3.5,
          'line-opacity': 0.85,
          ...(cfg.dashed ? { 'line-dasharray': [2, 2] } : {}),
        },
      });
    }
  }, [stops, legs, mapReady, onSelectStop, spendByStop]);

  const geocodedCount = stops.filter((s) => s.lat != null && s.lng != null).length;

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-xs">
      <div ref={containerRef} className="h-64 w-full sm:h-80" />

      {geocodedCount < 2 && (
        <div className="pointer-events-none absolute inset-x-3 bottom-3 rounded-xl bg-white/90 px-3 py-2 text-xs text-slate-600 shadow-xs backdrop-blur-xs">
          Pick stop suggestions from search to plot coordinates and route legs on the map.
        </div>
      )}

      {mapError && geocodedCount >= 2 && (
        <div className="pointer-events-none absolute left-3 top-3 rounded-lg bg-amber-50/95 px-2.5 py-1 text-xs font-medium text-amber-800 shadow-xs">
          Map tiles offline — route order & Haversine ETAs remain active
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-600">
        {(['train', 'car', 'bus', 'bike', 'flight', 'walking'] as const).map((mode) => {
          const cfg = TRAVEL_MODE_CONFIG[mode];
          return (
            <span key={mode} className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-1 w-4 rounded-full"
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
    </div>
  );
}
