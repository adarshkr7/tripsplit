import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';

function sanitizeNextPath(raw: string | null): string {
  if (!raw) return '/';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return '/';
  }
  return trimmed;
}

export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get('code');
  const nextPath = sanitizeNextPath(searchParams.get('next'));
  const oauthError = searchParams.get('error_description') ?? searchParams.get('error');

  if (oauthError) {
    const dest = new URL(nextPath, origin);
    dest.searchParams.set('auth_error', oauthError);
    return NextResponse.redirect(dest);
  }

  if (code) {
    const supabase = await createServerSupabaseClient();
    if (!supabase) {
      const dest = new URL(nextPath, origin);
      dest.searchParams.set('auth_error', 'Supabase is not configured on the server.');
      return NextResponse.redirect(dest);
    }

    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      const dest = new URL(nextPath, origin);
      dest.searchParams.set('auth_error', error.message);
      return NextResponse.redirect(dest);
    }
  }

  return NextResponse.redirect(new URL(nextPath, origin));
}
