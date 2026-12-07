import { memo } from "react"
import { motion } from "motion/react"
import { Plus } from "lucide-react"
import type { SessionActivity, SessionInfo } from "../lib/types"
import { compact, dayLabel, elapsed, relativeTime } from "../lib/format"
import { useTicker } from "../hooks/useTicker"
import { t } from "../lib/i18n"


interface SessionListProps {
  sessions: SessionInfo[]
  activeID: string | null
  query: string
  models: Map<string, string>
  fallbackModel?: string
  activity?: Record<string, SessionActivity>
  background?: string[]
  onSelect: (id: string) => void
  onNew: () => void
}

function tokenTotal(session: SessionInfo) {
  return (session.tokens?.input ?? 0) + (session.tokens?.output ?? 0)
}

function SessionListInner({ sessions, activeID, query, models, fallbackModel, activity, background, onSelect, onNew }: SessionListProps) {
  const busyAny = Boolean(
    activity && Object.values(activity).some((entry) => entry.status === "busy" || entry.status === "retry"),
  )
  const now = useTicker(busyAny, 1000)
  const needle = query.trim().toLowerCase()
  const filtered = needle
    ? sessions.filter((session) => (session.title ?? "").toLowerCase().includes(needle))
    : sessions

  const groups: { label: string; items: SessionInfo[] }[] = []
  for (const session of filtered) {
    const label = dayLabel(session.time.updated)
    const group = groups.find((item) => item.label === label)
    if (group) group.items.push(session)
    else groups.push({ label, items: [session] })
  }

  return (
    <aside className="glass flex min-h-0 flex-col rounded-2xl">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div>
          <div className="eyebrow">{t("сессии")}</div>
          <div className="mt-1 font-mono text-[11px] text-muted">
            {sessions.length} <span className="text-faint">{t("в рабочей папке")}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={onNew}
          className="grid size-8 place-items-center rounded-lg border border-line bg-white/[0.04] text-muted transition-colors hover:border-white/25 hover:text-text"
          aria-label={t("Новая сессия")}
          title={t("Новая сессия")}
        >
          <Plus size={15} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {filtered.length === 0 && (
          <div className="px-3 py-10 text-center">
            <p className="text-[12.5px] text-muted">{needle ? t("Ничего не найдено") : t("Сессий пока нет")}</p>
            {!needle && (
              <button
                type="button"
                onClick={onNew}
                className="mt-3 rounded-lg border border-line bg-white/[0.05] px-3 py-1.5 text-[12px] text-text transition-colors hover:bg-white/[0.09]"
              >
                {t(" Начать разговор ")}</button>
            )}
          </div>
        )}

        {groups.map((group) => (
          <div key={group.label} className="mb-2">
            <div className="px-2 py-1.5 font-mono text-[9px] uppercase tracking-[0.16em] text-faint">{group.label}</div>
            {group.items.map((session, index) => {
              const active = session.id === activeID
              const entry = activity?.[session.id]
              const busy = entry?.status === "busy" || entry?.status === "retry"
              const finished = Boolean(background?.includes(session.id)) && !busy
              const model = session.model
                ? models.get(`${session.model.providerID}:${session.model.id}`) ?? session.model.id
                : fallbackModel ?? t("по умолчанию")
              return (
                <motion.button
                  key={session.id}
                  type="button"
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.28, delay: Math.min(index * 0.02, 0.2), ease: [0.22, 1, 0.36, 1] }}
                  onClick={() => onSelect(session.id)}
                  aria-current={active ? "true" : undefined}
                  className={`group mb-0.5 flex w-full items-start gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors duration-200 ${
                    active
                      ? "border-white/12 bg-white/[0.075]"
                      : "border-transparent hover:border-white/[0.07] hover:bg-white/[0.035]"
                  }`}
                >
                  <span
                    className={`mt-[7px] size-1.5 shrink-0 rounded-full ${
                      busy
                        ? "bg-warn pulse-dot shadow-[0_0_8px_1px_rgba(251,191,36,0.7)]"
                        : active
                          ? "bg-accent shadow-[0_0_8px_1px_rgba(255,61,110,0.7)]"
                          : "bg-white/15 group-hover:bg-white/30"
                    }`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-[12.5px] leading-snug ${active ? "text-text" : "text-text/80"}`}>
                      {session.title?.trim() || t("Без названия")}
                    </span>
                    <span className="mt-1 flex items-center gap-1.5 font-mono text-[9.5px] text-faint">
                      {busy ? (
                        <>
                          <span className="truncate text-warn/85">{entry?.tool ?? t("работает")}</span>
                          <span>·</span>
                          <span className="shrink-0 text-warn/70">{elapsed(entry?.started, now)}</span>
                        </>
                      ) : (
                        <>
                          <span className="truncate">{model}</span>
                          <span>·</span>
                          <span className="shrink-0">{compact(tokenTotal(session))} tok</span>
                          <span>·</span>
                          <span className="shrink-0">{relativeTime(session.time.updated)}</span>
                        </>
                      )}
                      {finished && (
                        <span className="shrink-0 rounded bg-ok/15 px-1 font-mono text-[8.5px] uppercase tracking-[0.1em] text-ok">
                          {t(" готово ")}</span>
                      )}
                    </span>
                  </span>
                </motion.button>
              )
            })}
          </div>
        ))}
      </div>
    </aside>
  )
}



export const SessionList = memo(SessionListInner)

