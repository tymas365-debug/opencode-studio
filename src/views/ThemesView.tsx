import { Check, Shuffle, Snowflake, Sparkles } from "lucide-react"
import { useTheme } from "../lib/theme"
import { THEMES, type ThemeDef } from "../lib/themes"
import { t } from "../lib/i18n"


function preview(theme: ThemeDef): string {
  const [auroraA, auroraB, auroraC] = theme.aurora
  return [
    `radial-gradient(130% 100% at 88% -10%, ${auroraA}66, transparent 62%)`,
    `radial-gradient(120% 110% at 0% 120%, ${auroraB}4d, transparent 70%)`,
    `radial-gradient(80% 70% at 55% 60%, ${auroraC}2e, transparent 72%)`,
    theme.shell,
  ].join(", ")
}

/** Tiny winter scene used as the New Year card preview. */
function HolidayPreview() {
  return (
    <svg viewBox="0 0 640 104" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false" className="absolute inset-0 size-full">
      <defs>
        <radialGradient id="hp-moon">
          <stop offset="0%" stopColor="#dbeafe" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#93b4e4" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="hp-hill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#16294c" />
          <stop offset="100%" stopColor="#070d1c" />
        </linearGradient>
      </defs>
      <circle cx="520" cy="26" r="54" fill="url(#hp-moon)" />
      <circle cx="520" cy="26" r="9" fill="#eaf2ff" opacity="0.9" />
      {[
        [70, 18],
        [140, 30],
        [210, 12],
        [300, 24],
        [380, 16],
        [450, 34],
        [590, 20],
      ].map(([x, y], index) => (
        <circle
          key={index}
          cx={x}
          cy={y}
          r={1.2}
          fill="#e8f1ff"
          className="twinkle"
          style={{ animationDelay: `${index * 0.4}s` }}
        />
      ))}
      <path d="M0 74 C 90 62, 180 84, 300 80 C 420 76, 540 62, 640 78 L640 104 L0 104Z" fill="url(#hp-hill)" />
      <path d="M0 88 C 140 82, 320 96, 470 88 C 560 84, 600 90, 640 88 L640 104 L0 104Z" fill="#0b1526" opacity="0.9" />
      {/* firs */}
      <g transform="translate(560 66)">
        <path d="M0 0 L-10 26 H10 Z" fill="#0c2138" />
        <path d="M0 12 L-13 38 H13 Z" fill="#0e2742" />
      </g>
      {/* snowman */}
      <g transform="translate(330 70) scale(0.42)">
        <circle cx="0" cy="52" r="34" fill="#dfe9f9" opacity="0.92" />
        <circle cx="0" cy="14" r="25" fill="#eef4ff" />
        <circle cx="0" cy="-12" r="17" fill="#f4f9ff" />
        <circle cx="-6" cy="-16" r="2.2" fill="#13203a" />
        <circle cx="6" cy="-16" r="2.2" fill="#13203a" />
        <path d="M0 -10 l14 5 l-14 4 Z" fill="#ff8f3c" />
        <path d="M-24 4 q24 12 48 0" stroke="#c0392b" strokeWidth="6" fill="none" strokeLinecap="round" />
      </g>
      {/* stockings */}
      {[
        [110, 6, "#e63946"],
        [160, 10, "#2a9d8f"],
        [210, 4, "#f4a261"],
      ].map(([x, y, color], index) => (
        <g key={index} transform={`translate(${x} ${y})`}>
          <path d="M0 23 h12 v11 c0 3 2 5 5 5 3 0 4 2 4 4 0 3-2 4-4 4 H3 c-2 0-3-1-3-3Z" fill={color as string} opacity="0.92" />
          <rect x="-1" y="19" width="14" height="5" rx="2" fill="#f1f5f9" />
        </g>
      ))}
      <path d="M100 22 C 160 30, 210 26, 260 22" stroke="#33405e" strokeWidth="1.4" fill="none" />
    </svg>
  )
}

function ThemeCard({ theme, active, onPick }: { theme: ThemeDef; active: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={active}
      className={`group relative block w-full overflow-hidden rounded-2xl border text-left transition-[transform,border-color,background-color] duration-300 hover:-translate-y-0.5 ${
        active ? "border-accent/50 shadow-[0_18px_44px_-26px_var(--color-accent)]" : "border-line hover:border-white/25"
      }`}
    >
      <div className="relative h-[104px] w-full overflow-hidden" style={{ background: preview(theme) }}>
        {theme.holiday ? (
          <HolidayPreview />
        ) : (
          <div className="absolute inset-0 flex gap-2 p-3">
            <div className="hidden w-9 shrink-0 flex-col gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] p-1.5 sm:flex">
              <span className="size-3 rounded-[4px]" style={{ background: theme.accent }} />
              <span className="h-1.5 rounded-full bg-white/20" />
              <span className="h-1.5 rounded-full bg-white/10" />
              <span className="h-1.5 rounded-full bg-white/10" />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] p-2 backdrop-blur-sm">
              <div className="flex items-center gap-1.5">
                <span className="h-1.5 w-10 rounded-full" style={{ background: theme.accent }} />
                <span className="h-1.5 w-6 rounded-full bg-white/15" />
                <span className="ml-auto h-3 w-8 rounded-md" style={{ background: theme.accent, opacity: 0.85 }} />
              </div>
              <span className="h-2 w-[72%] rounded-full bg-white/18" />
              <span className="h-1.5 w-[52%] rounded-full bg-white/10" />
              <span className="mt-auto h-3 w-16 rounded-md" style={{ background: theme.soft, opacity: 0.55 }} />
            </div>
          </div>
        )}

        {theme.holiday && (
          <div className="absolute right-3 top-3 flex items-center gap-1 rounded-full border border-white/20 bg-black/35 px-2 py-0.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-white/85">
            <Snowflake size={10} /> {t(" сезонная ")}</div>
        )}

        {active && (
          <span className="absolute bottom-3 right-3 grid size-6 place-items-center rounded-full bg-accent text-on-accent shadow-lg">
            <Check size={13} strokeWidth={3} />
          </span>
        )}
      </div>

      <div className="bg-white/[0.05] p-3 backdrop-blur-md">
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-medium text-text">{theme.name}</span>
          <span className="ml-auto flex gap-1">
            <span className="size-2.5 rounded-full" style={{ background: theme.accent }} />
            <span className="size-2.5 rounded-full" style={{ background: theme.soft }} />
            <span className="size-2.5 rounded-full border border-white/15" style={{ background: theme.shell }} />
          </span>
        </div>
        <p className="mt-0.5 text-[11px] leading-snug text-faint">{theme.hint}</p>
      </div>
    </button>
  )
}

export function ThemesView() {
  const { theme, setTheme } = useTheme()

  const shuffle = () => {
    const others = THEMES.filter((item) => item.id !== theme)
    setTheme(others[Math.floor(Math.random() * others.length)].id)
  }

  return (
    <div className="scroll-area min-h-0 flex-1 overflow-y-auto px-6 pb-6 xl:px-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-faint">
          <Sparkles size={11} /> {THEMES.length} {t(" палитр · применяется сразу ")}</div>
        <button
          type="button"
          onClick={shuffle}
          className="flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white/[0.03] px-2.5 text-[12px] text-muted transition-colors hover:border-white/25 hover:text-text"
        >
          <Shuffle size={12} />
          {t(" Случайная ")}</button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {THEMES.map((item, index) => (
          <div
            key={item.id}
            className={item.holiday ? "sm:col-span-2" : ""}
            style={{ animation: `rise-in 0.42s cubic-bezier(0.22,1,0.36,1) ${index * 0.03}s both` }}
          >
            <ThemeCard theme={item} active={item.id === theme} onPick={() => setTheme(item.id)} />
          </div>
        ))}
      </div>

      <p className="mt-4 max-w-[70ch] px-1 font-mono text-[11px] leading-relaxed text-faint">
        {t(" Палитра меняет акцент, фон и аврору — вёрстка и стекло остаются те же. Выбор запоминается и применяется до первой отрисовки, без вспышки чужой темы. ")}</p>
    </div>
  )
}

