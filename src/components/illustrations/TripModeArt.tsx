export function TripModeArt({ className = 'h-32 w-full' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 300 130"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <line x1="20" y1="118" x2="280" y2="118" stroke="#141416" strokeWidth="2.5" strokeLinecap="round" />

      {/* Desert / Hill backdrop shapes */}
      <path d="M40 118 Q85 45 135 118 Z" fill="#C6D3C9" stroke="#141416" strokeWidth="2.2" />
      <path d="M150 118 Q205 32 260 118 Z" fill="#7B7FF6" stroke="#141416" strokeWidth="2.2" />

      {/* Stylized Express Train / Camper Body */}
      <rect x="64" y="54" width="136" height="52" rx="18" fill="#FFFFFF" stroke="#141416" strokeWidth="2.5" />
      <rect x="80" y="66" width="28" height="20" rx="6" fill="#BCEBF3" stroke="#141416" strokeWidth="2" />
      <rect x="116" y="66" width="28" height="20" rx="6" fill="#BCEBF3" stroke="#141416" strokeWidth="2" />
      <path d="M152 66 H178 C186 66 190 74 190 86 H152 Z" fill="#FA6754" stroke="#141416" strokeWidth="2" />
      <circle cx="96" cy="108" r="10" fill="#141416" />
      <circle cx="96" cy="108" r="4" fill="#FCD866" />
      <circle cx="168" cy="108" r="10" fill="#141416" />
      <circle cx="168" cy="108" r="4" fill="#FCD866" />

      {/* Compass Pin Badge */}
      <circle cx="236" cy="48" r="18" fill="#FA6754" stroke="#141416" strokeWidth="2.2" />
      <polygon points="236,35 242,48 236,61 230,48" fill="#FFFFFF" stroke="#141416" strokeWidth="1.6" />
      <circle cx="236" cy="48" r="2.5" fill="#141416" />
    </svg>
  );
}
