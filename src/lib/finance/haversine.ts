import type { TravelMode } from './types';

export const TRAVEL_MODE_CONFIG: Record<
  TravelMode,
  {
    label: string;
    detourFactor: number;
    avgSpeedKmh: number;
    color: string;
    dashed: boolean;
  }
> = {
  car: { label: 'Car / Cab', detourFactor: 1.24, avgSpeedKmh: 55, color: '#2563eb', dashed: false },
  bus: { label: 'Bus', detourFactor: 1.28, avgSpeedKmh: 45, color: '#d97706', dashed: false },
  train: { label: 'Train', detourFactor: 1.18, avgSpeedKmh: 68, color: '#4f46e5', dashed: true },
  flight: { label: 'Flight', detourFactor: 1.05, avgSpeedKmh: 650, color: '#0ea5e9', dashed: true },
  bike: { label: 'Bike / Scooter', detourFactor: 1.22, avgSpeedKmh: 40, color: '#059669', dashed: false },
  walking: { label: 'Walking', detourFactor: 1.25, avgSpeedKmh: 4.5, color: '#64748b', dashed: true },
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
): { distanceKm: number | null; durationMins: number | null } {
  if (from.lat == null || from.lng == null || to.lat == null || to.lng == null) {
    return { distanceKm: null, durationMins: null };
  }

  const straightKm = haversineDistanceKm(from.lat, from.lng, to.lat, to.lng);
  const cfg = TRAVEL_MODE_CONFIG[mode];
  const distanceKm = Math.round(straightKm * cfg.detourFactor * 10) / 10;
  const overheadMins = mode === 'flight' ? 90 : 0;
  const durationMins = Math.max(1, Math.round((distanceKm / cfg.avgSpeedKmh) * 60 + overheadMins));
  return { distanceKm, durationMins };
}

export function formatDurationMins(mins: number | null): string {
  if (mins == null) return '—';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}
