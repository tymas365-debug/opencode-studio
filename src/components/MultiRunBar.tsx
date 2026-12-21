import { useState } from "react"
import { Check, Columns3, ExternalLink, FileInput, FolderOpen, Square, Star, Trash2, X } from "lucide-react"
import type { RunGroup, SessionActivity, SessionInfo } from "../lib/types"
import { compact, elapsed, money } from "../lib/format"
import { useTicker } from "../hooks/useTicker"
import { local } from "../lib/local"
import { plural, t } from "../lib/i18n"


/** How the copy was made, in the words the dialog uses. */
const copyLabel = (mode: "worktree" | "worktree+overlay" | "copy") =>
  mode === "copy"
    ? t("копия папки")
    : mode === "worktree+overlay"
      ? t("ворктри со снимком ваших правок")
      : t("ворктри")

export function MultiRunBar({
  runs,
  sessions,
  activity,
  priced,
  onOpen,
  onStop,
  onClear,
  onKeep,
  onRevealCopy,
  onDiscardCopy,
  onTakeChanges,
}: {
  runs: RunGroup[]
  sessions: SessionInfo[]
  activity: Record<string, SessionActivity>
  priced: boolean
  onOpen: (sessionID: string) => void
  onStop: (runID: string) => void
  onClear: (runID: string) => void
  onKeep: (runID: string, sessionID: string) => void
  onRevealCopy: (worktreeID: string) => void
  onDiscardCopy: (runID: string, sessionID: string) => void
  onTakeChanges: (runID: string, sessionID: string) => void
}) {
  const busy = runs.some((run) =>
    run.items.some((item) => {
      const entry = activity[item.sessionID]
      return entry?.status === "busy" || entry?.status === "retry"
    }),
  )
  const now = useTicker(busy, 1000)
  const [voted, setVoted] = useState<string | null>(null)

  if (runs.length === 0) return null

  return (
    <div className="space-y-2 border-t border-line/70 px-4 py-2.5">
      {runs.map((run) => {
        const rows = run.items.map((item) => {
          const entry = activity[item.sessionID]
          const session = sessions.find((candidate) => candidate.id === item.sessionID)
          const working = entry?.status === "busy" || entry?.status === "retry"
          const failed = session?.outcome === "failed"
          const done = !working && Boolean(entry?.finished)
          const spent = session ? Math.max(0, session.time.updated - session.time.created) : 0
          return { item, entry, session, working, failed, done, spent }
        })
        const finished = rows.filter((row) => row.done || row.failed).length
        const ranked = rows.filter((row) => row.done && !row.failed).sort((a, b) => a.spent - b.spent)
        const fastest = ranked[0]?.item.sessionID ?? null
        const allDone = finished === rows.length && rows.length > 0
        const copies = run.items.filter((item) => item.worktree).length

        return (
          <div key={run.id} className="overflow-hidden rounded-xl border border-line bg-white/[0.02]">
            <div className="flex items-center gap-2 border-b border-line/60 px-3 py-1.5">
              <span className="flex shrink-0 items-center gap-1 font-mono text-[10px] uppercase tracking-[0.12em] text-accent/80">
                <Columns3 size={10} />
                {t("прогон")}
              </span>
              <span className="min-w-0 flex-1 truncate text-[11.5px] text-text/75" title={run.prompt}>
                {run.prompt}
              </span>
              {copies > 0 && (
                <span
                  className="shrink-0 rounded border border-line px-1 font-mono text-[10px] text-faint"
                  title={t("каждая модель работает в своей копии папки")}
                >
                  {copies} {plural(copies, ["копия", "копии", "копий"], ["copy", "copies"])}
                </span>
              )}
              <span className="shrink-0 font-mono text-[10.5px] text-faint">
                {finished}/{rows.length}
              </span>
              <button
                type="button"
                onClick={() => onStop(run.id)}
                aria-label={t("Остановить прогон")}
                title={t("Остановить прогон")}
                className="grid size-6 shrink-0 place-items-center rounded text-faint transition-colors hover:text-bad"
              >
                <Square size={8} fill="currentColor" />
              </button>
              <button
                type="button"
                onClick={() => onClear(run.id)}
                aria-label={t("Убрать прогон")}
                title={t("Убрать прогон")}
                className="grid size-6 shrink-0 place-items-center rounded text-faint transition-colors hover:text-text"
              >
                <X size={11} />
              </button>
            </div>

            <div className="divide-y divide-line/40">
              {rows.map(({ item, entry, session, working, failed, done }) => {
                const kept = run.kept === item.sessionID
                const best = allDone && fastest === item.sessionID && rows.length > 1
                const pending = item.sessionID.startsWith("pending-")
                return (
                  <div key={item.sessionID} className={`flex items-center gap-2 px-3 py-1.5 ${kept ? "bg-ok/[0.06]" : ""}`}>
                    <span
                      className={`size-1.5 shrink-0 rounded-full ${
                        failed
                          ? "bg-bad"
                          : working
                            ? "bg-warn pulse-dot"
                            : done
                              ? "bg-ok"
                              : session
                                ? "bg-white/25"
                                : "bg-white/10"
                      }`}
                    />
                    <span className="min-w-0 flex-1 truncate text-[11.5px] text-text/80" title={item.label}>
                      {item.label}
                    </span>
                    {best && (
                      <span className="shrink-0 rounded border border-ok/35 bg-ok/10 px-1 font-mono text-[10px] uppercase tracking-[0.1em] text-ok">
                        {t("быстрее")}
                      </span>
                    )}
                    {kept && (
                      <span className="shrink-0 rounded border border-ok/35 bg-ok/10 px-1 font-mono text-[10px] uppercase tracking-[0.1em] text-ok">
                        {t("оставлена")}
                      </span>
                    )}
                    <span className="w-[86px] shrink-0 text-right font-mono text-[10px] text-faint">
                      {!session
                        ? t("создаётся")
                        : failed
                          ? t("ошибка")
                          : working
                            ? elapsed(entry?.started ?? run.startedAt, now)
                            : session
                              ? elapsed(session.time.created, session.time.updated)
                              : t("ждёт")}
                    </span>
                    <span className="w-[64px] shrink-0 text-right font-mono text-[10px] text-muted">
                      {session ? `${compact(session.tokens?.output)} out` : "—"}
                    </span>
                    <span className="w-[52px] shrink-0 text-right font-mono text-[10px] text-faint">
                      {priced && session && (session.cost ?? 0) > 0 ? money(session.cost) : priced ? "—" : ""}
                    </span>
                    {!pending && (
                      <>
                        {done && !failed && (
                          <button
                            type="button"
                            data-testid="run-vote"
                            onClick={() => {
                              const losers = rows
                                .filter((row) => row.done && !row.failed && row.item.sessionID !== item.sessionID)
                                .map((row) => row.item.label)
                              void local
                                .arenaVote({ winner: item.label, losers })
                                .then(() => setVoted(item.sessionID))
                                .catch(() => undefined)
                            }}
                            aria-label={t("Выбрать победителем")}
                            title={t("Выбрать победителем — голос уйдёт в личный рейтинг моделей (вкладка Автономия → Арена)")}
                            className={`grid size-6 shrink-0 place-items-center rounded transition-colors ${
                              voted === item.sessionID ? "text-warn" : "text-faint hover:text-warn"
                            }`}
                          >
                            <Star size={11} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onKeep(run.id, item.sessionID)}
                          aria-pressed={kept}
                          aria-label={t("Оставить эту сессию")}
                          title={t("Оставить эту сессию")}
                          className={`grid size-6 shrink-0 place-items-center rounded transition-colors ${
                            kept ? "text-ok" : "text-faint hover:text-ok"
                          }`}
                        >
                          <Check size={11} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpen(item.sessionID)}
                          aria-label={t("Открыть сессию прогона")}
                          title={t("Открыть сессию")}
                          className="grid size-6 shrink-0 place-items-center rounded text-faint transition-colors hover:text-text"
                        >
                          <ExternalLink size={10} />
                        </button>
                      </>
                    )}
                    {item.worktree && (
                      <>
                        <button
                          type="button"
                          onClick={() => onRevealCopy(item.worktree!.id)}
                          aria-label={t("Открыть папку копии")}
                          title={`${item.worktree.path} — ${copyLabel(item.worktree.mode)}`}
                          className="grid size-6 shrink-0 place-items-center rounded text-faint transition-colors hover:text-text"
                        >
                          <FolderOpen size={10} />
                        </button>
                        {!pending && (
                          <button
                            type="button"
                            onClick={() => onDiscardCopy(run.id, item.sessionID)}
                            aria-label={t("Удалить копию")}
                            title={t("Удалить копию вместе с правками агента")}
                            className="grid size-6 shrink-0 place-items-center rounded text-faint transition-colors hover:text-bad"
                          >
                            <Trash2 size={10} />
                          </button>
                        )}
                        {!pending && (
                          <button
                            type="button"
                            onClick={() => onTakeChanges(run.id, item.sessionID)}
                            aria-label={t("Взять изменения из копии")}
                            title={t("Показать, что изменилось, и перенести в проект")}
                            className="grid size-6 shrink-0 place-items-center rounded text-faint transition-colors hover:text-accent"
                          >
                            <FileInput size={10} />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}
