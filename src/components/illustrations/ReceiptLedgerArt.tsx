export function ReceiptLedgerArt({ className = 'h-32 w-full' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 300 130"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <line x1="28" y1="120" x2="272" y2="120" stroke="#141416" strokeWidth="2.5" strokeLinecap="round" />

      {/* Decorative clouds / foliage */}
      <circle cx="70" cy="48" r="18" fill="#FA6754" stroke="#141416" strokeWidth="2.2" />
      <circle cx="88" cy="42" r="14" fill="#FCD866" stroke="#141416" strokeWidth="2.2" />
      <circle cx="222" cy="46" r="16" fill="#7B7FF6" stroke="#141416" strokeWidth="2.2" />

      {/* Suitcase Vault Box */}
      <rect x="76" y="48" width="84" height="58" rx="12" fill="#FFFFFF" stroke="#141416" strokeWidth="2.4" />
      <path d="M104 48 V38 C104 34 132 34 132 38 V48" stroke="#141416" strokeWidth="2.4" />
      <rect x="90" y="60" width="56" height="34" rx="6" fill="#BCEBF3" stroke="#141416" strokeWidth="2" />
      {/* Rupee / Coin Notes */}
      <rect x="98" y="67" width="38" height="18" rx="4" fill="#C6D3C9" stroke="#141416" strokeWidth="1.8" />
      <circle cx="117" cy="76" r="5" fill="#FCD866" stroke="#141416" strokeWidth="1.5" />
      <path d="M98 106 L94 120 M138 106 L142 120" stroke="#141416" strokeWidth="3.2" strokeLinecap="round" />

      {/* Tall Receipt Character */}
      <path
        d="M178 30 H232 V104 L223 98 L214 104 L205 98 L196 104 L187 98 L178 104 Z"
        fill="#FCD866"
        stroke="#141416"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <line x1="190" y1="46" x2="220" y2="46" stroke="#141416" strokeWidth="2.4" strokeLinecap="round" />
      <line x1="190" y1="58" x2="214" y2="58" stroke="#141416" strokeWidth="2.4" strokeLinecap="round" />
      <line x1="190" y1="70" x2="220" y2="70" stroke="#141416" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="216" cy="82" r="7" fill="#FA6754" stroke="#141416" strokeWidth="1.8" />
      <path d="M194 102 L192 120 M216 102 L218 120" stroke="#141416" strokeWidth="3" strokeLinecap="round" />

      {/* Floating Coins */}
      <circle cx="52" cy="86" r="10" fill="#FCD866" stroke="#141416" strokeWidth="2" />
      <circle cx="256" cy="84" r="11" fill="#BCEBF3" stroke="#141416" strokeWidth="2" />
    </svg>
  );
}
