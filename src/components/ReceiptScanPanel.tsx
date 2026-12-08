'use client';

import { Camera, Sparkles, Wand2 } from 'lucide-react';
import { useRef } from 'react';

interface ReceiptScanPanelProps {
  nlText: string;
  nlLoading: boolean;
  scanLoading: boolean;
  scanNotice: string | null;
  highlightScanner?: boolean;
  onNlTextChange: (text: string) => void;
  onRunNlDraft: () => void;
  onUploadReceipt: (file: File) => void;
}

export function ReceiptScanPanel({
  nlText,
  nlLoading,
  scanLoading,
  scanNotice,
  highlightScanner = false,
  onNlTextChange,
  onRunNlDraft,
  onUploadReceipt,
}: ReceiptScanPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="mt-4 space-y-2.5">
      <div className="flex flex-wrap items-center gap-2 rounded-[20px] border border-white/10 bg-[#2C2C30] p-2.5">
        <Sparkles className="ml-1 h-4 w-4 shrink-0 text-[#BCEBF3]" />
        <input
          type="text"
          value={nlText}
          onChange={(e) => onNlTextChange(e.target.value)}
          placeholder='Quick draft: "Riya paid 2400 for Jaipur dinner"'
          aria-label="Quick natural-language expense draft"
          className="min-w-0 flex-1 bg-transparent font-mono-tech text-xs text-white placeholder:text-[#A8A8B3] outline-none"
        />
        <button
          type="button"
          onClick={onRunNlDraft}
          disabled={nlLoading || !nlText.trim()}
          className="inline-flex items-center gap-1 rounded-full bg-[#BCEBF3] px-3 py-1.5 font-display text-[11px] font-bold uppercase text-[#141416] transition hover:bg-white disabled:opacity-50"
        >
          <Wand2 className="h-3 w-3" />
          {nlLoading ? 'Parsing...' : 'Fill'}
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onUploadReceipt(file);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={scanLoading}
          className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 font-display text-[11px] font-bold uppercase text-[#141416] transition disabled:opacity-50 ${
            highlightScanner ? 'bg-[#FCD866]' : 'bg-[#C6D3C9] hover:bg-white'
          }`}
        >
          <Camera className="h-3.5 w-3.5" />
          {scanLoading ? 'Scanning...' : 'Scan Bill / Receipt'}
        </button>
      </div>

      {scanNotice && (
        <p
          role="status"
          className="rounded-2xl bg-[#BCEBF3] px-3.5 py-2 font-mono-tech text-[11px] font-medium text-[#141416]"
        >
          {scanNotice}
        </p>
      )}
    </div>
  );
}
