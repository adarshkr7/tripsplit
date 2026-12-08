'use client';

import { useEffect, useState } from 'react';
import {
  createClient,
  getGoogleAuthStatus,
  startGoogleAuth,
  type GoogleAuthStatus,
} from '@/lib/supabase/client';

interface GoogleLinkButtonProps {
  tripId: string;
  label?: string;
  className?: string;
  onStatusMessage?: (message: string) => void;
  onAfterClick?: () => void;
}

/**
 * Shared Google identity-linking status badge / trigger for in-trip cross-device sync.
 */
export function GoogleLinkButton({
  tripId,
  label = 'Link Google Account to Sync Across Devices',
  className = '',
  onStatusMessage,
  onAfterClick,
}: GoogleLinkButtonProps) {
  const [status, setStatus] = useState<GoogleAuthStatus>({
    linked: false,
    email: null,
    isAnonymous: true,
  });
  const [inlineMsg, setInlineMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    try {
      const supabase = createClient();
      const refresh = async () => {
        const next = await getGoogleAuthStatus(supabase);
        if (!cancelled) setStatus(next);
      };
      void refresh();
      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange(() => {
        void refresh();
      });
      return () => {
        cancelled = true;
        subscription.unsubscribe();
      };
    } catch {
      return undefined;
    }
  }, []);

  if (status.linked) {
    return (
      <div
        className={`rounded-full border border-[#C6D3C9]/40 bg-[#161618] px-3 py-1.5 text-center font-mono-tech text-[11px] font-semibold text-[#C6D3C9] ${className}`}
      >
        Google Sync Active{status.email ? ` · ${status.email}` : ''}
      </div>
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={async () => {
          setInlineMsg(null);
          const supabase = createClient();
          const { errorMessage } = await startGoogleAuth(supabase, 'link', `/trip/${tripId}`);
          if (errorMessage) {
            if (onStatusMessage) onStatusMessage(errorMessage);
            else setInlineMsg(errorMessage);
          }
          onAfterClick?.();
        }}
        className={
          className ||
          'w-full rounded-full border border-white/15 bg-[#161618] py-2 font-mono-tech text-xs font-semibold text-[#BCEBF3] hover:bg-[#2C2C30]'
        }
      >
        {label}
      </button>
      {!onStatusMessage && inlineMsg && (
        <p className="mt-1.5 text-center font-mono-tech text-[11px] text-[#9B9BA3]">{inlineMsg}</p>
      )}
    </div>
  );
}
