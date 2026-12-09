import { memo } from "react"

import { Plus, ShieldQuestion } from "lucide-react"
import type { PermissionRequest, SessionActivity, SessionInfo } from "../lib/types"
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
  permissions?: PermissionRequest[]
  onSelect: (id: string) => void
  onNew: () => void
  onQuery?: (value: string) => void
  splitID?: string | null
}

function tokenTotal(session: SessionInfo) {
  return (session.tokens?.input ?? 0) + (session.tokens?.output ?? 0)
}

function SessionRow({
  session,
  active,
  entry,
  model,
  finished,
  waitingSince,
  now,
  onSelect,
  inSplit,
}: {
  session: SessionInfo
  active: boolean
  inSplit?: boolean
  entry?: SessionActivity
  model: string
  finished: boolean
  waitingSince?: number
  now: number
  onSelect: (id: string) => void
}) {
  const busy = entry?.status === "busy" || entry?.status === "retry"
  const waiting = waitingSince !== undefined
  const quiet = busy && entry ? now - (entry.updated ?? now) > 600_000 : false

  return (
    <button
      type="button"
      onClick={() => onSelect(session.id)}
      aria-current={active ? "true" : undefined}
      className={`group mb-0.5 flex w-full items-start gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors duration-200 ${
        waiting
          ? "border-warn/35 bg-warn/[0.07] hover:bg-warn/[0.1]"
          : active
            ? "border-white/12 bg-white/[0.075]"
            : "border-transparent hover:border-white/[0.07] hover:bg-white/[0.035]"
      }`}
    >
      <span
        className={`mt-[7px] size-1.5 shrink-0 rounded-full ${
          waiting
            ? "bg-warn shadow-[0_0_8px_1px_rgba(251,191,36,0.7)]"
            : busy
              ? "bg-warn pulse-dot shadow-[0_0_8px_1px_rgba(251,191,36,0.7)]"
              : active
                ? "bg-accent shadow-[0_0_8px_1px_rgba(255,61,110,0.7)]"
                : "bg-white/15 group-hover:bg-white/30"
        }`}
      />
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-[12.5px] leading-snug ${active ? "text-text" : "text-text/80"}`} title={session.title?.trim() || undefined}>
          {session.title?.trim() || t("Без названия")}
          {inSplit && (
            <span className="ml-1.5 shrink-0 rounded border border-line px-1 py-px align-middle font-mono text-[10.5px] uppercase tracking-[0.08em] text-faint">
              {t("рядом")}
            </span>
          )}
        </span>
        <span className="mt-1 flex items-center gap-1.5 font-mono text-[10.5px] text-faint">
          <span className="truncate" title={model}>{model}</span>
          <span>·</span>
          <span className="shrink-0">{compact(tokenTotal(session))} tok</span>
          <span>·</span>
          <span className="shrink-0">{relativeTime(session.time.updated)}</span>
        </span>
        {(waiting || busy || finished) && (
          <span className="mt-1 flex items-center gap-1.5 font-mono text-[10.5px]">
            {waiting && (
              <>
                <span className="truncate text-warn/85">{t("ждёт ответа")}</span>
                <span className="shrink-0 text-warn/70">{elapsed(waitingSince, now)}</span>
              </>
            )}
            {!waiting && busy && (
              <>
                <span className="truncate text-warn/85">{entry?.tool ?? t("работает")}</span>
                <span className="shrink-0 text-warn/70">{elapsed(entry?.started, now)}</span>
                {quiet && <span className="shrink-0 text-faint">{t("· тихо")}</span>}
              </>
            )}
            {!waiting && !busy && finished && (
              <span className="shrink-0 rounded bg-ok/15 px-1 uppercase tracking-[0.1em] text-ok">{t(" готово ")}</span>
            )}
          </span>
        )}
        {!waiting && !busy && entry?.lastTool && (
          <span className="mt-0.5 block truncate font-mono text-[10.5px] text-faint/80" title={entry.lastSummary}>
            ↳ {entry.lastTool}
            {entry.lastSummary ? ` · ${entry.lastSummary}` : ""}
          </span>
        )}
      </span>
    </button>
  )
}

function SessionListInner({
  sessions,
  activeID,
  query,
  models,
  fallbackModel,
  activity,
  background,
  permissions,
  onSelect,
  onNew,
  onQuery,
  splitID,
}: SessionListProps) {
  const busyAny = Boolean(
    activity && Object.values(activity).some((entry) => entry.status === "busy" || entry.status === "retry"),
  )
  const waiting = new Map<string, number>()
  for (const request of permissions ?? []) {
    const since = request.askAt ?? Date.now()
    const current = waiting.get(request.sessionID)
    if (current === undefined || since < current) waiting.set(request.sessionID, since)
  }
  const now = useTicker(busyAny || waiting.size > 0, 1000)

  const needle = query.trim().toLowerCase()
  const filtered = needle
    ? sessions.filter((session) => (session.title ?? "").toLowerCase().includes(needle))
    : sessions

  const needsYou = [...filtered]
    .filter((session) => waiting.has(session.id))
    .sort((a, b) => (waiting.get(a.id) ?? 0) - (waiting.get(b.id) ?? 0))

  const groups: { label: string; items: SessionInfo[] }[] = []
  for (const session of filtered) {
    if (waiting.has(session.id)) continue
    const label = dayLabel(session.time.updated)
    const group = groups.find((item) => item.label === label)
    if (group) group.items.push(session)
    else groups.push({ label, items: [session] })
  }

  const modelOf = (session: SessionInfo) =>
    session.model
      ? models.get(`${session.model.providerID}:${session.model.id}`) ?? session.model.id
      : fallbackModel ?? t("по умолчанию")

  const row = (session: SessionInfo) => (
    <SessionRow
      key={session.id}
      session={session}
      active={session.id === activeID}
      inSplit={session.id === splitID}
      entry={activity?.[session.id]}
      model={modelOf(session)}
      finished={Boolean(background?.includes(session.id)) && !waiting.has(session.id) && activity?.[session.id]?.status !== "busy"}
      waitingSince={waiting.get(session.id)}
      now={now}
      onSelect={onSelect}
    />
  )

  return (
    <aside id="session-list" tabIndex={-1} aria-label={t("Сессии")} className="glass flex h-full min-h-0 flex-col rounded-2xl outline-none">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div>
          <div className="eyebrow">{t("сессии")}</div>
          <div className="mt-1 font-mono text-[11px] text-muted">
            {filtered.length !== sessions.length ? (<>{filtered.length} <span className="text-faint">{t("из {n}", { n: sessions.length })}</span></>) : (<>{sessions.length} <span className="text-faint">{t("в рабочей папке")}</span></>)}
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

      <div className="border-b border-line px-3 py-2">
        <input
          value={query}
          onChange={(event) => onQuery?.(event.target.value)}
          placeholder={t("Поиск по сессиям")}
          aria-label={t("Поиск по сессиям")}
          spellCheck={false}
          className="h-8 w-full rounded-lg border border-line-field bg-white/[0.04] px-2.5 text-[12px] text-text outline-none transition-colors placeholder:text-faint focus:border-accent/60"
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {needsYou.length > 0 && (
          <div className="mb-2">
            <div className="flex items-center gap-1.5 px-2 py-1.5 font-mono text-[10.5px] uppercase tracking-[0.16em] text-warn/80">
              <ShieldQuestion size={11} />
              {t("требуют ответа")} · {needsYou.length}
            </div>
            {needsYou.map(row)}
          </div>
        )}

        {filtered.length === 0 && (
          <div className="px-3 py-10 text-center">
            <p className="text-[12.5px] text-muted">{needle ? t("Ничего не найдено") : t("Сессий пока нет")}</p>
            {needle && (
              <button
                type="button"
                onClick={() => onQuery?.("")}
                className="mt-3 rounded-lg border border-line bg-white/[0.05] px-3 py-1.5 text-[12px] text-text transition-colors hover:bg-white/[0.09]"
              >
                {t(" Сбросить поиск ")}</button>
            )}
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
            <div className="px-2 py-1.5 font-mono text-[10.5px] uppercase tracking-[0.16em] text-faint">{group.label}</div>
            {group.items.map(row)}
          </div>
        ))}
      </div>
    </aside>
  )
}


export const SessionList = memo(SessionListInner)