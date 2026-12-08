export function TripSplitLogo({
  size = 44,
  showWordmark = false,
  darkInk = false,
}: {
  size?: number;
  showWordmark?: boolean;
  darkInk?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="TripSplit logo"
        className="shrink-0"
      >
        {/* Outer Sage Badge */}
        <circle cx="32" cy="32" r="30" fill="#C6D3C9" stroke="#141416" strokeWidth="3" />

        {/* Inner Split Bento Quadrants */}
        <path
          d="M12 32C12 20.954 20.954 12 32 12V32H12Z"
          fill="#FA6754"
          stroke="#141416"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <path
          d="M32 12C43.046 12 52 20.954 52 32H32V12Z"
          fill="#7B7FF6"
          stroke="#141416"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <path
          d="M32 32H52C52 43.046 43.046 52 32 52V32Z"
          fill="#BCEBF3"
          stroke="#141416"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <path
          d="M12 32H32V52C20.954 52 12 43.046 12 32Z"
          fill="#FCD866"
          stroke="#141416"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />

        {/* Route Path Splitting Across Stops */}
        <path
          d="M21 43L32 32L43 21"
          stroke="#141416"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M21 21L32 32L43 43"
          stroke="#141416"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Center Settlement Hub */}
        <circle cx="32" cy="32" r="7.5" fill="#FFFFFF" stroke="#141416" strokeWidth="3" />
        <circle cx="32" cy="32" r="2.6" fill="#141416" />

        {/* Endpoint Route Nodes */}
        <circle cx="21" cy="21" r="3.5" fill="#FFFFFF" stroke="#141416" strokeWidth="2.2" />
        <circle cx="43" cy="21" r="3.5" fill="#FFFFFF" stroke="#141416" strokeWidth="2.2" />
        <circle cx="21" cy="43" r="3.5" fill="#FFFFFF" stroke="#141416" strokeWidth="2.2" />
        <circle cx="43" cy="43" r="3.5" fill="#FFFFFF" stroke="#141416" strokeWidth="2.2" />
      </svg>

      {showWordmark && (
        <span
          className={`font-display text-xl font-bold uppercase tracking-[-0.02em] ${
            darkInk ? 'text-[#141416]' : 'text-white'
          }`}
        >
          TRIPSPLIT
        </span>
      )}
    </span>
  );
}
