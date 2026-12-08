'use client';

import { Check, Copy, QrCode, RefreshCw, Share2, X } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import type { Trip } from '@/types/trip';

interface QrInviteModalProps {
  open: boolean;
  onClose: () => void;
  trip: Trip;
  isAdmin: boolean;
  onRotateJoinCode: () => Promise<string | null>;
}

export function QrInviteModal({
  open,
  onClose,
  trip,
  isAdmin,
  onRotateJoinCode,
}: QrInviteModalProps) {
  const [qrState, setQrState] = useState<{ url: string; dataUrl: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [rotating, setRotating] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useDialogA11y(open, dialogRef, onClose);

  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/join/${trip.join_code}`
      : `/join/${trip.join_code}`;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    QRCode.toDataURL(shareUrl, { width: 220, margin: 2 })
      .then((dataUrl) => {
        if (!cancelled) setQrState({ url: shareUrl, dataUrl });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, shareUrl]);

  if (!open) return null;

  const qrDataUrl = qrState?.url === shareUrl ? qrState.dataUrl : null;

  function handleCopy() {
    if (typeof navigator === 'undefined') return;
    navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleShare() {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Join ${trip.name} on TripSplit`,
          text: `Join our trip "${trip.name}" with code ${trip.join_code}`,
          url: shareUrl,
        });
        return;
      } catch {
        // Fall through to WhatsApp share
      }
    }
    const waText = encodeURIComponent(
      `Join our trip "${trip.name}" on TripSplit (Code: ${trip.join_code}): ${shareUrl}`
    );
    window.open(`https://wa.me/?text=${waText}`, '_blank', 'noopener,noreferrer');
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#141416]/85 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Invite QR for ${trip.name}`}
    >
      <div
        ref={dialogRef}
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-[28px] border border-white/10 bg-[#222225] p-5 text-white sm:rounded-[28px] sm:p-6"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#BCEBF3] px-3 py-0.5 font-mono-tech text-[10px] font-bold uppercase text-[#141416]">
              <QrCode className="h-3 w-3" />
              QR INVITE PASS
            </span>
            <h3 className="mt-2 font-display text-xl font-bold uppercase tracking-[-0.02em]">
              INVITE TO {trip.name}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR invite modal"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#2C2C30] text-white transition hover:bg-white hover:text-[#141416] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex flex-col items-center rounded-[24px] bg-[#2C2C30] p-5">
          {qrDataUrl ? (
            <div className="rounded-[24px] bg-white p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrDataUrl}
                alt={`Join QR code for ${trip.name}`}
                className="h-48 w-48 rounded-xl"
              />
            </div>
          ) : (
            <div className="h-52 w-52 animate-pulse rounded-[24px] bg-white/10" />
          )}

          <p className="mt-3 font-mono-tech text-xs text-[#9B9BA3]">
            Code:{' '}
            <strong className="rounded bg-[#161618] px-2 py-0.5 text-sm text-[#FCD866]">
              {trip.join_code}
            </strong>
          </p>

          <div className="mt-3 flex w-full items-center gap-2 rounded-full border border-white/10 bg-[#161618] px-3.5 py-2 font-mono-tech text-[11px] text-white">
            <span className="min-w-0 flex-1 truncate">{shareUrl}</span>
          </div>

          <div className="mt-3 flex w-full flex-wrap gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-white py-2.5 font-display text-xs font-bold uppercase text-[#141416] transition hover:bg-[#BCEBF3]"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy Link'}
            </button>
            <button
              type="button"
              onClick={() => void handleShare()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#FA6754] py-2.5 font-display text-xs font-bold uppercase text-[#141416] transition hover:opacity-90"
            >
              <Share2 className="h-3.5 w-3.5" />
              Share / WhatsApp
            </button>
          </div>

          {isAdmin && trip.status === 'active' && (
            <button
              type="button"
              disabled={rotating}
              onClick={async () => {
                setRotating(true);
                await onRotateJoinCode();
                setRotating(false);
              }}
              className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-full border border-white/15 bg-[#222225] py-2 font-mono-tech text-[11px] font-semibold text-white transition hover:bg-white/15 disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${rotating ? 'animate-spin' : ''}`} />
              {rotating ? 'Rotating...' : 'Rotate Join Code (Invalidates Old QR)'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
