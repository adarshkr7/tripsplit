import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export interface GuardSuccess {
  ok: true;
  userId: string;
  supabase: SupabaseClient;
}

export interface GuardFailure {
  ok: false;
  response: NextResponse;
}

/**
 * Authenticates the Supabase user (via SSR cookie or Authorization Bearer token),
 * optionally verifies membership in `tripId` via RLS, and enforces shared-store
 * PostgreSQL rate limiting (`check_and_increment_rate_limit`).
 */
export async function guardAuthenticatedAiRoute(params: {
  req: NextRequest;
  tripId?: string | null;
  bucketPrefix: string;
  maxRequests: number;
  windowSeconds: number;
}): Promise<GuardSuccess | GuardFailure> {
  const { req, tripId, bucketPrefix, maxRequests, windowSeconds } = params;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    '';

  if (!url || !key) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Authentication service is not configured.' },
        { status: 503 }
      ),
    };
  }

  let supabase: SupabaseClient | null = null;
  const authHeader = req.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    supabase = createClient(url, key, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
  } else {
    supabase = await createServerSupabaseClient();
  }

  if (!supabase) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
    };
  }

  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();

  if (authErr || !user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Authentication required. Please reload your trip session.' },
        { status: 401 }
      ),
    };
  }

  if (tripId) {
    const { data: tripRow, error: tripErr } = await supabase
      .from('trips')
      .select('id')
      .eq('id', tripId)
      .maybeSingle();

    if (tripErr || !tripRow) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: 'Forbidden: you are not a member of this trip.' },
          { status: 403 }
        ),
      };
    }
  }

  const bucketKey = `${bucketPrefix}:${user.id}`;
  const { data: rlRows, error: rlErr } = await supabase.rpc(
    'check_and_increment_rate_limit',
    {
      p_bucket_key: bucketKey,
      p_max_requests: maxRequests,
      p_window_seconds: windowSeconds,
    }
  );

  if (rlErr) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Rate-limit service temporarily unavailable.' },
        { status: 503 }
      ),
    };
  }

  const rl = Array.isArray(rlRows) ? rlRows[0] : rlRows;
  if (rl && rl.allowed === false) {
    const retryAfter = Number(rl.retry_after_seconds ?? 60);
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: `Rate limit exceeded. Try again in ${retryAfter}s.`,
          retryAfterSeconds: retryAfter,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(retryAfter) },
        }
      ),
    };
  }

  return { ok: true, userId: user.id, supabase };
}
