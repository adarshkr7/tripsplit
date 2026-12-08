import type { RouteLeg, RouteStop, TravelMode } from './types';

export const TRAVEL_MODE_CONFIG: Record<
  TravelMode,
  {
    label: string;
    detourFactor: number;
    avgSpeedKmh: number;
    boardingBufferMins: number;
    color: string;
    dashed: boolean;
  }
> = {
  car: {
    label: 'Car / Cab',
    detourFactor: 1.24,
    avgSpeedKmh: 55,
    boardingBufferMins: 0,
    color: '#2563eb',
    dashed: false,
  },
  bus: {
    label: 'Bus',
    detourFactor: 1.28,
    avgSpeedKmh: 45,
    boardingBufferMins: 15,
    color: '#d97706',
    dashed: false,
  },
  train: {
    label: 'Train',
    detourFactor: 1.18,
    avgSpeedKmh: 68,
    boardingBufferMins: 30,
    color: '#4f46e5',
    dashed: true,
  },
  flight: {
    label: 'Flight',
    detourFactor: 1.05,
    avgSpeedKmh: 650,
    boardingBufferMins: 120,
    color: '#0ea5e9',
    dashed: true,
  },
  bike: {
    label: 'Bike / Scooter',
    detourFactor: 1.22,
    avgSpeedKmh: 40,
    boardingBufferMins: 0,
    color: '#059669',
    dashed: false,
  },
  walking: {
    label: 'Walking',
    detourFactor: 1.25,
    avgSpeedKmh: 4.5,
    boardingBufferMins: 0,
    color: '#64748b',
    dashed: true,
  },
};

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function estimateLegMetrics(
  from: { lat: number | null; lng: number | null },
  to: { lat: number | null; lng: number | null },
  mode: TravelMode
): {
  distanceKm: number | null;
  transitMins: number | null;
  boardingBufferMins: number;
  durationMins: number | null;
} {
  const cfg = TRAVEL_MODE_CONFIG[mode];
  if (from.lat == null || from.lng == null || to.lat == null || to.lng == null) {
    return {
      distanceKm: null,
      transitMins: null,
      boardingBufferMins: cfg.boardingBufferMins,
      durationMins: null,
    };
  }

  const straightKm = haversineDistanceKm(from.lat, from.lng, to.lat, to.lng);
  const distanceKm = Math.round(straightKm * cfg.detourFactor * 10) / 10;
  const transitMins = Math.max(1, Math.round((distanceKm / cfg.avgSpeedKmh) * 60));
  const durationMins = transitMins + cfg.boardingBufferMins;
  return {
    distanceKm,
    transitMins,
    boardingBufferMins: cfg.boardingBufferMins,
    durationMins,
  };
}

export function formatDurationMins(mins: number | null): string {
  if (mins == null) return '—';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export interface ScheduleSanityWarning {
  scope: 'stop' | 'leg';
  targetId: string;
  message: string;
}

/**
 * Pure deterministic schedule sanity checker for stop arrival/departure times
 * and inter-stop transit windows. Non-blocking UI guidance only.
 */
export function checkRouteScheduleSanity(
  stops: RouteStop[],
  legs: RouteLeg[]
): ScheduleSanityWarning[] {
  const warnings: ScheduleSanityWarning[] = [];

  for (const stop of stops) {
    if (stop.arrival_at && stop.departure_at) {
      const arr = Date.parse(stop.arrival_at);
      const dep = Date.parse(stop.departure_at);
      if (Number.isFinite(arr) && Number.isFinite(dep) && dep < arr) {
        warnings.push({
          scope: 'stop',
          targetId: stop.id,
          message: `${stop.name}: departure is earlier than arrival`,
        });
      }
    }
  }

  for (let i = 0; i < stops.length - 1; i += 1) {
    const from = stops[i];
    const to = stops[i + 1];
    const leg = legs.find((l) => l.from_stop_id === from.id && l.to_stop_id === to.id);
    const mode: TravelMode = leg?.travel_mode ?? 'car';
    const est = estimateLegMetrics(from, to, mode);
    const expectedMins = leg?.duration_mins ?? est.durationMins;

    if (from.departure_at && to.arrival_at) {
      const dep = Date.parse(from.departure_at);
      const arr = Date.parse(to.arrival_at);
      if (Number.isFinite(dep) && Number.isFinite(arr)) {
        const scheduledMins = Math.round((arr - dep) / 60000);
        if (scheduledMins < 0) {
          warnings.push({
            scope: 'leg',
            targetId: `${from.id}->${to.id}`,
            message: `${from.name} → ${to.name}: arrival precedes previous departure`,
          });
        } else if (expectedMins != null && scheduledMins < expectedMins) {
          warnings.push({
            scope: 'leg',
            targetId: `${from.id}->${to.id}`,
            message: `${from.name} → ${to.name}: ${formatDurationMins(scheduledMins)} scheduled < est. ${formatDurationMins(expectedMins)} (${TRAVEL_MODE_CONFIG[mode].label})`,
          });
        }
      }
    }
  }

  return warnings;
}
