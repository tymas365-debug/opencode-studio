import { useMemo } from "react"

function seeded(seed: number) {
  return () => {
    seed = (seed * 9301 + 49297) % 233280
    return seed / 233280
  }
}

export function WinterScene() {
  const stars = useMemo(() => {
    const random = seeded(11)
    return Array.from({ length: 84 }, () => ({
      x: random() * 1600,
      y: random() * 520,
      r: 0.5 + random() * 1.6,
      delay: random() * 5,
      duration: 3.6 + random() * 3.4,
    }))
  }, [])

  const nearest = useMemo(() => {
    const random = seeded(29)
    return Array.from({ length: 16 }, () => ({ x: 1040 + random() * 520, y: 44 + random() * 26 }))
  }, [])

  return (
    <div className="winter-scene" aria-hidden="true">
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice">
        <defs>
          <radialGradient id="winter-moon">
            <stop offset="0%" stopColor="#dbeafe" stopOpacity="0.6" />
            <stop offset="42%" stopColor="#93b4e4" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#93b4e4" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="winter-hill-1" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#11203f" />
            <stop offset="100%" stopColor="#0a1226" />
          </linearGradient>
          <linearGradient id="winter-hill-2" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0d1b36" />
            <stop offset="100%" stopColor="#070e1e" />
          </linearGradient>
          <linearGradient id="winter-hill-3" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#16294c" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#080f20" />
          </linearGradient>
          <filter id="winter-soft" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="40" />
          </filter>
          <filter id="winter-glow" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* polar aurora */}
        <ellipse cx="320" cy="130" rx="440" ry="160" fill="#0f766e" opacity="0.28" filter="url(#winter-soft)" />
        <ellipse cx="1080" cy="90" rx="400" ry="140" fill="#1e40af" opacity="0.32" filter="url(#winter-soft)" />

        {/* moon */}
        <circle cx="1285" cy="170" r="190" fill="url(#winter-moon)" />
        <circle cx="1285" cy="170" r="30" fill="#eaf2ff" opacity="0.9" />

        {/* stars: only every third one animates, the rest stay still */}
        {stars.map((star, index) => {
          const animated = index % 3 === 0
          return (
            <circle
              key={index}
              cx={star.x}
              cy={star.y}
              r={star.r}
              fill="#e8f1ff"
              opacity={animated ? undefined : 0.5}
              className={animated ? "twinkle" : undefined}
              style={animated ? { animationDelay: `${star.delay}s`, animationDuration: `${star.duration}s` } : undefined}
            />
          )
        })}

        {/* far hills */}
        <path
          d="M0 636 C 220 596, 380 690, 620 690 C 900 690, 1080 588, 1300 620 C 1460 642, 1540 598, 1600 610 L1600 900 L0 900Z"
          fill="url(#winter-hill-1)"
        />
        {/* cabin with lit windows */}
        <g transform="translate(474 636)">
          <circle cx="44" cy="46" r="52" fill="#ffcf70" opacity="0.1" filter="url(#winter-soft)" />
          <path d="M-14 24 L34 -10 L82 24 Z" fill="#0c1526" />
          <rect x="0" y="22" width="68" height="46" rx="3" fill="#0a1222" />
          <rect x="12" y="34" width="13" height="13" rx="1.5" fill="#ffd27a" opacity="0.95" />
          <rect x="40" y="34" width="13" height="13" rx="1.5" fill="#ffc966" opacity="0.8" />
          <rect x="27" y="56" width="12" height="20" rx="1.5" fill="#050b18" />
          <rect x="-16" y="66" width="100" height="6" rx="3" fill="#e8f1ff" opacity="0.16" />
        </g>

        {/* mid hills */}
        <path
          d="M0 742 C 260 704, 520 784, 820 764 C 1080 746, 1320 704, 1600 764 L1600 900 L0 900Z"
          fill="url(#winter-hill-2)"
        />

        {/* firs */}
        {[
          [1210, 700, 1.15],
          [1408, 742, 0.92],
        ].map(([x, y, scale], index) => (
          <g key={index} transform={`translate(${x} ${y}) scale(${scale})`}>
            <rect x="-4" y="86" width="8" height="20" rx="2" fill="#0a1120" />
            <path d="M0 0 L-24 64 H24 Z" fill="#0a1a2e" />
            <path d="M0 30 L-32 104 H32 Z" fill="#0c2138" />
            <path d="M0 66 L-40 140 H40 Z" fill="#0e2742" />
            <path d="M-18 62 h36 M-26 100 h52 M-32 136 h64" stroke="#dbeafe" strokeOpacity="0.16" strokeWidth="3" />
          </g>
        ))}

        {/* nearest hill */}
        <path
          d="M0 828 C 300 798, 700 862, 1000 842 C 1250 826, 1450 852, 1600 832 L1600 900 L0 900Z"
          fill="url(#winter-hill-3)"
        />
        <path
          d="M0 828 C 300 798, 700 862, 1000 842 C 1250 826, 1450 852, 1600 832"
          stroke="#dbeafe"
          strokeOpacity="0.12"
          strokeWidth="2"
          fill="none"
        />

        {/* garland with stockings */}
        <path d="M1120 22 C 1250 62, 1400 44, 1570 30" stroke="#26314f" strokeWidth="2" fill="none" />
        {nearest.map((dot, index) => (
          <circle key={index} cx={dot.x} cy={dot.y} r="2.4" fill="#ffd166" opacity="0.9" filter="url(#winter-glow)" />
        ))}
        {[
          [1188, 44, "#e63946"],
          [1316, 52, "#2a9d8f"],
          [1430, 46, "#f4a261"],
        ].map(([x, y, color], index) => (
          <g key={index} transform={`translate(${x} ${y}) rotate(${index % 2 === 0 ? -4 : 5}) scale(0.82)`}>
            <path d={`M-8 4 h16 v15 c0 5 4 7 8 7 4 0 6 3 6 6 0 4-3 6-6 6 H-3 c-3 0-5-2-5-5Z`} fill={color as string} opacity="0.9" />
            <rect x="-9" y="-4" width="18" height="8" rx="3" fill="#f1f5f9" opacity="0.95" />
          </g>
        ))}
      </svg>
    </div>
  )
}

