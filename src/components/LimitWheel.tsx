import { motion } from "motion/react"
import { useCountUp } from "../hooks/useCountUp"
import { t } from "../lib/i18n"


export interface WheelRing {
  key: string
  label: string
  /** Share of the limit already spent, 0–100. */
  used: number
  resetsAt?: number
  hint?: string
}

interface LimitWheelProps {
  rings: WheelRing[]
  size?: number
  caption: string
  centerLabel?: string
  footer?: React.ReactNode
}

function tone(used: number): { stroke: string; text: string } {
  if (used >= 90) return { stroke: "#fb7185", text: "text-bad" }
  if (used >= 70) return { stroke: "#fbbf24", text: "text-warn" }
  return { stroke: "var(--color-accent)", text: "text-ok" }
}

function until(timestamp?: number): string {
  if (!timestamp) return ""
  const diff = timestamp - Date.now()
  if (diff <= 0) return t("сброс")
  const hours = Math.floor(diff / 3_600_000)
  if (hours >= 24) return t("через {n} дн", { n: Math.floor(hours / 24) })
  if (hours >= 1) return t("через {n} ч", { n: hours })
  return t("через {n} мин", { n: Math.max(1, Math.round(diff / 60_000)) })
}

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(100, value))
}

export function LimitWheel({ rings, size = 232, caption, centerLabel = t("осталось"), footer }: LimitWheelProps) {
  const primary = rings[0]
  const used = clampPercent(primary?.used ?? 0)
  const remaining = 100 - used
  const animatedRemaining = useCountUp(remaining)
  const stroke = tone(used)

  const strokeWidth = 9
  const gap = 15
  const center = size / 2

  return (
    <div className="flex flex-col items-center">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${caption}: ${remaining.toFixed(0)}% ${centerLabel}`}>
          <defs>
            <linearGradient id="wheel-main" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" style={{ stopColor: stroke.stroke }} />
              <stop offset="100%" style={{ stopColor: "var(--color-accent-soft)" }} />
            </linearGradient>
            <linearGradient id="wheel-soft" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="rgba(255,255,255,0.42)" />
              <stop offset="100%" stopColor="rgba(255,255,255,0.12)" />
            </linearGradient>
          </defs>

          {rings.map((ring, index) => {
            const radius = center - strokeWidth / 2 - index * gap
            const circumference = 2 * Math.PI * radius
            const value = clampPercent(ring.used)
            // The centre and the caption talk about what is left, so the arc must too.
            const dash = ((100 - value) / 100) * circumference
            return (
              <g key={ring.key} transform={`rotate(-90 ${center} ${center})`}>
                <circle
                  cx={center}
                  cy={center}
                  r={radius}
                  fill="none"
                  stroke="rgba(255,255,255,0.07)"
                  strokeWidth={strokeWidth}
                />
                <motion.circle
                  cx={center}
                  cy={center}
                  r={radius}
                  fill="none"
                  stroke={index === 0 ? "url(#wheel-main)" : "url(#wheel-soft)"}
                  strokeWidth={index === 0 ? strokeWidth : strokeWidth - 2}
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  initial={{ strokeDashoffset: circumference }}
                  animate={{ strokeDashoffset: circumference - dash }}
                  transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1], delay: 0.08 * index }}
                />
              </g>
            )
          })}

          <text
            x={center}
            y={center - 6}
            textAnchor="middle"
            className="fill-text"
            style={{ fontSize: 40, fontWeight: 600, letterSpacing: "-0.03em", fontFamily: "var(--font-display)" }}
          >
            {Math.round(animatedRemaining)}%
          </text>
          <text
            x={center}
            y={center + 18}
            textAnchor="middle"
            style={{ fontSize: 9.5, letterSpacing: "0.16em", textTransform: "uppercase", fill: "rgba(168,164,180,0.9)", fontFamily: "var(--font-mono)" }}
          >
            {centerLabel}
          </text>
        </svg>
      </div>

      <div className="mt-1 text-center">
        <div className="eyebrow">{caption}</div>
        <div className="mt-1 flex items-center justify-center gap-2 font-mono text-[11px] text-faint">
          <span>{t("использовано ")}{used.toFixed(0)}%</span>
          {primary?.resetsAt ? (
            <>
              <span className="size-0.5 rounded-full bg-faint/60" />
              <span>{t("сброс ")}{until(primary.resetsAt)}</span>
            </>
          ) : null}
        </div>
      </div>

      {rings.length > 1 && (
        <div className="mt-4 w-full space-y-2">
          {rings.map((ring, index) => {
            const value = clampPercent(ring.used)
            return (
              <div key={ring.key} className="flex items-center gap-2">
                <span
                  className="size-1.5 shrink-0 rounded-full"
                  style={{ background: index === 0 ? "var(--color-accent)" : "rgba(255,255,255,0.35)" }}
                />
                <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted">{ring.label}</span>
                <span className="shrink-0 font-mono text-[10.5px] text-faint">{value.toFixed(0)}%</span>
                <span className="w-12 shrink-0 text-right font-mono text-[11px] text-faint">
                  {ring.resetsAt ? until(ring.resetsAt) : ring.hint ?? ""}
                </span>
              </div>
            )
          })}
        </div>
      )}

      {footer && <div className="mt-3 w-full">{footer}</div>}
    </div>
  )
}
