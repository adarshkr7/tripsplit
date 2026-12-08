'use client';

import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Info,
  QrCode,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import { formatMinorToCurrency } from '@/lib/finance/splitter';
import type { TransferInstruction } from '@/lib/finance/types';

interface UpiSettlementDrawerProps {
  transfer: TransferInstruction | null;
  tripName: string;
  currency: string;
  onClose: () => void;
  onMarkPaid: (params: {
    fromMemberId: string;
    toMemberId: string;
    amountMinor: number;
    method: 'upi' | 'cash' | 'bank';
    referenceNote: string;
  }) => Promise<boolean>;
}

export function UpiSettlementDrawer({
  transfer,
  tripName,
  currency,
  onClose,
  onMarkPaid,
}: UpiSettlementDrawerProps) {
  const [qrState, setQrState] = useState<{ uri: string; url: string } | null>(null);
  const [copiedField, setCopiedField] = useState<'vpa' | 'amt' | null>(null);
  const [method, setMethod] = useState<'upi' | 'cash' | 'bank'>('upi');
  const [refNote, setRefNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogA11y(Boolean(transfer), dialogRef, onClose);

  const amountDecimal = transfer ? (transfer.amountMinor / 100).toFixed(2) : '0.00';
  const hasUpi = Boolean(transfer?.toUpiId && currency.toUpperCase() === 'INR');
  const upiUri =
    transfer && hasUpi
      ? `upi://pay?pa=${encodeURIComponent(transfer.toUpiId!)}&pn=${encodeURIComponent(
          transfer.toName
        )}&am=${amountDecimal}&cu=INR&tn=${encodeURIComponent(`TripSplit ${tripName}`)}`
      : null;

  useEffect(() => {
    if (!upiUri) return;
    let cancelled = false;
    QRCode.toDataURL(upiUri, { width: 220, margin: 2 })
      .then((url) => {
        if (!cancelled) setQrState({ uri: upiUri, url });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [upiUri]);

  const qrDataUrl = upiUri && qrState?.uri === upiUri ? qrState.url : null;

  if (!transfer) return null;

  function copyValue(kind: 'vpa' | 'amt', val: string) {
    if (typeof navigator !== 'undefined') {
      navigator.clipboard.writeText(val);
      setCopiedField(kind);
      setTimeout(() => setCopiedField(null), 1800);
    }
  }

  function downloadQr() {
    if (!qrDataUrl || !transfer) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = `tripsplit-${transfer.toName.toLowerCase()}-upi.png`;
    link.click();
  }

  async function handleConfirmPaid(e: React.FormEvent) {
    e.preventDefault();
    if (!transfer) return;
    setSubmitting(true);
    const ok = await onMarkPaid({
      fromMemberId: transfer.fromMemberId,
      toMemberId: transfer.toMemberId,
      amountMinor: transfer.amountMinor,
      method,
      referenceNote: refNote.trim(),
    });
    setSubmitting(false);
    if (ok) {
      setRefNote('');
      onClose();
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#141416]/80 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Settle transfer ${transfer.fromName} to ${transfer.toName}`}
    >
      <div
        ref={dialogRef}
        className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-white/10 bg-[#222225] p-5 pb-0 text-white sm:rounded-[28px] sm:p-6 sm:pb-6"
      >
        <div
          className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-white/20 sm:hidden"
          aria-hidden="true"
        />
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#BCEBF3] px-3 py-0.5 font-mono-tech text-[10px] font-bold uppercase text-[#141416]">
              <QrCode className="h-3 w-3" />
              TRIPLE-MODE SETTLEMENT
            </span>
            <h3 className="mt-2 font-display text-xl font-bold uppercase tracking-[-0.02em] text-white">
              {transfer.fromName} → {transfer.toName}
            </h3>
            <p className="mt-0.5 font-display text-3xl font-bold tabular-nums text-[#FA6754]">
              {formatMinorToCurrency(transfer.amountMinor, currency)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close UPI drawer"
            className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#2C2C30] text-white transition hover:bg-white hover:text-[#141416] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode 1 & 2: Crisp White QR Card + Copy VPA/Amount Fallback */}
        {hasUpi ? (
          <div className="mt-4 space-y-3 rounded-[24px] bg-[#2C2C30] p-4">
            {qrDataUrl && (
              <div className="flex flex-col items-center">
                <div className="rounded-2xl bg-white p-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={qrDataUrl}
                    alt={`UPI QR for ${transfer.toName}`}
                    className="h-44 w-44 rounded-xl"
                  />
                </div>
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={downloadQr}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 font-display text-[11px] font-bold uppercase text-[#141416] transition hover:bg-[#BCEBF3]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Save QR to Gallery
                  </button>
                  {upiUri && (
                    <a
                      href={upiUri}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#7B7FF6] px-3.5 py-1.5 font-display text-[11px] font-bold uppercase text-[#141416] transition hover:opacity-90"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open UPI App
                    </a>
                  )}
                </div>
              </div>
            )}

            <div className="space-y-2 border-t border-white/10 pt-3 text-xs">
              <div className="flex items-center justify-between rounded-2xl bg-[#222225] px-3.5 py-2.5">
                <div>
                  <span className="font-mono-tech text-[10px] uppercase text-[#9B9BA3]">
                    Payee UPI ID
                  </span>
                  <p className="font-mono-tech font-bold text-white">{transfer.toUpiId}</p>
                </div>
                <button
                  type="button"
                  onClick={() => copyValue('vpa', transfer.toUpiId!)}
                  className="inline-flex items-center gap-1 rounded-full bg-[#2C2C30] px-3 py-1 font-mono-tech text-[11px] font-semibold text-[#BCEBF3] hover:bg-white hover:text-[#141416]"
                >
                  {copiedField === 'vpa' ? (
                    <Check className="h-3 w-3" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  {copiedField === 'vpa' ? 'Copied' : 'Copy VPA'}
                </button>
              </div>

              <div className="flex items-center justify-between rounded-2xl bg-[#222225] px-3.5 py-2.5">
                <div>
                  <span className="font-mono-tech text-[10px] uppercase text-[#9B9BA3]">
                    Exact Amount
                  </span>
                  <p className="font-mono-tech font-bold text-white">₹{amountDecimal}</p>
                </div>
                <button
                  type="button"
                  onClick={() => copyValue('amt', amountDecimal)}
                  className="inline-flex items-center gap-1 rounded-full bg-[#2C2C30] px-3 py-1 font-mono-tech text-[11px] font-semibold text-[#BCEBF3] hover:bg-white hover:text-[#141416]"
                >
                  {copiedField === 'amt' ? (
                    <Check className="h-3 w-3" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  {copiedField === 'amt' ? 'Copied' : 'Copy Amount'}
                </button>
              </div>

              <p className="flex items-start gap-2 pt-1 font-mono-tech text-[11px] text-[#9B9BA3]">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#BCEBF3]" />
                <span>
                  Your UPI app shows {transfer.toName}&rsquo;s bank-registered CBS legal name before
                  PIN entry. Saving QR works reliably even when browser deep-links are blocked.
                </span>
              </p>
            </div>
          </div>
        ) : (
          <div className="mt-4 rounded-[20px] bg-[#FCD866] p-3.5 font-mono-tech text-xs text-[#141416]">
            {transfer.toName} hasn&rsquo;t added a UPI ID yet (edit in Members to enable QR).
            You can still record Cash or Bank settlement below.
          </div>
        )}

        {/* Mode 3: Confirm & Record Settlement */}
        <form onSubmit={handleConfirmPaid} className="mt-4 space-y-3 border-t border-white/10 pt-4">
          <p className="font-display text-xs font-bold uppercase tracking-wider text-[#9B9BA3]">
            RECORD PAYMENT CONFIRMATION
          </p>
          <div className="grid grid-cols-3 gap-1.5 rounded-full bg-[#2C2C30] p-1">
            {(['upi', 'cash', 'bank'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMethod(m)}
                className={`rounded-full py-1.5 font-display text-xs font-bold uppercase transition ${
                  method === m
                    ? 'bg-[#C6D3C9] text-[#141416]'
                    : 'text-[#9B9BA3] hover:text-white'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <input
            type="text"
            value={refNote}
            onChange={(e) => setRefNote(e.target.value)}
            placeholder="Optional UTR / reference note"
            className="w-full rounded-full border border-white/10 bg-[#2C2C30] px-4 py-2.5 font-mono-tech text-xs text-white placeholder:text-[#9B9BA3] outline-none focus:border-[#BCEBF3]"
          />

          <div className="sticky bottom-0 -mx-5 border-t border-white/10 bg-[#222225]/95 px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full bg-[#FA6754] py-3.5 font-display text-sm font-bold uppercase tracking-wide text-[#141416] transition hover:opacity-90 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3]"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting ? 'Recording...' : 'Mark as Settled'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
