/* ============================================================================
   SeasonalArt — small decorative SVG pieces shared by the hero and the
   greeting pop-up. All are aria-hidden.
   ============================================================================ */

export function Bauble({ color, shade, string = 40, size = 34, className, style }) {
  const id = `b${color.replace('#', '')}${size}${string}`;
  const total = string + size + 8;
  return (
    <svg
      className={className}
      style={style}
      width={size}
      height={total}
      viewBox={`0 0 ${size} ${total}`}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient id={id} cx="35%" cy="30%" r="75%">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.85" />
          <stop offset="0.28" stopColor={color} />
          <stop offset="1" stopColor={shade} />
        </radialGradient>
      </defs>
      <line
        x1={size / 2}
        y1="0"
        x2={size / 2}
        y2={string}
        stroke="#c9a24a"
        strokeWidth="1.2"
        opacity="0.8"
      />
      <rect x={size / 2 - 4} y={string - 1} width="8" height="7" rx="1.5" fill="#c9a24a" />
      <circle cx={size / 2} cy={string + 6 + size / 2 - 3} r={size / 2 - 2} fill={`url(#${id})`} />
    </svg>
  );
}

export function Sparkle({ size = 14, className, style }) {
  return (
    <svg
      className={className}
      style={style}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M12 0 L14.4 9.6 L24 12 L14.4 14.4 L12 24 L9.6 14.4 L0 12 L9.6 9.6 Z"
        fill="currentColor"
      />
    </svg>
  );
}

/** Snowflake with six arms. */
export function Snowflake({ size = 18, className }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7" />
      <path d="M12 5l-2-2M12 5l2-2M12 19l-2 2M12 19l2 2M5.5 8.5H3M5.5 8.5l-1-2.6M18.5 15.5H21M18.5 15.5l1 2.6M5.5 15.5H3M5.5 15.5l-1 2.6M18.5 8.5H21M18.5 8.5l1-2.6" />
    </svg>
  );
}

/** A garland with hanging ornaments (Christmas) or starbursts (New Year) for the top of a card. */
export function CardGarland({ season }) {
  if (season === 'newyear') {
    return (
      <svg
        className="sbc-card-garland"
        viewBox="0 0 440 96"
        preserveAspectRatio="xMidYMin slice"
        aria-hidden="true"
        focusable="false"
      >
        <g stroke="#d8b560" strokeWidth="1.6" strokeLinecap="round" fill="none">
          <g transform="translate(70 44)">
            <path d="M0-26V-12M0 12V26M-26 0H-12M12 0H26M-18-18l9 9M9 9l9 9M18-18l-9 9M-9 9l-9 9" />
          </g>
          <g transform="translate(220 34)">
            <path d="M0-30V-14M0 14V30M-30 0H-14M14 0H30M-21-21l11 11M10 10l11 11M21-21l-11 11M-10 10l-11 11" />
          </g>
          <g transform="translate(370 48)">
            <path d="M0-22V-10M0 10V22M-22 0H-10M10 0H22M-15-15l8 8M7 7l8 8M15-15l-8 8M-7 7l-8 8" />
          </g>
        </g>
        <g fill="#f1e2b0">
          <circle cx="140" cy="26" r="2.4" />
          <circle cx="300" cy="60" r="2.4" />
          <circle cx="24" cy="70" r="2" />
          <circle cx="418" cy="22" r="2" />
          <circle cx="160" cy="72" r="1.8" />
          <circle cx="282" cy="18" r="1.8" />
        </g>
      </svg>
    );
  }

  return (
    <svg
      className="sbc-card-garland"
      viewBox="0 0 440 96"
      preserveAspectRatio="xMidYMin slice"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M-10 10 Q 60 54 125 22 T 250 20 T 380 24 T 450 10"
        fill="none"
        stroke="#1d6b49"
        strokeWidth="7"
        strokeLinecap="round"
        opacity="0.9"
      />
      <path
        d="M-10 10 Q 60 54 125 22 T 250 20 T 380 24 T 450 10"
        fill="none"
        stroke="#2f8f63"
        strokeWidth="2"
        strokeDasharray="3 7"
        strokeLinecap="round"
      />
      {[
        { x: 46, y: 36, c: '#a82338' },
        { x: 130, y: 24, c: '#c9a24a' },
        { x: 220, y: 22, c: '#a82338' },
        { x: 312, y: 26, c: '#c9a24a' },
        { x: 394, y: 30, c: '#a82338' },
      ].map((b) => (
        <g key={b.x}>
          <line x1={b.x} y1={b.y} x2={b.x} y2={b.y + 14} stroke="#c9a24a" strokeWidth="1.2" />
          <circle cx={b.x} cy={b.y + 22} r="9" fill={b.c} />
          <circle cx={b.x - 3} cy={b.y + 19} r="2.6" fill="#ffffff" opacity="0.75" />
        </g>
      ))}
      <g fill="#a82338">
        <circle cx="88" cy="34" r="2.6" />
        <circle cx="92" cy="37" r="2.6" />
        <circle cx="86" cy="38" r="2.6" />
        <circle cx="350" cy="30" r="2.6" />
        <circle cx="354" cy="33" r="2.6" />
        <circle cx="348" cy="34" r="2.6" />
      </g>
    </svg>
  );
}
