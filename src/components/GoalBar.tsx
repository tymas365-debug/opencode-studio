import { Pause, Play, Square, Target, X } from "lucide-react"
import type { SessionGoal } from "../lib/types"
import { compact } from "../lib/format"
import { t } from "../lib/i18n"


const REASON: Record<NonNullable<SessionGoal["reason"]>, string> = {
  permission: t("ждёт разрешения — ответь в чате и нажми «Продолжить»"),
  budget: t("израсходован бюджет токенов"),
  turns: t("достигнут лимит ходов"),
  reload: t("после перезапуска"),
  "no-progress": t("два хода подряд без действий — агент застрял"),
  failed: t("сессия завершилась ошибкой"),
  "send-failed": t("запрос не отправился"),
  user: t("остановлено вручную"),
}

export function GoalBar({
  goal,
  spent,
  onPause,
  onResume,
  onStop,
  onClear,
}: {
  goal: SessionGoal
  spent: number
  onPause: () => void
  onResume: () => void
  onStop: () => void
  onClear: () => void
}) {
  const active = goal.status === "active"
  const paused = goal.status === "paused"
  const finished = goal.status === "done" || goal.status === "stopped"
  const tone = goal.status === "done" ? "ok" : active ? "accent" : paused ? "warn" : "muted"
  const progress = Math.min(100, Math.round((goal.turns / Math.max(1, goal.maxTurns)) * 100))
  const budget = goal.maxTokens > 0 ? Math.min(100, Math.round((spent / goal.maxTokens) * 100)) : 0

  return (
    <div
      className={`relative flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t px-4 py-2 ${
        tone === "ok"
          ? "border-ok/25 bg-ok/[0.05]"
          : tone === "accent"
            ? "border-accent/25 bg-accent/[0.05]"
            : tone === "warn"
              ? "border-warn/25 bg-warn/[0.05]"
              : "border-line bg-white/[0.02]"
      }`}
    >
      <span
        className={`flex shrink-0 items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.12em] ${
          tone === "ok" ? "text-ok" : tone === "accent" ? "text-accent" : tone === "warn" ? "text-warn" : "text-faint"
        }`}
      >
        <Target size={11} />
        {t("цель")}
      </span>

      <span className="min-w-0 flex-1 truncate text-[11.5px] text-text/85" title={goal.text}>
        {goal.text}
      </span>

      <span
        className="shrink-0 font-mono text-[10.5px] text-faint"
        aria-label={t("Ходы {turns} из {max}", { turns: goal.turns, max: goal.maxTurns })}
      >
        {goal.turns}/{goal.maxTurns}
        {goal.maxTokens > 0 && (
          <span title={t("объём контекста: вход + кэш + выход")}> · {compact(spent)}/{compact(goal.maxTokens)} {t("контекста")}</span>
        )}
        {goal.status !== "active" && goal.reason && ` · ${REASON[goal.reason] ?? goal.reason}`}
      </span>

      {(active || paused) && (
        <span className="flex shrink-0 items-center gap-1">
          {active ? (
            <button
              type="button"
              onClick={onPause}
              aria-label={t("Пауза")}
              title={t("Пауза")}
              className="grid size-6 place-items-center rounded-md border border-line text-muted transition-colors hover:text-text"
            >
              <Pause size={10} />
            </button>
          ) : (
            <button
              type="button"
              onClick={onResume}
              className="flex h-6 items-center gap-1 rounded-md border border-accent/40 bg-accent/10 px-2 font-mono text-[10px] uppercase tracking-[0.1em] text-accent transition-colors hover:bg-accent/20"
            >
              <Play size={9} />
              {t("продолжить")}
            </button>
          )}
          <button
            type="button"
            onClick={onStop}
            aria-label={t("Остановить цель")}
            title={t("Остановить цель")}
            className="grid size-6 place-items-center rounded-md border border-line text-muted transition-colors hover:border-bad/40 hover:text-bad"
          >
            <Square size={9} fill="currentColor" />
          </button>
        </span>
      )}

      {goal.status === "stopped" && (
        <button
          type="button"
          onClick={onResume}
          className="flex h-6 shrink-0 items-center gap-1 rounded-md border border-accent/40 bg-accent/10 px-2 font-mono text-[10px] uppercase tracking-[0.1em] text-accent transition-colors hover:bg-accent/20"
        >
          <Play size={9} />
          {t("Продолжить")}
        </button>
      )}

      {finished && (
        <button
          type="button"
          onClick={onClear}
          aria-label={t("Убрать цель")}
          title={t("Убрать цель")}
          className="grid size-6 shrink-0 place-items-center rounded-md border border-line text-muted transition-colors hover:text-text"
        >
          <X size={11} />
        </button>
      )}

      <span
        className="absolute inset-x-0 bottom-0 h-[1.5px] bg-white/[0.05]"
        role="progressbar"
        aria-label={t("Прогресс цели")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(goal.maxTokens > 0 ? Math.max(progress, budget) : progress)}
        title={t("ходы {turns}% · контекст {budget}%", { turns: Math.round(progress), budget: Math.round(budget) })}
      >
        <span
          className={`block h-full transition-[width] duration-700 ${
            tone === "ok" ? "bg-ok/60" : tone === "accent" ? "bg-accent/70" : tone === "warn" ? "bg-warn/60" : "bg-white/20"
          }`}
          style={{ width: `${goal.maxTokens > 0 ? Math.max(progress, budget) : progress}%` }}
        />
      </span>
    </div>
  )
}
