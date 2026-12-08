import { NextRequest, NextResponse } from 'next/server';
import { estimateLegMetrics, TRAVEL_MODE_CONFIG } from '@/lib/finance/haversine';
import type { TravelMode } from '@/lib/finance/types';
import { isValidCoordinatePair, requireJsonContentType } from '@/lib/security/requestGuards';

const ORS_PROFILES: Partial<Record<TravelMode, string>> = {
  car: 'driving-car',
  bus: 'driving-hgv',
  bike: 'cycling-regular',
  walking: 'foot-walking',
};

export async function POST(req: NextRequest) {
  const ctErr = requireJsonContentType(req);
  if (ctErr) return ctErr;
  try {
    const body = await req.json();
    const from = body.from as { lat: number | null; lng: number | null };
    const to = body.to as { lat: number | null; lng: number | null };
    const mode = (body.mode ?? 'car') as TravelMode;

    if (
      (from?.lat != null || from?.lng != null) &&
      !isValidCoordinatePair(from?.lat, from?.lng)
    ) {
      return NextResponse.json({ error: 'Invalid origin coordinates' }, { status: 400 });
    }
    if (
      (to?.lat != null || to?.lng != null) &&
      !isValidCoordinatePair(to?.lat, to?.lng)
    ) {
      return NextResponse.json({ error: 'Invalid destination coordinates' }, { status: 400 });
    }

    const fallback = estimateLegMetrics(from, to, mode);
    if (
      from?.lat == null ||
      from?.lng == null ||
      to?.lat == null ||
      to?.lng == null
    ) {
      return NextResponse.json({
        distanceKm: fallback.distanceKm,
        durationMins: fallback.durationMins,
        polylineGeojson: null,
        source: 'haversine',
      });
    }

    const straightLineGeoJson = {
      type: 'LineString',
      coordinates: [
        [from.lng, from.lat],
        [to.lng, to.lat],
      ],
    };

    const apiKey = process.env.OPENROUTESERVICE_API_KEY;
    const orsProfile = ORS_PROFILES[mode];

    if (!apiKey || !orsProfile) {
      return NextResponse.json({
        distanceKm: fallback.distanceKm,
        durationMins: fallback.durationMins,
        polylineGeojson: straightLineGeoJson,
        source: 'haversine',
      });
    }

    const res = await fetch(
      `https://api.openrouteservice.org/v2/directions/${orsProfile}/geojson`,
      {
        method: 'POST',
        headers: {
          Authorization: apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          coordinates: [
            [from.lng, from.lat],
            [to.lng, to.lat],
          ],
        }),
        signal: AbortSignal.timeout(5000),
      }
    );

    if (!res.ok) {
      return NextResponse.json({
        distanceKm: fallback.distanceKm,
        durationMins: fallback.durationMins,
        polylineGeojson: straightLineGeoJson,
        source: 'haversine',
      });
    }

    const data = await res.json();
    const feature = data?.features?.[0];
    const summary = feature?.properties?.summary;

    if (!feature?.geometry || !summary) {
      return NextResponse.json({
        distanceKm: fallback.distanceKm,
        durationMins: fallback.durationMins,
        polylineGeojson: straightLineGeoJson,
        source: 'haversine',
      });
    }

    const transitMins = Math.max(1, Math.round(summary.duration / 60));
    const bufferMins = TRAVEL_MODE_CONFIG[mode]?.boardingBufferMins ?? 0;

    return NextResponse.json({
      distanceKm: Math.round((summary.distance / 1000) * 10) / 10,
      durationMins: transitMins + bufferMins,
      boardingBufferMins: bufferMins,
      polylineGeojson: feature.geometry,
      source: 'openrouteservice',
    });
  } catch {
    return NextResponse.json(
      { distanceKm: null, durationMins: null, polylineGeojson: null, source: 'fallback' },
      { status: 200 }
    );
  }
}
