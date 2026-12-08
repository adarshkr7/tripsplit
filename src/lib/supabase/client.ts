'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

let browserClient: SupabaseClient | null = null;
let inFlightAuth: Promise<string> | null = null;

export function getSupabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    '';
  return { url, key, isConfigured: Boolean(url && key) };
}

export function createClient(): SupabaseClient {
  if (browserClient) return browserClient;
  const { url, key } = getSupabaseConfig();
  if (!url || !key) {
    throw new Error(
      'Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env.local.'
    );
  }
  browserClient = createBrowserClient(url, key);
  return browserClient;
}

export async function ensureAnonymousSession(supabase: SupabaseClient): Promise<string> {
  if (inFlightAuth) return inFlightAuth;

  inFlightAuth = (async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (session?.user?.id) {
      return session.user.id;
    }

    const { data, error } = await supabase.auth.signInAnonymously();
    if (error || !data.user) {
      throw new Error(error?.message ?? 'Failed to start anonymous session');
    }
    return data.user.id;
  })().finally(() => {
    inFlightAuth = null;
  });

  return inFlightAuth;
}

export async function getAuthHeaders(): Promise<Record<string, string>> {
  try {
    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.access_token) {
      return { Authorization: `Bearer ${session.access_token}` };
    }
  } catch {
    // Ignore if client not initialized
  }
  return {};
}

export interface GoogleAuthStatus {
  linked: boolean;
  email: string | null;
  isAnonymous: boolean;
}

function sanitizeNextPath(nextPath?: string): string {
  if (!nextPath) return '/';
  const trimmed = nextPath.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return '/';
  return trimmed;
}

export async function getGoogleAuthStatus(supabase: SupabaseClient): Promise<GoogleAuthStatus> {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) {
      return { linked: false, email: null, isAnonymous: true };
    }
    const identities = user.identities ?? [];
    const googleIdentity = identities.find((id) => id.provider === 'google');
    const identityEmail =
      googleIdentity &&
      typeof googleIdentity.identity_data === 'object' &&
      googleIdentity.identity_data !== null &&
      typeof googleIdentity.identity_data.email === 'string'
        ? googleIdentity.identity_data.email
        : null;

    return {
      linked: Boolean(googleIdentity),
      email: identityEmail ?? user.email ?? null,
      isAnonymous: Boolean(user.is_anonymous),
    };
  } catch {
    return { linked: false, email: null, isAnonymous: true };
  }
}

export async function startGoogleAuth(
  supabase: SupabaseClient,
  mode: 'link' | 'signin',
  nextPath?: string
): Promise<{ errorMessage: string | null }> {
  if (typeof window === 'undefined') {
    return { errorMessage: 'Google OAuth must run in the browser.' };
  }

  const safeNext = sanitizeNextPath(nextPath ?? `${window.location.pathname}${window.location.search}`);
  const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`;

  try {
    if (mode === 'link') {
      await ensureAnonymousSession(supabase);
      const current = await getGoogleAuthStatus(supabase);
      if (current.linked) {
        return {
          errorMessage: `Google account${current.email ? ` (${current.email})` : ''} is already linked.`,
        };
      }
      const { error } = await supabase.auth.linkIdentity({
        provider: 'google',
        options: { redirectTo },
      });
      if (error) {
        const lower = error.message.toLowerCase();
        if (lower.includes('already') || lower.includes('exists')) {
          return {
            errorMessage:
              'This Google account is already linked to another TripSplit profile. Use "Google Sign-In" on the home page to switch accounts.',
          };
        }
        if (lower.includes('manual linking')) {
          return {
            errorMessage:
              'Enable "Manual Linking" under Supabase Auth Settings to link Google to an existing anonymous trip session.',
          };
        }
        if (lower.includes('not enabled') || lower.includes('unsupported provider')) {
          return {
            errorMessage: 'Google OAuth provider is not enabled in this Supabase project.',
          };
        }
        return { errorMessage: error.message };
      }
      return { errorMessage: null };
    }

    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo },
    });
    if (error) {
      return { errorMessage: error.message };
    }
    return { errorMessage: null };
  } catch (err) {
    return {
      errorMessage: err instanceof Error ? err.message : 'Unable to start Google sign-in.',
    };
  }
}
