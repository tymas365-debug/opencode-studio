import type { LucideIcon } from "lucide-react"

interface StatCardProps {
  label: string
  value: string
  unit?: string
  hint?: string
  delta?: { value: string; tone: "up" | "down" | "flat" }
  icon: LucideIcon
  accent?: string
}

export function StatCard({ label, value, unit, hint, delta, icon: Icon, accent }: StatCardProps) {
  return (
    <div className="glass group relative overflow-hidden rounded-2xl p-5 transition-transform duration-300 hover:-translate-y-0.5">
      {accent && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -top-14 size-32 rounded-full opacity-40 blur-3xl transition-opacity duration-300 group-hover:opacity-70"
          style={{ background: accent }}
        />
      )}
      <div className="relative flex items-start justify-between">
        <span className="eyebrow">{label}</span>
        <span className="grid size-7 place-items-center rounded-lg border border-line bg-white/[0.05] text-muted">
          <Icon size={13} strokeWidth={1.9} />
        </span>
      </div>
      <div className="relative mt-4 flex items-baseline gap-1.5">
        <span className="font-display text-[28px] font-semibold leading-none tracking-[-0.02em] text-text">
          {value}
        </span>
        {unit && <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-faint">{unit}</span>}
      </div>
      <div className="relative mt-3 flex items-center gap-2 text-[11.5px]">
        {delta && (
          <span
            className={
              delta.tone === "up"
                ? "text-ok"
                : delta.tone === "down"
                  ? "text-bad"
                  : "text-faint"
            }
          >
            {delta.tone === "up" ? "↑" : delta.tone === "down" ? "↓" : "·"} {delta.value}
          </span>
        )}
        {hint && <span className="text-faint">{hint}</span>}
      </div>
    </div>
  )
}
