import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { motion } from "motion/react"
import { FileDiff as FileDiffIcon, RefreshCw, ShieldQuestion, Sparkles, Volume2 } from "lucide-react"
import type { Studio } from "../hooks/useStudio"
import type { AssistantPart, MessageInfo, ModelRef, SessionInfo } from "../lib/types"
import { Composer } from "../components/Composer"
import { Companion, type CompanionState } from "../components/Companion"
import { DiffDrawer } from "../components/DiffDrawer"
import { Inspector } from "../components/Inspector"
import { LiveMessageView, MessageGroup, MessageItem } from "../components/MessageItem"
import { SessionList } from "../components/SessionList"
import { SessionMenu } from "../components/SessionMenu"
import { RunBar } from "../components/RunBar"
import { BackgroundBar } from "../components/BackgroundBar"
import { relativeTime } from "../lib/format"
import { useVoice } from "../lib/voice"
import { t } from "../lib/i18n"


const SUGGESTIONS = [
  t("Что в этой папке? Дай короткий обзор."),
  t("Проверь, что сервисы подняты, и покажи статус."),
  t("Собери отчёт по последним логам в Temp."),
]

export function ChatsView({ studio, query, festive }: { studio: Studio; query: string; festive?: boolean }) {
  const bottom = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const [diffOpen, setDiffOpen] = useState(false)
  const [justDone, setJustDone] = useState(false)
  const [composerHeight, setComposerHeight] = useState(120)
  const composerRef = useRef<HTMLDivElement>(null)
  const previousStatus = useRef(studio.status)
  const voice = useVoice()
  const { auto: voiceAuto, speak: voiceSpeak } = voice
  const spokenTurn = useRef<string | null>(null)
  const finished = useRef(false)

  const models = useMemo(
    () => new Map(studio.models.map((model) => [`${model.providerID}:${model.id}`, model.name || model.modelID])),
    [studio.models],
  )

  useEffect(() => {
    const element = scroller.current
    if (!element) return
    const onScroll = () => {
      pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 140
    }
    element.addEventListener("scroll", onScroll, { passive: true })
    return () => element.removeEventListener("scroll", onScroll)
  }, [])

  useEffect(() => {
    pinned.current = true
    studio.clearDiff()
  }, [studio.activeID])

  // Keep the mascot sitting above the input, whatever height the composer takes.
  useEffect(() => {
    const element = composerRef.current
    if (!element) return
    const observer = new ResizeObserver(() => setComposerHeight(element.offsetHeight))
    observer.observe(element)
    setComposerHeight(element.offsetHeight)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!pinned.current) return
    bottom.current?.scrollIntoView({ block: "end" })
  }, [studio.messages.length, studio.live?.id, studio.activeID])

  // Celebrate the moment a turn lands, then settle back into idling.
  useEffect(() => {
    const was = previousStatus.current
    previousStatus.current = studio.status
    if (studio.status === "busy" || studio.status === "retry") finished.current = false
    if (was === "busy" && studio.status === "idle") {
      finished.current = true
      setJustDone(true)
      const timer = window.setTimeout(() => setJustDone(false), 2600)
      return () => window.clearTimeout(timer)
    }
  }, [studio.status])

  const groups = useMemo(() => {
    const result: MessageInfo[][] = []
    for (const message of studio.messages) {
      const previous = result[result.length - 1]
      if (message.type === "assistant" && previous?.[0]?.type === "assistant") previous.push(message)
      else result.push([message])
    }
    return result
  }, [studio.messages])

  // What the last request actually carried: new input plus the cached prefix.
  const contextUsed = useMemo(() => {
    const last = [...studio.messages].reverse().find((message) => message.type === "assistant" && message.tokens)
    if (!last?.tokens) return 0
    return (last.tokens.input ?? 0) + (last.tokens.cache?.read ?? 0)
  }, [studio.messages])

  // Plain words of the last answer: exactly what the speaker should read out loud.
  const lastAnswer = () => {
    const message = [...studio.messages].reverse().find((entry) => entry.type === "assistant")
    if (!message) return ""
    return (message.content ?? [])
      .map((part) => part as AssistantPart)
      .filter((part) => part.type === "text" && part.text)
      .map((part) => part.text ?? "")
      .join("\n\n")
  }

  const speakLast = useRef<() => void>(() => {})

  useEffect(() => {
    speakLast.current = () => {
      if (voice.speaking) {
        void voice.stop()
        return
      }
      const text = lastAnswer()
      if (text) void voice.speak(text)
    }
  })

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "l") {
        event.preventDefault()
        speakLast.current()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  // Auto-read only fresh turns: switching sessions must not replay old history out loud.
  useEffect(() => {
    if (!voiceAuto || !finished.current || studio.status !== "idle" || studio.live) return
    const message = [...studio.messages].reverse().find((entry) => entry.type === "assistant")
    if (!message || spokenTurn.current === message.id) return
    const text = (message.content ?? [])
      .map((part) => part as AssistantPart)
      .filter((part) => part.type === "text" && part.text)
      .map((part) => part.text ?? "")
      .join("\n\n")
    if (!text) return
    finished.current = false
    spokenTurn.current = message.id
    void voiceSpeak(text)
  }, [voiceAuto, voiceSpeak, studio.status, studio.messages, studio.live])

  const model: ModelRef | null =
    studio.activeSession?.model ??
    (studio.defaultModel ? { id: studio.defaultModel.id, providerID: studio.defaultModel.providerID } : null)
  const busy = studio.status === "busy" || studio.status === "retry"
  const offline = studio.connection === "offline"
  const activeActivity = studio.activeID ? studio.activity[studio.activeID] : undefined
  const backgroundJobs = useMemo(
    () =>
      studio.background
        .map((id) => studio.sessions.find((session) => session.id === id))
        .filter((session): session is SessionInfo => Boolean(session))
        .map((session) => ({ session, activity: studio.activity[session.id] })),
    [studio.background, studio.sessions, studio.activity],
  )

  const runningTool = studio.live?.tools.find((tool) => tool.status === "running" || tool.status === "streaming")
  const hasText = studio.live ? Object.keys(studio.live.texts).length > 0 : false
  const companion: CompanionState = offline
    ? "offline"
    : studio.activePermissions.length > 0
      ? "permission"
      : busy
        ? runningTool
          ? "tool"
          : hasText
            ? "streaming"
            : "thinking"
        : justDone
          ? "done"
          : "idle"

  const openDiff = () => {
    if (!studio.activeID) return
    void studio.loadDiff(studio.activeID)
    setDiffOpen(true)
  }

  const handleNew = useCallback(() => {
    void studio.createSession()
  }, [studio.createSession])

  // Offscreen turns skip layout and paint entirely; long histories stop costing frames.
  const offscreen = (index: number): React.CSSProperties | undefined =>
    index === 0
      ? undefined
      : ({ contentVisibility: "auto", containIntrinsicSize: "auto 140px" } as React.CSSProperties)

  return (
    <div className="flex min-h-0 flex-1 gap-3 px-6 pb-5 xl:px-8">
      <div className="hidden w-[286px] shrink-0 lg:block">
        <SessionList
          sessions={studio.sessions}
          activeID={studio.activeID}
          query={query}
          models={models}
          fallbackModel={studio.defaultModel?.name}
          activity={studio.activity}
          background={studio.background}
          onSelect={studio.selectSession}
          onNew={handleNew}
        />
      </div>

      <section className="glass relative flex min-h-0 min-w-0 flex-1 flex-col rounded-2xl">
        <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
          <label className="lg:hidden">
            <span className="sr-only">{t("Сессия")}</span>
            <select
              value={studio.activeID ?? ""}
              onChange={(event) => studio.selectSession(event.target.value)}
              className="h-8 max-w-[150px] rounded-lg border border-line bg-white/[0.05] px-2 text-[12px] text-text outline-none"
            >
              {studio.sessions.map((session) => (
                <option key={session.id} value={session.id} className="bg-ink-800">
                  {session.title?.trim() || t("Без названия")}
                </option>
              ))}
            </select>
          </label>

          <div className="hidden min-w-0 flex-1 lg:block">
            <div className="flex items-center gap-2">
              <span className="truncate text-[13px] font-medium text-text">
                {studio.activeSession?.title?.trim() || (studio.activeID ? t("Без названия") : t("Новый разговор"))}
              </span>
              {busy && (
                <span className="flex shrink-0 items-center gap-1 rounded-md border border-accent/30 bg-accent/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-accent">
                  <span className="pulse-dot size-1 rounded-full bg-accent" />
                  <span className="truncate max-w-[160px]">
                    {t(" работает")}{activeActivity?.tool ? ` · ${activeActivity.tool}` : ""}
                  </span>
                </span>
              )}
              {voice.speaking && (
                <button
                  type="button"
                  onClick={() => void voice.stop()}
                  title={t("Остановить озвучку")}
                  className="flex shrink-0 items-center gap-1 rounded-md border border-accent/30 bg-accent/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-accent transition-colors hover:bg-accent/20"
                >
                  <Volume2 size={9} />
                  {t(" стоп ")}</button>
              )}
            </div>
            <div className="mt-0.5 truncate font-mono text-[10px] text-faint">
              {studio.activeSession?.model?.id ?? studio.defaultModel?.name ?? t("модель по умолчанию")}
              {studio.activeSession
                ? ` · ${relativeTime(studio.activeSession.time.updated)}`
                : t(" · сессия появится после первого сообщения")}
            </div>
          </div>

          <button
            type="button"
            onClick={openDiff}
            title={t("Изменения файлов")}
            aria-label={t("Изменения файлов")}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white/[0.03] px-2 text-[11px] text-muted transition-colors hover:border-white/25 hover:text-text"
          >
            <FileDiffIcon size={13} />
            <span className="hidden sm:inline">{t("диф")}</span>
          </button>

          <SessionMenu
            session={studio.activeSession}
            onRename={(title) => studio.activeID && void studio.renameSession(studio.activeID, title)}
            onFork={() => studio.activeID && void studio.forkSession(studio.activeID)}
            onCompact={() => studio.activeID && void studio.compactSession(studio.activeID)}
            onExport={() => studio.activeSession && void studio.downloadExport(studio.activeSession.id, studio.activeSession.title)}
            onArchive={() => studio.activeID && void studio.archiveSession(studio.activeID)}
            onDelete={() => studio.activeID && void studio.deleteSession(studio.activeID)}
          />

          <button
            type="button"
            onClick={() => {
              if (studio.activeID) studio.selectSession(studio.activeID)
              else void studio.refreshSessions()
            }}
            className="grid size-8 place-items-center rounded-lg border border-line bg-white/[0.03] text-muted transition-colors hover:border-white/25 hover:text-text"
            aria-label={t("Обновить историю")}
            title={t("Обновить")}
          >
            <RefreshCw size={13} />
          </button>
        </div>

        <BackgroundBar
          jobs={backgroundJobs}
          onOpen={studio.selectSession}
          onDismiss={studio.dismissBackground}
        />

        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          {studio.messages.length === 0 && !studio.live && (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <div className="grid size-12 place-items-center rounded-2xl border border-line bg-white/[0.04]">
                <Sparkles size={20} className="text-accent" />
              </div>
              <h2 className="mt-4 font-display text-[20px] font-medium tracking-tight text-text">
                {offline ? t("Сервис OpenCode не отвечает") : t("С чего начнём?")}
              </h2>
              <p className="mt-1.5 max-w-[42ch] text-[12.5px] leading-relaxed text-muted">
                {offline
                  ? t("Открой приложение OpenCode — оно поднимает фоновый сервис. Соединение восстановится само.")
                  : t("Сообщение уходит в сессию OpenCode и возвращается сюда же: текст, инструменты, токены.")}
              </p>
              {!offline && (
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => void studio.send(suggestion)}
                      className="rounded-full border border-line bg-white/[0.03] px-3 py-1.5 text-[11.5px] text-muted transition-colors hover:border-white/25 hover:text-text"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {studio.loadingMessages && studio.messages.length === 0 && (
            <div className="space-y-4">
              {[0, 1, 2].map((row) => (
                <div key={row} className="animate-pulse space-y-2">
                  <div className="h-2.5 w-24 rounded-full bg-white/[0.06]" />
                  <div className="h-2.5 w-[70%] rounded-full bg-white/[0.05]" />
                  <div className="h-2.5 w-[52%] rounded-full bg-white/[0.04]" />
                </div>
              ))}
            </div>
          )}

          <div className="space-y-6 pb-24">
            {groups.map((group, index) =>
              group[0].type === "assistant" ? (
                <motion.div
                  key={group[0].id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                  style={offscreen(index)}
                >
                  <MessageGroup messages={group} />
                </motion.div>
              ) : (
                <motion.div
                  key={group[0].id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                  style={offscreen(index)}
                >
                  <MessageItem message={group[0]} />
                </motion.div>
              ),
            )}
            {studio.live && <LiveMessageView live={studio.live} />}
          </div>
          <div ref={bottom} />
        </div>

        <div
          className="pointer-events-none absolute right-2 z-20 origin-bottom-right scale-[0.84] sm:right-3 sm:scale-100"
          style={{ bottom: composerHeight + 10 }}
        >
          <div className="pointer-events-auto">
            <Companion state={companion} toolName={runningTool?.name} size={86} festive={festive} />
          </div>
        </div>

        {studio.activePermissions.length > 0 && (
          <div className="space-y-2 border-t border-line/70 bg-warn/[0.04] px-4 py-3">
            {studio.activePermissions.map((request) => (
              <div key={request.id} className="rounded-xl border border-warn/30 bg-warn/[0.07] p-3">
                <div className="flex items-center gap-2 text-[12px] text-warn">
                  <ShieldQuestion size={14} />
                  <span className="font-medium">{t("Нужно разрешение: ")}{request.action}</span>
                </div>
                <div className="mt-1 truncate font-mono text-[10.5px] text-muted" title={request.resources.join(", ")}>
                  {request.resources.join(" · ").slice(0, 160) || "—"}
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void studio.replyPermission(request, "once")}
                    className="h-7 rounded-lg bg-warn px-3 text-[11.5px] font-medium text-black transition-opacity hover:opacity-90"
                  >
                    {t(" Разрешить ")}</button>
                  <button
                    type="button"
                    onClick={() => void studio.replyPermission(request, "always")}
                    className="h-7 rounded-lg border border-warn/40 px-3 text-[11.5px] text-warn transition-colors hover:bg-warn/10"
                  >
                    {t(" Всегда ")}</button>
                  <button
                    type="button"
                    onClick={() => void studio.replyPermission(request, "reject")}
                    className="h-7 rounded-lg border border-line px-3 text-[11.5px] text-muted transition-colors hover:text-text"
                  >
                    {t(" Отклонить ")}</button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div ref={composerRef}>
          <RunBar
            activity={activeActivity}
            onBackground={() => void studio.sendToBackground()}
            onStop={() => void studio.stop()}
          />
          <Composer
            busy={busy}
            models={studio.models}
            model={model}
            onModel={(next) => void studio.switchModel(next)}
            agents={studio.agents}
            agent={studio.activeSession?.agent ?? "build"}
            onAgent={(next) => studio.activeID && void studio.setAgent(studio.activeID, next)}
            commands={studio.commands}
            skills={studio.skills}
            directory={studio.directory}
            onSend={(text, attachments) => void studio.send(text, attachments)}
            onStop={() => void studio.stop()}
            disabled={offline}
          />
        </div>
      </section>

      <Inspector
        session={studio.activeSession}
        models={studio.models}
        fallbackModel={model}
        contextUsed={contextUsed}
        status={studio.status}
        pending={studio.activePermissions.length}
        onStop={() => void studio.stop()}
        onRefresh={() => studio.activeID && studio.selectSession(studio.activeID)}
      />

      <DiffDrawer
        open={diffOpen}
        diffs={studio.diff}
        loading={studio.diffLoading}
        onClose={() => setDiffOpen(false)}
        onRefresh={() => studio.activeID && void studio.loadDiff(studio.activeID)}
      />
    </div>
  )
}
