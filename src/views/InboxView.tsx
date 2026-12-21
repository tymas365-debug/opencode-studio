import { useMemo } from "react"
import { ArrowRight, CheckCircle2, Clock, MessageCircleQuestion, ShieldQuestion, Target, TriangleAlert } from "lucide-react"
import type { Studio } from "../hooks/useStudio"
import { FormPrompt } from "../components/FormPrompt"
import { relativeTime, elapsed } from "../lib/format"
import { t } from "../lib/i18n"
import { getSessionPref } from "../lib/sessionPrefs"

/**
 * "Who is waiting for me": every permission request, agent question, finished
 * turn and paused goal in one place, so parallel sessions cannot hide one.
 */
export function InboxView({ studio, onOpen }: { studio: Studio; onOpen: (id: string) => void }) {
  const titleOf = (sessionID: string) =>
    studio.sessions.find((session) => session.id === sessionID)?.title?.trim() || t("Без названия")

  const finished = useMemo(
    () =>
      Object.entries(studio.activity)
        .filter(([id, entry]) => {
          if (!entry.finished) return false
          const pref = getSessionPref(id)
          if (pref.muted || pref.hideUntilReply || pref.hiddenForever) return false
          if (pref.hiddenUntil && pref.hiddenUntil > Date.now()) return false
          const seen = pref.seenAt ?? 0
          return entry.finished > seen && id !== studio.activeID
        })
        .sort((a, b) => (b[1].finished ?? 0) - (a[1].finished ?? 0)),
    [studio.activity, studio.activeID],
  )
  const pausedGoals = Object.entries(studio.goals).filter(([, goal]) => goal.status === "paused" || goal.status === "stopped")

  return (
    <div tabIndex={0} className="scroll-area min-h-0 flex-1 overflow-y-auto px-6 pb-6 outline-none xl:px-8">
      <section className="glass rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="eyebrow">{t("ждут ответа")}</div>
            <p className="mt-1.5 max-w-[70ch] text-[12px] leading-relaxed text-muted">
              {t("Здесь собрано всё, что требует тебя: разрешения, вопросы агента, завершённые ходы и остановленные цели.")}
            </p>
          </div>
          <div className="flex items-center gap-2 font-mono text-[10.5px] text-faint">
            <span>{t("разрешений")}: {studio.permissions.length}</span>
            <span>·</span>
            <span>{t("вопросов")}: {studio.forms.length}</span>
            <span>·</span>
            <span>{t("завершено")}: {finished.length}</span>
          </div>
        </div>
      </section>

      {studio.permissions.length > 0 && (
        <section className="glass mt-3 rounded-2xl p-4">
          <div className="eyebrow flex items-center gap-1.5 text-warn">
            <ShieldQuestion size={12} />
            {t("нужно разрешение")} · {studio.permissions.length}
          </div>
          <div className="mt-3 space-y-2.5">
            {studio.permissions.map((request) => (
              <div key={request.id} className="rounded-xl border border-warn/30 bg-warn/[0.06] p-3">
                <div className="flex flex-wrap items-center gap-2 text-[12px] text-warn">
                  <span className="font-medium">{titleOf(request.sessionID)}</span>
                  <span className="rounded-md border border-warn/35 bg-warn/10 px-1.5 py-px font-mono text-[10.5px] uppercase tracking-[0.1em]">
                    {request.action}
                  </span>
                  {request.askAt && (
                    <span className="ml-auto flex items-center gap-1 font-mono text-[10.5px] text-warn/70">
                      <Clock size={10} />
                      {elapsed(request.askAt, Date.now())}
                    </span>
                  )}
                </div>
                {request.message && <div className="mt-1.5 text-[11.5px] leading-relaxed text-text/75">{request.message}</div>}
                {request.resources?.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {request.resources.slice(0, 4).map((resource) => (
                      <code key={resource} className="max-w-full truncate rounded-md border border-line bg-black/25 px-1.5 py-0.5 font-mono text-[10.5px] text-text/80" title={resource}>
                        {resource}
                      </code>
                    ))}
                  </div>
                )}
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void studio.replyPermission(request, "once")}
                    className="h-8 rounded-lg bg-accent px-3 text-[11.5px] font-medium text-on-accent transition-opacity hover:opacity-90"
                  >
                    {t("Разрешить один раз")}
                  </button>
                  <button
                    type="button"
                    onClick={() => void studio.replyPermission(request, "always")}
                    className="h-8 rounded-lg border border-line px-3 text-[11.5px] text-muted transition-colors hover:text-text"
                  >
                    {t("Всегда разрешать")}
                  </button>
                  <button
                    type="button"
                    onClick={() => void studio.replyPermission(request, "reject")}
                    className="h-8 rounded-lg border border-bad/40 px-3 text-[11.5px] text-bad transition-colors hover:bg-bad/10"
                  >
                    {t("Отклонить")}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpen(request.sessionID)}
                    className="ml-auto flex h-8 items-center gap-1 rounded-lg px-2 text-[11.5px] text-muted transition-colors hover:text-text"
                  >
                    {t("Открыть чат")}
                    <ArrowRight size={11} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {studio.forms.length > 0 && (
        <section className="glass mt-3 rounded-2xl p-4">
          <div className="eyebrow flex items-center gap-1.5 text-accent">
            <MessageCircleQuestion size={12} />
            {t("вопросы агента")} · {studio.forms.length}
          </div>
          <div className="mt-3">
            <FormPrompt
              forms={studio.forms}
              onReply={(form, answer) => void studio.replyForm(form, answer)}
              onCancel={(form) => void studio.cancelForm(form)}
            />
          </div>
        </section>
      )}

      {pausedGoals.length > 0 && (
        <section className="glass mt-3 rounded-2xl p-4">
          <div className="eyebrow flex items-center gap-1.5 text-warn">
            <Target size={12} />
            {t("цели ждут решения")} · {pausedGoals.length}
          </div>
          <div className="mt-3 space-y-2">
            {pausedGoals.map(([sessionID, goal]) => (
              <div key={sessionID} className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white/[0.02] px-3 py-2 text-[12px]">
                <span className="min-w-0 flex-1 truncate text-text/85">
                  {titleOf(sessionID)} — <span className="text-muted">{goal.text.slice(0, 100)}</span>
                </span>
                <span className="font-mono text-[10.5px] text-faint">{goal.reason || goal.status}</span>
                <button
                  type="button"
                  onClick={() => onOpen(sessionID)}
                  className="flex h-7 items-center gap-1 rounded-md border border-line px-2 text-[11px] text-muted transition-colors hover:text-text"
                >
                  {t("Открыть")}
                  <ArrowRight size={10} />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {finished.length > 0 && (
        <section className="glass mt-3 rounded-2xl p-4">
          <div className="eyebrow flex items-center gap-1.5 text-ok">
            <CheckCircle2 size={12} />
            {t("завершённые ходы")} · {finished.length}
          </div>
          <div className="mt-3 space-y-2">
            {finished.map(([sessionID, entry]) => {
              const session = studio.sessions.find((item) => item.id === sessionID)
              const failed = session?.outcome === "failed"
              return (
                <div key={sessionID} className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white/[0.02] px-3 py-2 text-[12px]">
                  {failed ? <TriangleAlert size={12} className="shrink-0 text-bad" /> : <CheckCircle2 size={12} className="shrink-0 text-ok" />}
                  <span className="min-w-0 flex-1 truncate text-text/85">{titleOf(sessionID)}</span>
                  <span className="font-mono text-[10.5px] text-faint">{relativeTime(entry.finished ?? Date.now())}</span>
                  <button
                    type="button"
                    onClick={() => onOpen(sessionID)}
                    className="flex h-7 items-center gap-1 rounded-md border border-line px-2 text-[11px] text-muted transition-colors hover:text-text"
                  >
                    {t("Открыть")}
                    <ArrowRight size={10} />
                  </button>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {studio.permissions.length === 0 && studio.forms.length === 0 && pausedGoals.length === 0 && finished.length === 0 && (
        <section className="glass mt-3 rounded-2xl p-10 text-center">
          <CheckCircle2 size={20} className="mx-auto text-ok" />
          <p className="mt-3 text-[13px] text-text">{t("Сейчас ничего не ждёт ответа")}</p>
          <p className="mt-1 text-[11.5px] text-faint">{t("Когда агенту понадобится разрешение или он задаст вопрос, это появится здесь.")}</p>
        </section>
      )}
    </div>
  )
}
