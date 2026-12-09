import { useEffect, useMemo, useRef, useState } from "react"
import { ArrowLeftRight, RefreshCw, ShieldQuestion, X } from "lucide-react"
import type { Studio } from "../hooks/useStudio"
import { useSessionPane } from "../hooks/useSessionPane"
import type { MessageInfo, ModelRef, SessionInfo } from "../lib/types"
import { Composer } from "./Composer"
import { LiveMessageView, MessageGroup, MessageItem } from "./MessageItem"
import { relativeTime } from "../lib/format"
import { setActivePane } from "../lib/activePane"
import { t } from "../lib/i18n"


export function SecondaryPane({
  session,
  studio,
  onClose,
  onPromote,
}: {
  session: SessionInfo
  studio: Studio
  onClose: () => void
  onPromote: () => void
}) {
  const pane = useSessionPane(session.id, studio.onStudioEvent)
  const scroller = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const [error, setError] = useState<string | null>(null)

  // Closing the split hands the keyboard shortcuts back to the main composer.
  useEffect(() => () => setActivePane("main"), [])

  const models = useMemo(
    () => new Map(studio.models.map((model) => [`${model.providerID}:${model.id}`, model.name || model.modelID])),
    [studio.models],
  )
  const activity = studio.activity[session.id]
  const busy = activity?.status === "busy" || activity?.status === "retry"
  const permissions = studio.permissions.filter((request) => request.sessionID === session.id)
  const model: ModelRef | null =
    session.model ??
    (studio.defaultModel ? { id: studio.defaultModel.id, providerID: studio.defaultModel.providerID } : null)

  const groups = useMemo(() => {
    const result: MessageInfo[][] = []
    for (const message of pane.messages) {
      const previous = result[result.length - 1]
      if (message.type === "assistant" && previous?.[0]?.type === "assistant") previous.push(message)
      else result.push([message])
    }
    return result
  }, [pane.messages])

  useEffect(() => {
    if (!pinned.current) return
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight })
  }, [pane.messages.length, pane.live?.id])

  return (
    <section className="glass relative flex min-h-0 min-w-0 flex-1 flex-col rounded-2xl">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-medium text-text">
            {session.title?.trim() || t("Без названия")}
          </span>
          <span className="mt-0.5 block truncate font-mono text-[10.5px] text-faint">
            {session.model ? models.get(`${session.model.providerID}:${session.model.id}`) ?? session.model.id : studio.defaultModel?.name ?? t("модель по умолчанию")}
            {` · ${relativeTime(session.time.updated)}`}
          </span>
        </span>
        {busy && (
          <span className="flex shrink-0 items-center gap-1 rounded-md border border-accent/30 bg-accent/10 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.1em] text-accent">
            <span className="pulse-dot size-1 rounded-full bg-accent" />
            {t(" работает")}
          </span>
        )}
        <button
          type="button"
          onClick={onPromote}
          aria-label={t("Открыть в основном окне")}
          title={t("Открыть в основном окне")}
          className="grid size-7 shrink-0 place-items-center rounded-md border border-line text-muted transition-colors hover:text-text"
        >
          <ArrowLeftRight size={11} />
        </button>
        <button
          type="button"
          onClick={() => void pane.reload()}
          aria-label={t("Обновить историю")}
          title={t("Обновить")}
          className="grid size-7 shrink-0 place-items-center rounded-md border border-line text-muted transition-colors hover:text-text"
        >
          <RefreshCw size={11} className={pane.loading ? "animate-spin" : ""} />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("Закрыть панель")}
          title={t("Закрыть панель")}
          className="grid size-7 shrink-0 place-items-center rounded-md border border-line text-muted transition-colors hover:text-text"
        >
          <X size={12} />
        </button>
      </div>

      <div
        ref={scroller}
        role="log"
        aria-live="polite"
        aria-label={t("Лента второй сессии")}
        onScroll={(event) => {
          const element = event.currentTarget
          pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 120
        }}
        className="scroll-area min-h-0 flex-1 overflow-y-auto px-4 py-4"
      >
        {pane.loading && pane.messages.length === 0 && (
          <p className="py-10 text-center font-mono text-[11px] text-faint">{t("Загружаю историю…")}</p>
        )}
        {!pane.loading && pane.messages.length === 0 && (
          <p className="py-10 text-center text-[12px] text-muted">{t("В этой сессии пока нет сообщений.")}</p>
        )}
        <div className="space-y-4">
          {groups.map((group) =>
            group[0].type === "assistant" ? (
              <MessageGroup key={group[0].id} messages={group} />
            ) : (
              <MessageItem key={group[0].id} message={group[0]} />
            ),
          )}
          {pane.live && <LiveMessageView live={pane.live} />}
        </div>
      </div>

      {error && <p className="border-t border-bad/20 bg-bad/[0.06] px-3 py-1.5 text-[11px] text-bad">{error}</p>}

      {permissions.length > 0 && (
        <div className="space-y-2 border-t border-line/70 bg-warn/[0.04] px-3 py-2">
          {permissions.map((request) => (
            <div key={request.id} className="rounded-lg border border-warn/30 bg-warn/[0.07] p-2">
              <div className="flex items-center gap-1.5 text-[11px] text-warn">
                <ShieldQuestion size={12} />
                <span className="truncate">{request.action}</span>
              </div>
              <div className="mt-2 flex gap-1.5">
                <button
                  type="button"
                  onClick={() => void studio.replyPermission(request, "once")}
                  className="h-6 rounded-md bg-warn px-2 text-[10.5px] font-medium text-black"
                >
                  {t("Разрешить")}
                </button>
                <button
                  type="button"
                  onClick={() => void studio.replyPermission(request, "reject")}
                  className="h-6 rounded-md border border-line px-2 text-[10.5px] text-muted hover:text-text"
                >
                  {t("Отклонить")}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Composer
        busy={busy}
        models={studio.models}
        model={model}
        onModel={(next) => void studio.setSessionModel(session.id, next)}
        agents={studio.agents}
        agent={session.agent ?? "build"}
        onAgent={(next) => void studio.setAgent(session.id, next)}
        commands={studio.commands}
        skills={studio.skills}
        directory={studio.directory}
        draftKey={session.id}
        pane="secondary"
        onSend={(text, attachments) => {
          setError(null)
          void pane.send(text, attachments).catch((cause) => {
            setError(cause instanceof Error ? cause.message : t("Сообщение не отправилось"))
          })
        }}
        onStop={() => void studio.stopSession(session.id)}
        disabled={studio.connection === "offline"}
      />
    </section>
  )
}
