import { Check, Loader2, X } from "lucide-react"
import type { SessionActivity, SessionInfo } from "../lib/types"
import { elapsed } from "../lib/format"
import { useTicker } from "../hooks/useTicker"
import { t } from "../lib/i18n"


export interface BackgroundJob {
  session: SessionInfo
  activity?: SessionActivity
}

interface BackgroundBarProps {
  jobs: BackgroundJob[]
  onOpen: (id: string) => void
  onDismiss: (id: string) => void
}

/** A strip of runs that were sent to the background: they keep working and stay visible. */
export function BackgroundBar({ jobs, onOpen, onDismiss }: BackgroundBarProps) {
  const running = jobs.some((job) => job.activity?.status === "busy" || job.activity?.status === "retry")
  const now = useTicker(running, 1000)
  if (jobs.length === 0) return null

  return (
    <div className="flex items-center gap-2 overflow-x-auto border-b border-line/60 bg-white/[0.015] px-3 py-1.5">
      <span className="eyebrow shrink-0">{t("в фоне")}</span>
      {jobs.map((job) => {
        const busy = job.activity?.status === "busy" || job.activity?.status === "retry"
        const title = job.session.title?.trim() || t("Без названия")
        return (
          <div
            key={job.session.id}
            className={`flex shrink-0 items-center rounded-full border transition-colors ${
              busy ? "border-warn/30 bg-warn/[0.06]" : "border-ok/25 bg-ok/[0.05]"
            }`}
          >
            <button
              type="button"
              onClick={() => onOpen(job.session.id)}
              title={busy ? t("Работает: {tool}", { tool: job.activity?.tool ?? title }) : t("Готово — открыть")}
              className="flex h-7 max-w-[250px] items-center gap-1.5 pl-2.5 pr-1"
            >
              {busy ? (
                <Loader2 size={11} className="shrink-0 animate-spin text-warn" />
              ) : (
                <Check size={11} className="shrink-0 text-ok" />
              )}
              <span className="truncate text-[11px] text-text/85">{title}</span>
              <span className="shrink-0 font-mono text-[10.5px] text-faint">
                {busy ? elapsed(job.activity?.started, now) : t("готово")}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onDismiss(job.session.id)}
              aria-label={t("Убрать из фона")}
              title={t("Убрать")}
              className="mr-1 grid size-5 shrink-0 place-items-center rounded-full text-faint transition-colors hover:bg-white/10 hover:text-text"
            >
              <X size={10} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
