export function TravelersHero({ className = 'h-32 w-full' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 320 130"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Ground line */}
      <line x1="22" y1="120" x2="298" y2="120" stroke="#141416" strokeWidth="2.5" strokeLinecap="round" />

      {/* Character 1: Backpacker (Cyan & Charcoal) */}
      <rect x="44" y="54" width="28" height="36" rx="10" fill="#C6D3C9" stroke="#141416" strokeWidth="2.2" />
      <circle cx="58" cy="40" r="14" fill="#BCEBF3" stroke="#141416" strokeWidth="2.2" />
      <path d="M51 37 H65" stroke="#141416" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="54" cy="39" r="2.2" fill="#141416" />
      <circle cx="62" cy="39" r="2.2" fill="#141416" />
      <path d="M52 90 L48 120 M64 90 L68 120" stroke="#141416" strokeWidth="3" strokeLinecap="round" />
      {/* Raised flag/balloon */}
      <line x1="36" y1="74" x2="36" y2="34" stroke="#141416" strokeWidth="2" />
      <ellipse cx="36" cy="26" rx="11" ry="13" fill="#FCD866" stroke="#141416" strokeWidth="2.2" />

      {/* Character 2: Trip Leader with Map (Yellow & White) */}
      <path d="M108 48 C108 30 144 30 144 48 L148 92 H104 Z" fill="#FCD866" stroke="#141416" strokeWidth="2.2" />
      <circle cx="126" cy="36" r="15" fill="#FFFFFF" stroke="#141416" strokeWidth="2.2" />
      <path d="M113 28 Q126 14 139 28" fill="#141416" />
      <rect x="118" y="34" width="7" height="5" rx="1.5" fill="#141416" />
      <rect x="128" y="34" width="7" height="5" rx="1.5" fill="#141416" />
      <line x1="125" y1="36" x2="128" y2="36" stroke="#141416" strokeWidth="2" />
      {/* Map held in hand */}
      <polygon points="104,68 124,62 124,84 104,90" fill="#BCEBF3" stroke="#141416" strokeWidth="2" />
      <polygon points="124,62 142,68 142,90 124,84" fill="#D7F4F9" stroke="#141416" strokeWidth="2" />
      <path d="M116 92 L114 120 M136 92 L138 120" stroke="#141416" strokeWidth="3.2" strokeLinecap="round" />

      {/* Character 3: Photographer Friend (Periwinkle & Coral) */}
      <rect x="172" y="42" width="42" height="52" rx="18" fill="#7B7FF6" stroke="#141416" strokeWidth="2.2" />
      <circle cx="193" cy="29" r="13" fill="#BCEBF3" stroke="#141416" strokeWidth="2.2" />
      <path d="M186 24 L193 12 L200 24 Z" fill="#FCD866" stroke="#141416" strokeWidth="2" />
      <circle cx="189" cy="29" r="2" fill="#141416" />
      <circle cx="197" cy="29" r="2" fill="#141416" />
      <rect x="181" y="56" width="24" height="16" rx="4" fill="#FFFFFF" stroke="#141416" strokeWidth="2" />
      <circle cx="193" cy="64" r="5" fill="#FA6754" stroke="#141416" strokeWidth="1.8" />
      <path d="M184 94 L182 120 M202 94 L204 120" stroke="#141416" strokeWidth="3.2" strokeLinecap="round" />

      {/* Character 4: Late Joiner waving (Sage & Yellow) */}
      <rect x="238" y="52" width="32" height="40" rx="14" fill="#C6D3C9" stroke="#141416" strokeWidth="2.2" />
      <circle cx="254" cy="36" r="14" fill="#FCD866" stroke="#141416" strokeWidth="2.2" />
      <circle cx="249" cy="35" r="2" fill="#141416" />
      <circle cx="259" cy="35" r="2" fill="#141416" />
      <path d="M249 41 Q254 45 259 41" stroke="#141416" strokeWidth="2" strokeLinecap="round" />
      <path d="M270 62 Q284 48 282 32" stroke="#141416" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="282" cy="26" r="8" fill="#BCEBF3" stroke="#141416" strokeWidth="2" />
      <path d="M246 92 L244 120 M262 92 L264 120" stroke="#141416" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
