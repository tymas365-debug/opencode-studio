import { memo, useState } from "react"

import { Eye, EyeOff, LayoutGrid, List, Pin, PinOff, Plus, ShieldQuestion } from "lucide-react"
import type { PermissionRequest, SessionActivity, SessionInfo } from "../lib/types"
import { compact, dayLabel, elapsed, relativeTime } from "../lib/format"
import { useTicker } from "../hooks/useTicker"
import { t } from "../lib/i18n"
import {
  hideSession,
  isSessionHidden,
  togglePinSession,
  unhideSession,
  updateSessionPref,
  useSessionPrefs,
  type BoardPhase,
  type SessionPref,
} from "../lib/sessionPrefs"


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
  pref,
  hidden,
  unread,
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
  pref: SessionPref
  hidden?: boolean
  unread?: boolean
}) {
  const busy = entry?.status === "busy" || entry?.status === "retry"
  const waiting = waitingSince !== undefined
  const quiet = busy && entry ? now - (entry.updated ?? now) > 600_000 : false

  return (
    <div className="group relative mb-0.5">
    <button
      type="button"
      onClick={() => onSelect(session.id)}
      aria-current={active ? "true" : undefined}
      className={`flex w-full items-start gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors duration-200 ${
        waiting
          ? "border-warn/35 bg-warn/[0.07] hover:bg-warn/[0.1]"
          : active
            ? "border-white/12 bg-white/[0.075]"
            : pref.pinned
              ? "border-accent/20 bg-accent/[0.04] hover:border-white/[0.07] hover:bg-white/[0.035]"
              : "border-transparent hover:border-white/[0.07] hover:bg-white/[0.035]"
      }`}
    >
      <span
        className={`mt-[7px] size-1.5 shrink-0 rounded-full ${
          waiting
            ? "bg-warn shadow-[0_0_8px_1px_rgba(251,191,36,0.7)]"
            : busy
              ? "bg-warn pulse-dot shadow-[0_0_8px_1px_rgba(251,191,36,0.7)]"
              : unread
                ? "bg-accent shadow-[0_0_8px_1px_rgba(255,61,110,0.7)]"
                : active
                  ? "bg-accent shadow-[0_0_8px_1px_rgba(255,61,110,0.7)]"
                  : "bg-white/15 group-hover:bg-white/30"
        }`}
      />
      <span className="min-w-0 flex-1">
        <span className={`block truncate pr-12 text-[12.5px] leading-snug ${active ? "text-text" : "text-text/80"}`} title={session.title?.trim() || undefined}>
          {pref.pinned && <Pin size={10} className="mr-1 inline shrink-0 text-accent" aria-label={t("Закреплено")} />}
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
    <span className="absolute right-1.5 top-1.5 hidden items-center gap-0.5 group-hover:flex">
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation()
          togglePinSession(session.id)
        }}
        aria-label={pref.pinned ? t("Открепить") : t("Закрепить")}
        title={pref.pinned ? t("Открепить") : t("Закрепить")}
        className="grid size-6 place-items-center rounded-md bg-[#12101a]/90 text-faint transition-colors hover:text-text"
      >
        {pref.pinned ? <PinOff size={11} /> : <Pin size={11} />}
      </button>
      {hidden ? (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            unhideSession(session.id)
          }}
          aria-label={t("Показать сессию")}
          title={t("Показать сессию")}
          className="grid size-6 place-items-center rounded-md bg-[#12101a]/90 text-faint transition-colors hover:text-text"
        >
          <Eye size={11} />
        </button>
      ) : (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            hideSession(session.id, "4h")
          }}
          aria-label={t("Скрыть на 4 часа")}
          title={t("Скрыть на 4 часа")}
          className="grid size-6 place-items-center rounded-md bg-[#12101a]/90 text-faint transition-colors hover:text-text"
        >
          <EyeOff size={11} />
        </button>
      )}
    </span>
    </div>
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
  const prefs = useSessionPrefs()
  const [showHidden, setShowHidden] = useState(false)
  const [board, setBoard] = useState(false)
  const now = useTicker(busyAny || waiting.size > 0, 1000)
  const prefOf = (id: string) => prefs[id] ?? {}

  const needle = query.trim().toLowerCase()
  const filtered = needle
    ? sessions.filter((session) => (session.title ?? "").toLowerCase().includes(needle))
    : sessions

  const hiddenList = filtered.filter((session) => isSessionHidden(prefOf(session.id), now))
  const visible = filtered.filter((session) => !isSessionHidden(prefOf(session.id), now))

  const unreadOf = (session: SessionInfo) => {
    const finished = activity?.[session.id]?.finished
    return Boolean(finished && finished > (prefOf(session.id).seenAt ?? 0) && session.id !== activeID)
  }
  const isBusy = (session: SessionInfo) => {
    const status = activity?.[session.id]?.status
    return status === "busy" || status === "retry"
  }

  const needsYou = [...visible]
    .filter((session) => waiting.has(session.id))
    .sort((a, b) => (waiting.get(a.id) ?? 0) - (waiting.get(b.id) ?? 0))

  const pinned = visible.filter((session) => prefOf(session.id).pinned && !waiting.has(session.id))
  const groups: { label: string; items: SessionInfo[] }[] = []
  for (const session of visible) {
    if (waiting.has(session.id) || prefOf(session.id).pinned) continue
    const label = dayLabel(session.time.updated)
    const group = groups.find((item) => item.label === label)
    if (group) group.items.push(session)
    else groups.push({ label, items: [session] })
  }

  const modelOf = (session: SessionInfo) =>
    session.model
      ? models.get(`${session.model.providerID}:${session.model.id}`) ?? session.model.id
      : fallbackModel ?? t("по умолчанию")

  const row = (session: SessionInfo, hidden = false) => (
    <SessionRow
      key={session.id}
      session={session}
      active={session.id === activeID}
      inSplit={session.id === splitID}
      entry={activity?.[session.id]}
      model={modelOf(session)}
      finished={Boolean(background?.includes(session.id)) && !waiting.has(session.id) && !isBusy(session)}
      waitingSince={waiting.get(session.id)}
      now={now}
      onSelect={onSelect}
      pref={prefOf(session.id)}
      hidden={hidden}
      unread={unreadOf(session)}
    />
  )

  const columnOf = (session: SessionInfo): string => {
    const phase = prefOf(session.id).phase
    if (phase) return phase === "doing" ? "busy" : phase
    if (waiting.has(session.id)) return "waiting"
    if (isBusy(session)) return "busy"
    if (unreadOf(session)) return "review"
    return "done"
  }
  const columns: { id: string; label: string; tone: string }[] = [
    { id: "backlog", label: t("Бэклог"), tone: "text-faint" },
    { id: "waiting", label: t("Ждут ответа"), tone: "text-warn" },
    { id: "busy", label: t("Работают"), tone: "text-accent" },
    { id: "review", label: t("Проверка"), tone: "text-ok" },
    { id: "done", label: t("Готово"), tone: "text-muted" },
  ]

  return (
    <aside id="session-list" tabIndex={-1} aria-label={t("Сессии")} className="glass flex h-full min-h-0 flex-col rounded-2xl outline-none">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div>
          <div className="eyebrow">{t("сессии")}</div>
          <div className="mt-1 font-mono text-[11px] text-muted">
            {filtered.length !== sessions.length ? (<>{filtered.length} <span className="text-faint">{t("из {n}", { n: sessions.length })}</span></>) : (<>{sessions.length} <span className="text-faint">{t("в рабочей папке")}</span></>)}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setBoard((value) => !value)}
            className="grid size-8 place-items-center rounded-lg border border-line bg-white/[0.04] text-muted transition-colors hover:border-white/25 hover:text-text"
            aria-label={board ? t("Показать списком") : t("Показать доской")}
            title={board ? t("Показать списком") : t("Показать доской")}
          >
            {board ? <List size={14} /> : <LayoutGrid size={14} />}
          </button>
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

      {board ? (
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2 py-2">
          {columns.map((column) => {
            const items = visible.filter((session) => columnOf(session) === column.id)
            return (
              <div
                key={column.id}
                data-testid={`board-column-${column.id}`}
                onDragOver={(event) => {
                  event.preventDefault()
                  event.dataTransfer.dropEffect = "move"
                }}
                onDrop={(event) => {
                  event.preventDefault()
                  const sessionID = event.dataTransfer.getData("text/studio-session")
                  if (!sessionID) return
                  const phase = (column.id === "busy" ? "doing" : column.id) as BoardPhase
                  updateSessionPref(sessionID, { phase })
                }}
                className="rounded-xl border border-line bg-white/[0.02] p-1.5"
              >
                <div className={`flex items-center justify-between px-1.5 py-1 font-mono text-[10px] uppercase tracking-[0.14em] ${column.tone}`}>
                  <span>{column.label}</span>
                  <span className="text-faint">{items.length}</span>
                </div>
                {items.map((session) => (
                  <button
                    key={session.id}
                    type="button"
                    draggable
                    data-testid={`board-card-${session.id}`}
                    onDragStart={(event) => {
                      event.dataTransfer.setData("text/studio-session", session.id)
                      event.dataTransfer.effectAllowed = "move"
                    }}
                    onClick={() => onSelect(session.id)}
                    className={`mb-0.5 flex w-full cursor-grab items-start gap-2 rounded-lg border px-2 py-1.5 text-left transition-colors active:cursor-grabbing ${
                      session.id === activeID ? "border-white/15 bg-white/[0.07]" : "border-transparent hover:bg-white/[0.04]"
                    }`}
                  >
                    <span className="mt-1 size-1.5 shrink-0 rounded-full bg-current opacity-70" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11.5px] text-text/85">{session.title?.trim() || t("Без названия")}</span>
                      <span className="mt-0.5 block truncate font-mono text-[10px] text-faint">
                        {modelOf(session)} · {relativeTime(session.time.updated)}
                      </span>
                    </span>
                  </button>
                ))}
                {items.length === 0 && <p className="px-2 py-1.5 font-mono text-[10px] text-faint/60">—</p>}
              </div>
            )
          })}
        </div>
      ) : (
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {needsYou.length > 0 && (
          <div className="mb-2">
            <div className="flex items-center gap-1.5 px-2 py-1.5 font-mono text-[10.5px] uppercase tracking-[0.16em] text-warn/80">
              <ShieldQuestion size={11} />
              {t("требуют ответа")} · {needsYou.length}
            </div>
            {needsYou.map((session) => row(session))}
          </div>
        )}

        {pinned.length > 0 && (
          <div className="mb-2">
            <div className="flex items-center gap-1.5 px-2 py-1.5 font-mono text-[10.5px] uppercase tracking-[0.16em] text-accent/80">
              <Pin size={10} />
              {t("Закреплённые")} · {pinned.length}
            </div>
            {pinned.map((session) => row(session))}
          </div>
        )}

        {visible.length === 0 && hiddenList.length === 0 && (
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
            {group.items.map((session) => row(session))}
          </div>
        ))}

            {hiddenList.length > 0 && (
              <div className="mt-2 border-t border-line pt-2">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowHidden((value) => !value)}
                    className="flex flex-1 items-center justify-between px-2 py-1.5 font-mono text-[10.5px] uppercase tracking-[0.16em] text-faint transition-colors hover:text-text"
                  >
                    <span>{t("Скрытые")} · {hiddenList.length}</span>
                    <span>{showHidden ? "−" : "+"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => hiddenList.forEach((session) => unhideSession(session.id))}
                    title={t("Вернуть все скрытые сессии в список")}
                    className="shrink-0 rounded-md border border-line px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.08em] text-faint transition-colors hover:text-text"
                  >
                    {t("показать все")}
                  </button>
                </div>
                {showHidden && hiddenList.map((session) => row(session, true))}
              </div>
            )}
      </div>
      )}
    </aside>
  )
}


export const SessionList = memo(SessionListInner)