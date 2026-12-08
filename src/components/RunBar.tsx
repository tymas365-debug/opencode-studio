import { Download, Loader2, Minimize2, Square } from "lucide-react"
import type { SessionActivity } from "../lib/types"
import { elapsed } from "../lib/format"
import { useTicker } from "../hooks/useTicker"
import { isTransfer, toolMeta } from "./Activity"
import { t } from "../lib/i18n"


interface RunBarProps {
  activity?: SessionActivity
  onBackground: () => void
  onStop: () => void
}

/**
 * The loud answer to "what is happening right now": a full-width strip above the
 * composer with the running tool, its target, elapsed time and the two actions.
 */
export function RunBar({ activity, onBackground, onStop }: RunBarProps) {
  const busy = activity?.status === "busy" || activity?.status === "retry"
  const now = useTicker(Boolean(busy), 500)
  if (!activity || !busy) return null

  const since = activity.tool ? activity.toolStarted ?? activity.started : activity.started
  const transfer = isTransfer(activity.tool ?? "", `${activity.summary ?? ""} ${activity.detail ?? ""}`)
  const meta = activity.tool ? toolMeta(activity.tool) : null
  const Icon = transfer ? Download : meta?.icon ?? Loader2
  const spinner = !activity.tool || transfer
  const phase = activity.status === "retry" ? t("переподключение") : transfer ? t("загрузка") : activity.tool ? t("инструмент") : t("готовит ответ")
  const title = activity.tool
    ? `${activity.tool}${activity.summary ? ` · ${activity.summary}` : ""}`
    : t("модель думает над ответом")

  return (
    <div className="relative border-t border-line/70 bg-white/[0.02] px-4 pb-2.5 pt-2">
      <div className="flex items-center gap-2.5">
        <span
          className={`grid size-7 shrink-0 place-items-center rounded-lg border ${
            transfer ? "border-warn/35 bg-warn/10 text-warn" : "border-accent/25 bg-accent/10 text-accent"
          }`}
        >
          <Icon size={13} className={spinner ? (transfer ? "pulse-dot" : "animate-spin") : "pulse-dot"} />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.14em] text-faint">
            <span className={transfer ? "text-warn" : ""}>{phase}</span>
            <span className="text-warn/80">{elapsed(since, now)}</span>
          </div>
          <div className="mt-0.5 truncate text-[12px] leading-snug text-text/85" title={title} aria-live="polite">
            {title}
          </div>
          {activity.detail && (
            <div className="mt-0.5 truncate font-mono text-[11px] text-faint" title={activity.detail}>
              {activity.detail}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onBackground}
            aria-label={t("Убрать в фон и продолжать в другом чате")}
            title={t("Убрать в фон и продолжить в другом чате")}
            className="flex h-7 items-center gap-1 rounded-lg border border-line bg-white/[0.04] px-2 text-[11px] text-muted transition-colors hover:border-white/25 hover:text-text"
          >
            <Minimize2 size={11} />
            <span className="hidden sm:inline">{t("В фон")}</span>
          </button>
          <button
            type="button"
            onClick={onStop}
            title={t("Остановить выполнение")}
            aria-label={t("Остановить выполнение")}
            className="grid size-7 place-items-center rounded-lg border border-bad/40 bg-bad/10 text-bad transition-colors hover:bg-bad/20"
          >
            <Square size={9} fill="currentColor" />
          </button>
        </div>
      </div>

      <div className="relative mt-2 h-0.5 overflow-hidden rounded-full bg-white/[0.06]">
        <span
          className={`absolute inset-y-0 w-1/3 rounded-full ${transfer ? "bg-warn/80" : "bg-accent/70"} activity-runner`}
        />
      </div>
    </div>
  )
}
