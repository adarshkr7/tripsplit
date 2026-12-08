import { NextResponse } from 'next/server';
import { z } from 'zod';

/**
 * /api/nearby-landmarks
 *
 * Time-boxed server route that queries Wikipedia Geosearch within 10 km of a
 * stop's coordinates and returns tourist landmarks ranked by relevance.
 *
 * Hard boundaries:
 *   * Coordinates are validated strictly with Zod (finite, |lat| <= 90,
 *     |lon| <= 180) before any outbound fetch -- SSRF protection.
 *   * Only Wikipedia Geosearch is called, with the validated coordinates
 *     interpolated into a fixed URL template -- no arbitrary URL fetching.
 *   * AbortSignal.timeout(8000) so a slow/hung upstream never blocks the app.
 *   * In-memory TTL cache so repeated lookups for the same stop are cheap.
 *   * Graceful empty fallback when Wikipedia is unreachable or unconfigured.
 */

const WIKIPEDIA_GEOSEARCH =
  'https://en.wikipedia.org/w/api.php?action=query&list=geosearch&gsradius=10000&gslimit=50&format=json&origin=*';

const QuerySchema = z.object({
  lat: z
    .string()
    .refine((s) => {
      const n = Number(s);
      return Number.isFinite(n) && n >= -90 && n <= 90;
    }, 'latitude must be a number between -90 and 90')
    .transform((s) => Number(s)),
  lon: z
    .string()
    .refine((s) => {
      const n = Number(s);
      return Number.isFinite(n) && n >= -180 && n <= 180;
    }, 'longitude must be a number between -180 and 180')
    .transform((s) => Number(s)),
});

type Landmark = {
  title: string;
  pageid: number;
  lat: number;
  lon: number;
  dist: number;
  score: number;
};

const LANDMARK_KEYWORDS = [
  'fort', 'palace', 'temple', 'lake', 'beach', 'museum', 'park',
  'monument', 'garden', 'tomb', 'cathedral', 'church',
];
const NON_TOURIST_KEYWORDS = [
  'constituency', 'ward', 'tehsil', 'taluka', 'railway halt', 'railway station',
  'block', 'gram panchayat', 'municipality', 'district', 'subdivision',
];

const scoreLandmark = (title: string): number => {
  const t = title.toLowerCase();
  let score = 0;
  for (const kw of LANDMARK_KEYWORDS) {
    if (t.includes(kw)) score += 10;
  }
  for (const kw of NON_TOURIST_KEYWORDS) {
    if (t.includes(kw)) score -= 100;
  }
  return score;
};

// In-memory TTL cache (process-lifetime; resets on server restart).
const cache = new Map<string, { data: Landmark[]; ts: number }>();
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

function cacheKey(lat: number, lon: number): string {
  return `${lat.toFixed(4)}|${lon.toFixed(4)}`;
}

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const parsed = QuerySchema.safeParse({
      lat: searchParams.get('lat') ?? '',
      lon: searchParams.get('lon') ?? '',
    });

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid coordinates', issues: parsed.error.flatten().fieldErrors },
        { status: 400 }
      );
    }

    const { lat, lon } = parsed.data;
    const key = cacheKey(lat, lon);

    const cached = cache.get(key);
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
      return NextResponse.json({ source: 'cache', lat, lon, landmarks: cached.data });
    }

    let landmarks: Landmark[] = [];
    try {
      const res = await fetch(
        `${WIKIPEDIA_GEOSEARCH}&gscoord=${lat.toFixed(6)}|${lon.toFixed(6)}`,
        {
          signal: AbortSignal.timeout(8000),
          headers: { Accept: 'application/json' },
        }
      );

      if (res.ok) {
        const json = await res.json();
        const pages = json?.query?.geosearch ?? [];
        if (Array.isArray(pages)) {
          landmarks = pages
            .map((p: unknown) => {
              const page = p as Record<string, unknown>;
              const title = String(page.title ?? '');
              const pageid = page.pageid == null ? NaN : Number(page.pageid);
              const pLat = page.lat == null ? NaN : Number(page.lat);
              const pLon = page.lon == null ? NaN : Number(page.lon);
              const dist = Number(page.dist ?? 0);
              if (
                !title ||
                !Number.isInteger(pageid) ||
                pageid <= 0 ||
                !Number.isFinite(pLat) ||
                !Number.isFinite(pLon) ||
                pLat < -90 ||
                pLat > 90 ||
                pLon < -180 ||
                pLon > 180
              ) {
                return null;
              }
              return {
                title,
                pageid,
                lat: pLat,
                lon: pLon,
                dist,
                score: scoreLandmark(title),
              };
            })
            .filter((x): x is Landmark => x != null);
        }
      }
    } catch {
      // Upstream unavailable: fall back gracefully to an empty list.
      landmarks = [];
    }

    // Rank: tourist landmarks first, then by score desc, then by title asc.
    landmarks.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.title.localeCompare(b.title);
    });

    const result = landmarks.slice(0, 20);
    cache.set(key, { data: result, ts: Date.now() });

    return NextResponse.json({
      source: 'wikipedia',
      lat,
      lon,
      landmarks: result.map(({ title, pageid, lat, lon, dist }) => ({
        title,
        pageid,
        lat,
        lon,
        dist,
        url: `https://en.wikipedia.org/?curid=${pageid}`,
      })),
    });
  } catch {
    return NextResponse.json(
      { error: 'Unable to load nearby landmarks', landmarks: [] },
      { status: 502 }
    );
  }
}
