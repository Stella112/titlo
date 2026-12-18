/** Titlo's own illustrations: plain SVG, no outside images. Decorative, so hidden from screen readers. */
const svg = { "aria-hidden": true, focusable: false, className: "art" } as const;
export const BikeArt = () => (
  <svg viewBox="0 0 160 120" {...svg}>
    <ellipse cx="80" cy="108" rx="62" ry="6" fill="#eee8d8" />
    {[36, 124].map((x) => <g key={x}><circle cx={x} cy="82" r="24" fill="#484642" /><circle cx={x} cy="82" r="16" fill="#d9d4c6" /><circle cx={x} cy="82" r="5" fill="#545250" /></g>)}
    <path d="M36 82 58 50h34l32 32M58 50l18 32h20l-4-32M106 30l18 52" fill="none" stroke="#545250" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M62 52c2-14 14-18 26-18 12 0 18 6 18 14l-10 8H70z" fill="#1f7a5a" /><path d="M70 42c4-5 12-5 20-4" stroke="#7cc4a6" strokeWidth="4" strokeLinecap="round" fill="none" />
    <path d="M28 46c10-6 26-4 38 2l-2 7H34c-5 0-8-5-6-9z" fill="#484642" /><path d="M94 26h18" stroke="#484642" strokeWidth="6" strokeLinecap="round" /><circle cx="114" cy="40" r="7" fill="#f4c65b" stroke="#545250" strokeWidth="3" />
    <rect x="70" y="64" width="24" height="18" rx="5" fill="#b9b3a3" />
  </svg>
);
export const LedgerArt = () => (
  <svg viewBox="0 0 160 120" {...svg}>
    <ellipse cx="80" cy="110" rx="56" ry="6" fill="#eee8d8" />
    <rect x="34" y="22" width="92" height="84" rx="12" fill="#1f7a5a" /><rect x="42" y="14" width="84" height="84" rx="10" fill="#fff" stroke="#d9d4c6" strokeWidth="2" />
    {[70, 46, 58, 34].map((h, i) => <rect key={i} x={54 + i * 17} y={88 - h * 0.6} width="10" height={h * 0.6} rx="4" fill={i === 0 ? "#1f7a5a" : i === 2 ? "#f4c65b" : "#b9dccd"} />)}
    <path d="M54 28h34M54 36h20" stroke="#b9b3a3" strokeWidth="4" strokeLinecap="round" /><circle cx="120" cy="92" r="17" fill="#f4c65b" stroke="#fff" strokeWidth="4" /><path d="m113 92 5 5 9-10" fill="none" stroke="#545250" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
export const CodeArt = () => (
  <svg viewBox="0 0 160 120" {...svg}>
    <ellipse cx="80" cy="110" rx="60" ry="6" fill="#eee8d8" />
    <rect x="22" y="18" width="116" height="82" rx="12" fill="#484642" /><path d="M22 36h116" stroke="#605d57" strokeWidth="2" /><circle cx="34" cy="27" r="3" fill="#e2806f" /><circle cx="44" cy="27" r="3" fill="#f4c65b" /><circle cx="54" cy="27" r="3" fill="#7cc4a6" />
    <path d="m48 52-12 12 12 12M112 52l12 12-12 12" fill="none" stroke="#7cc4a6" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /><path d="m88 48-16 32" stroke="#f4c65b" strokeWidth="5" strokeLinecap="round" />
  </svg>
);
export const SunArt = () => (
  <svg viewBox="0 0 160 120" {...svg}>
    <ellipse cx="80" cy="110" rx="58" ry="6" fill="#eee8d8" /><circle cx="120" cy="30" r="15" fill="#f4c65b" />
    <path d="M80 78v28M62 106h36" stroke="#545250" strokeWidth="6" strokeLinecap="round" /><path d="M44 34h66l18 50H26z" fill="#2f5f8f" stroke="#484642" strokeWidth="4" strokeLinejoin="round" />
    <path d="M38 51h78M32 67h90M66 34l-6 50M88 34l6 50" stroke="#9cc0df" strokeWidth="2.5" />
  </svg>
);
