/** Small snowman ornament used by the New Year theme. */
export function Snowman({ size = 44, className = "" }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 100 120" width={size} height={(size * 120) / 100} className={className} aria-hidden="true">
      <ellipse cx="50" cy="112" rx="34" ry="6" fill="rgba(0,0,0,0.35)" />
      <circle cx="50" cy="88" r="26" fill="#dfe9f9" opacity="0.95" />
      <circle cx="50" cy="56" r="19" fill="#eaf2ff" opacity="0.97" />
      <circle cx="50" cy="33" r="14" fill="#f4f9ff" />
      <circle cx="45" cy="30" r="1.8" fill="#13203a" />
      <circle cx="55" cy="30" r="1.8" fill="#13203a" />
      <path d="M50 34 l10 3.4 l-10 3 Z" fill="#ff8f3c" />
      <path d="M38 44 q12 8 24 0" stroke="#c0392b" strokeWidth="4.5" fill="none" strokeLinecap="round" />
      <path d="M43 66 h14 M43 74 h14" stroke="#c9d7ea" strokeWidth="3" strokeLinecap="round" />
      <path d="M30 54 h-12 M70 54 h12" stroke="#7c5230" strokeWidth="3" strokeLinecap="round" />
      <path d="M28 40 L50 20 L72 40 Z" fill="#0f223d" />
      <rect x="26" y="38" width="48" height="6" rx="3" fill="#0f223d" />
    </svg>
  )
}
