/** LINØX delivery van artwork used on the order route. */
export function DeliveryVan() {
  return (
    <svg
      viewBox="0 0 240 112"
      className="ord-van-svg"
      role="img"
      aria-label="LINØX delivery van"
    >
      <defs>
        <linearGradient id="linoxVanBody" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="62%" stopColor="#F2F5F7" />
          <stop offset="100%" stopColor="#DCE6EA" />
        </linearGradient>
        <linearGradient id="linoxVanGlass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#262D31" />
          <stop offset="100%" stopColor="#161A1C" />
        </linearGradient>
      </defs>
      {/* Ground shadow */}
      <ellipse
        cx="118"
        cy="99"
        rx="96"
        ry="6"
        fill="rgba(22, 26, 28, 0.18)"
      />
      {/* Van Cargo + Cab Body */}
      <path
        d="M22 30 H152 C163 30 172 34 180 44 L199 64 C205 69 208 75 208 82 V86 C208 89 205 91 202 91 H24 C19 91 16 88 16 83 V36 C16 32 19 30 22 30 Z"
        fill="url(#linoxVanBody)"
        stroke="#161A1C"
        strokeWidth="2.2"
      />
      {/* Subtle panel seam lines */}
      <line
        x1="96"
        y1="32"
        x2="96"
        y2="89"
        stroke="#C4D6DB"
        strokeWidth="1.5"
      />
      <line
        x1="146"
        y1="32"
        x2="146"
        y2="89"
        stroke="#C4D6DB"
        strokeWidth="1.5"
      />
      {/* Cab Window */}
      <path
        d="M152 38 H172 L189 58 H152 Z"
        fill="url(#linoxVanGlass)"
      />
      {/* LINØX Brand Monogram on Cargo Side */}
      <text
        x="42"
        y="62"
        fill="#161A1C"
        fontFamily="Bodoni Moda, Georgia, serif"
        fontSize="15"
        fontWeight="600"
        letterSpacing="3"
      >
        LINØX
      </text>
      {/* Tail lamp & Headlight */}
      <rect x="16" y="62" width="4" height="16" rx="1.5" fill="#9E2A2B" />
      <rect x="203" y="70" width="5" height="9" rx="2" fill="#F59E0B" />
      {/* Bottom trim */}
      <rect x="20" y="85" width="184" height="4" rx="2" fill="#161A1C" />
      {/* Rear Wheel */}
      <g>
        <circle cx="60" cy="89" r="15" fill="#161A1C" />
        <circle cx="60" cy="89" r="9" fill="#EAEDF1" />
        <circle cx="60" cy="89" r="4" fill="#161A1C" />
      </g>
      {/* Front Wheel */}
      <g>
        <circle cx="172" cy="89" r="15" fill="#161A1C" />
        <circle cx="172" cy="89" r="9" fill="#EAEDF1" />
        <circle cx="172" cy="89" r="4" fill="#161A1C" />
      </g>
    </svg>
  );
}
