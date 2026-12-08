import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Columns2, Columns3, FileDiff as FileDiffIcon, Minimize2, RefreshCw, ShieldQuestion, Sparkles, Target, Terminal, Volume2 } from "lucide-react"
import type { Studio } from "../hooks/useStudio"
import type { AssistantPart, MessageInfo, ModelRef, SessionInfo } from "../lib/types"
import { Composer } from "../components/Composer"
import { ConsolePanel } from "../components/ConsolePanel"
import { DiffDrawer } from "../components/DiffDrawer"
import { GoalBar } from "../components/GoalBar"
import { GoalDialog } from "../components/GoalDialog"
import { MultiRunDialog } from "../components/MultiRunDialog"
import { SecondaryPane } from "../components/SecondaryPane"
import { SplitPicker } from "../components/SplitPicker"
import { Inspector } from "../components/Inspector"
import { LiveMessageView, MessageGroup, MessageItem } from "../components/MessageItem"
import { SessionList } from "../components/SessionList"
import { SessionMenu } from "../components/SessionMenu"
import { RunBar } from "../components/RunBar"
import { BackgroundBar } from "../components/BackgroundBar"
import { compact, relativeTime, elapsed } from "../lib/format"
import { modelLabel } from "../lib/modelLabel"
import { setSplitPane } from "../lib/activePane"
import { setSplit, useSplit } from "../lib/split"
import { hasPricing } from "../lib/cost"
import { useTicker } from "../hooks/useTicker"
import { queueCompose } from "../lib/composeQueue"
import { useVoice } from "../lib/voice"
import { t } from "../lib/i18n"


const SUGGESTIONS = [
  t("Что в этой папке? Дай короткий обзор."),
  t("Проверь, что сервисы подняты, и покажи статус."),
  t("Собери отчёт по последним логам в Temp."),
]

export function ChatsView({
  studio,
  query,
  onQuery,
  openDiffSignal,
  openSplitSignal,
  openRunSignal,
  openGoalSignal,
}: {
  studio: Studio
  query: string
  onQuery?: (value: string) => void
  openDiffSignal?: number
  openSplitSignal?: number
  openRunSignal?: number
  openGoalSignal?: number
}) {
  const bottom = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const [diffOpen, setDiffOpen] = useState(false)
  const [goalOpen, setGoalOpen] = useState(false)
  const [runOpen, setRunOpen] = useState(false)
  const [splitOpen, setSplitOpen] = useState(false)
  const [consoleOpen, setConsoleOpen] = useState(false)
  const [rejecting, setRejecting] = useState<{ id: string; reason: string } | null>(null)
  const splitID = useSplit()
  const composerRef = useRef<HTMLDivElement>(null)
  const voice = useVoice()
  const { auto: voiceAuto, speak: voiceSpeak } = voice
  const spokenTurn = useRef<string | null>(null)
  const finished = useRef(false)

  const models = useMemo(
    () => new Map(studio.models.map((model) => [`${model.providerID}:${model.id}`, model.name || model.modelID])),
    [studio.models],
  )

  // Context pressure drives the "compress" nudge: the same numbers the wheel shows.
  const activeModel = useMemo(() => {
    const ref = studio.activeSession?.model ?? studio.defaultModel
    if (!ref) return studio.defaultModel
    return studio.models.find((model) => model.id === ref.id && model.providerID === ref.providerID) ?? studio.defaultModel
  }, [studio.activeSession?.model, studio.defaultModel, studio.models])
  const contextLimit = activeModel?.limit?.context ?? 0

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

  useEffect(() => {
    if (!pinned.current) return
    bottom.current?.scrollIntoView({ block: "end" })
  }, [studio.messages.length, studio.live?.id, studio.activeID])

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
      if ((event.ctrlKey || event.metaKey) && event.key === "`") {
        event.preventDefault()
        setConsoleOpen((value) => !value)
        return
      }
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
  const permissions = useMemo(
    () => [...studio.activePermissions].sort((a, b) => (a.askAt ?? 0) - (b.askAt ?? 0)),
    [studio.activePermissions],
  )
  const now = useTicker(permissions.length > 0, 1000)
  const activeActivity = studio.activeID ? studio.activity[studio.activeID] : undefined
  const goal = studio.activeID ? studio.goals[studio.activeID] : undefined
  const goalSpent = goal
    ? Math.max(
        0,
        (studio.activeSession?.tokens?.input ?? 0) +
          (studio.activeSession?.tokens?.cache?.read ?? 0) +
          (studio.activeSession?.tokens?.output ?? 0) -
          goal.tokensAtStart,
      )
    : 0
  const backgroundJobs = useMemo(
    () =>
      studio.background
        .map((id) => studio.sessions.find((session) => session.id === id))
        .filter((session): session is SessionInfo => Boolean(session))
        .map((session) => ({ session, activity: studio.activity[session.id] })),
    [studio.background, studio.sessions, studio.activity],
  )

  const openDiff = () => {
    if (!studio.activeID) return
    void studio.loadDiff(studio.activeID)
    setDiffOpen(true)
  }

  useEffect(() => {
    if (splitID && !studio.sessions.some((session) => session.id === splitID)) setSplit(null)
    if (splitID && splitID === studio.activeID) setSplit(null)
  }, [splitID, studio.sessions, studio.activeID])

  const splitSession = splitID ? studio.sessions.find((session) => session.id === splitID) ?? null : null

  useEffect(() => {
    setSplitPane(splitID)
    return () => setSplitPane(null)
  }, [splitID])

  // The command palette asks the chat view to show changes without knowing its state.
  useEffect(() => {
    if (!openDiffSignal) return
    openDiff()
  }, [openDiffSignal])

  useEffect(() => {
    if (!openSplitSignal) return
    setSplitOpen(true)
  }, [openSplitSignal])

  useEffect(() => {
    if (!openRunSignal) return
    setRunOpen(true)
  }, [openRunSignal])

  useEffect(() => {
    if (!openGoalSignal) return
    setGoalOpen(true)
  }, [openGoalSignal])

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
          permissions={studio.permissions}
          onSelect={studio.selectSession}
          onNew={handleNew}
          onQuery={onQuery}
          splitID={splitID}
        />
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 gap-3">
      <section className="glass relative flex min-h-0 min-w-0 flex-1 flex-col rounded-2xl">
        <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
          <label className="lg:hidden">
            <span className="sr-only">{t("Сессия")}</span>
            <select
              value={studio.activeID ?? ""}
              onChange={(event) => studio.selectSession(event.target.value)}
              className="h-8 max-w-[150px] rounded-lg border border-line-field bg-white/[0.05] px-2 text-[12px] text-text outline-none"
            >
              {studio.sessions.map((session) => (
                <option key={session.id} value={session.id} className="bg-ink-800">
                  {session.title?.trim() || t("Без названия")}
                </option>
              ))}
            </select>
          </label>

          <div className={splitSession ? "min-w-0 flex-1" : "hidden min-w-0 flex-1 lg:block"}>
            <div className="flex items-center gap-2">
              <span className="truncate text-[13px] font-medium text-text">
                {studio.activeSession?.title?.trim() || (studio.activeID ? t("Без названия") : t("Новый разговор"))}
              </span>
              {busy && (
                <span className="flex shrink-0 items-center gap-1 rounded-md border border-accent/30 bg-accent/10 px-1.5 py-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-accent">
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
                  className="flex shrink-0 items-center gap-1 rounded-md border border-accent/30 bg-accent/10 px-1.5 py-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-accent transition-colors hover:bg-accent/20"
                >
                  <Volume2 size={9} />
                  {t(" стоп ")}</button>
              )}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 truncate font-mono text-[11px] text-faint">
              <span className="truncate">
                {modelLabel(studio.models, studio.activeSession?.model ?? studio.defaultModel) || t("Модель по умолчанию")}
              </span>
              {studio.activeSession ? (
                <>
                  <span>·</span>
                  <span className="shrink-0">{relativeTime(studio.activeSession.time.updated)}</span>
                  {splitSession && (
                    <>
                      <span>·</span>
                      <span className="shrink-0">
                        {compact((studio.activeSession.tokens?.input ?? 0) + (studio.activeSession.tokens?.output ?? 0))} tok
                      </span>
                      {hasPricing(studio.sessions, studio.totals?.cost) && (
                        <>
                          <span>·</span>
                          <span className="shrink-0">${(studio.activeSession.cost ?? 0).toFixed(2)}</span>
                        </>
                      )}
                    </>
                  )}
                </>
              ) : null}
            </div>
          </div>

          <button
            type="button"
            onClick={() => (splitSession ? setSplit(null) : setSplitOpen(true))}
            title={splitSession ? t("Закрыть вторую сессию") : t("Вторая сессия рядом")}
            aria-label={splitSession ? t("Закрыть вторую сессию") : t("Вторая сессия рядом")}
            className={`flex h-8 items-center gap-1.5 rounded-lg border px-2 text-[11px] transition-colors ${
              splitSession
                ? "border-accent/35 bg-accent/10 text-accent hover:bg-accent/15"
                : "border-line bg-white/[0.03] text-muted hover:border-white/25 hover:text-text"
            }`}
          >
            <Columns2 size={13} />
            <span className="hidden sm:inline">{t("рядом")}</span>
          </button>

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

          <button
            type="button"
            onClick={() => setConsoleOpen((value) => !value)}
            title={t("Консоль · Ctrl+`")}
            aria-label={t("Консоль")}
            aria-pressed={consoleOpen}
            className={`flex h-8 items-center gap-1.5 rounded-lg border px-2 text-[11px] transition-colors ${
              consoleOpen
                ? "border-accent/35 bg-accent/10 text-accent hover:bg-accent/15"
                : "border-line bg-white/[0.03] text-muted hover:border-white/25 hover:text-text"
            }`}
          >
            <Terminal size={13} />
            <span className="hidden sm:inline">{t("консоль")}</span>
          </button>

          <button
            type="button"
            onClick={() => setRunOpen(true)}
            title={t("Мультизапуск")}
            aria-label={t("Мультизапуск")}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white/[0.03] px-2 text-[11px] text-muted transition-colors hover:border-white/25 hover:text-text"
          >
            <Columns3 size={13} />
            <span className="hidden sm:inline">{t("прогон")}</span>
          </button>

          <button
            type="button"
            onClick={() => setGoalOpen(true)}
            title={t("Цель сессии")}
            aria-label={t("Цель сессии")}
            className={`flex h-8 items-center gap-1.5 rounded-lg border px-2 text-[11px] transition-colors ${
              goal
                ? "border-accent/35 bg-accent/10 text-accent hover:bg-accent/15"
                : "border-line bg-white/[0.03] text-muted hover:border-white/25 hover:text-text"
            }`}
          >
            <Target size={13} />
            <span className="hidden sm:inline">{t("цель")}</span>
          </button>

          {studio.activeID && contextLimit > 0 && contextUsed / contextLimit >= 0.8 && (
            <button
              type="button"
              onClick={() => studio.activeID && void studio.compactSession(studio.activeID)}
              title={t("Контекст заполнен на {n}% — сжать историю, чтобы ответы не обрезались", {
                n: Math.round((contextUsed / contextLimit) * 100),
              })}
              aria-label={t("Сжать контекст")}
              className="flex h-8 items-center gap-1.5 rounded-lg border border-warn/40 bg-warn/10 px-2 text-[11px] text-warn transition-colors hover:bg-warn/15"
            >
              <Minimize2 size={13} />
              <span className="hidden sm:inline">{t("сжать")}</span>
              <span className="font-mono text-[10.5px]">{Math.round((contextUsed / contextLimit) * 100)}%</span>
            </button>
          )}

          <SessionMenu
            session={studio.activeSession}
            onRename={(title) => studio.activeID && void studio.renameSession(studio.activeID, title)}
            onFork={() => studio.activeID && void studio.forkSession(studio.activeID)}
            onCompact={() => studio.activeID && void studio.compactSession(studio.activeID)}
            onExport={() => studio.activeSession && void studio.downloadExport(studio.activeSession.id, studio.activeSession.title)}
            onArchive={() => studio.activeID && void studio.archiveSession(studio.activeID)}
            onDelete={() => {
              if (!studio.activeID) return
              void studio.deleteSession(studio.activeID).then(() => {
                window.setTimeout(() => document.getElementById("session-list")?.focus(), 80)
              })
            }}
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



        <div
          ref={scroller}
          role="log"
          aria-live="polite"
          aria-relevant="additions text"
          aria-busy={busy || Boolean(studio.live)}
          aria-label={t("Лента сообщений")}
          tabIndex={0}
          className="scroll-area min-h-0 flex-1 overflow-y-auto px-5 py-5 outline-none"
        >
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

          <div className="w-full max-w-[74ch] space-y-6 pb-24">
            {groups.map((group, index) =>
              group[0].type === "assistant" ? (
                <div key={group[0].id} style={offscreen(index)}>
                  <MessageGroup messages={group} />
                </div>
              ) : (
                <div key={group[0].id} style={offscreen(index)}>
                  <MessageItem message={group[0]} />
                </div>
              ),
            )}
            {studio.live && <LiveMessageView live={studio.live} />}
          </div>
          <div ref={bottom} />
        </div>

        {permissions.length > 0 && (
          <div className="space-y-2 border-t border-line/70 bg-warn/[0.04] px-4 py-3">
            {permissions.map((request) => (
              <div key={request.id} className="rounded-xl border border-warn/30 bg-warn/[0.07] p-3">
                <div className="flex items-start gap-2 text-[12px] text-warn">
                  <ShieldQuestion size={14} className="mt-0.5 shrink-0" />
                  <span className="font-medium">{t("Агент просит разрешение")}</span>
                  <span className="rounded-md border border-warn/35 bg-warn/10 px-1.5 py-px font-mono text-[10.5px] uppercase tracking-[0.1em]">
                    {request.action}
                  </span>
                  {request.askAt && (
                    <span className="ml-auto shrink-0 font-mono text-[10.5px] text-warn/70">
                      {t("ждёт ")}{elapsed(request.askAt, now)}
                    </span>
                  )}
                </div>
                {request.message && <div className="mt-1.5 text-[11.5px] leading-relaxed text-text/75">{request.message}</div>}
                {request.resources.length > 0 && (
                  <ul className="mt-1.5 max-h-24 space-y-0.5 overflow-y-auto pr-1 font-mono text-[10.5px] leading-relaxed text-muted">
                    {request.resources.map((resource) => (
                      <li key={resource} className="break-all">
                        {resource}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void studio.replyPermission(request, "once")}
                    className="h-8 rounded-lg bg-warn px-3 text-[11.5px] font-medium text-black transition-opacity hover:opacity-90"
                  >
                    {t(" Разрешить один раз ")}</button>
                  <button
                    type="button"
                    onClick={() => void studio.replyPermission(request, "always")}
                    aria-describedby={`perm-${request.id}-scope`}
                    className="h-8 rounded-lg border border-warn/40 px-3 text-[11.5px] text-warn transition-colors hover:bg-warn/10"
                  >
                    {t(" Всегда для инструмента ")}</button>
                  <button
                    type="button"
                    onClick={() => void studio.replyPermission(request, "reject")}
                    className="h-8 rounded-lg border border-line px-3 text-[11.5px] text-muted transition-colors hover:text-text"
                  >
                    {t(" Отклонить ")}</button>
                  <button
                    type="button"
                    onClick={() =>
                      setRejecting(
                        rejecting?.id === request.id ? null : { id: request.id, reason: "" },
                      )
                    }
                    aria-expanded={rejecting?.id === request.id}
                    className="h-8 rounded-lg border border-line px-3 text-[11.5px] text-muted transition-colors hover:text-text"
                  >
                    {t("С причиной")}
                  </button>
                </div>
                {rejecting?.id === request.id && (
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      autoFocus
                      value={rejecting.reason}
                      onChange={(event) => setRejecting({ id: request.id, reason: event.target.value })}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault()
                          void studio.replyPermission(request, "reject", rejecting.reason)
                          setRejecting(null)
                        }
                      }}
                      placeholder={t("Что не так — агент прочитает это как замечание")}
                      aria-label={t("Причина отказа")}
                      className="h-8 min-w-0 flex-1 rounded-lg border border-line-field bg-white/[0.04] px-2.5 text-[11.5px] text-text outline-none placeholder:text-faint focus:border-accent/60"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        void studio.replyPermission(request, "reject", rejecting.reason)
                        setRejecting(null)
                      }}
                      className="h-8 shrink-0 rounded-lg bg-bad/90 px-3 text-[11.5px] font-medium text-white transition-opacity hover:opacity-90"
                    >
                      {t("Отклонить с причиной")}
                    </button>
                  </div>
                )}
                <p id={`perm-${request.id}-scope`} className="mt-1.5 text-[10.5px] leading-relaxed text-faint">
                  {t("«Всегда» разрешает этот инструмент до конца сессии — при следующем запуске сессии решение спросят снова.")}
                </p>
              </div>
            ))}
          </div>
        )}

        <div ref={composerRef}>
          {consoleOpen && (
            <ConsolePanel directory={studio.directory} onClose={() => setConsoleOpen(false)} />
          )}
          {goal && (
            <GoalBar
              goal={goal}
              spent={goalSpent}
              onPause={() => studio.activeID && studio.pauseGoal(studio.activeID)}
              onResume={() => studio.activeID && studio.resumeGoal(studio.activeID)}
              onStop={() => studio.activeID && studio.stopGoal(studio.activeID)}
              onClear={() => studio.activeID && studio.clearGoal(studio.activeID)}
            />
          )}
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
            draftKey={studio.activeID}
            onSend={(text, attachments) => void studio.send(text, attachments)}
            onStop={() => void studio.stop()}
            disabled={offline}
          />
        </div>
      </section>

      {splitSession && (
        <SecondaryPane
          session={splitSession}
          studio={studio}
          onClose={() => setSplit(null)}
          onPromote={() => {
            const previous = studio.activeID
            studio.selectSession(splitSession.id)
            setSplit(previous ?? null)
          }}
        />
      )}
      </div>

      {!splitSession && (
        <Inspector
          session={studio.activeSession}
          models={studio.models}
          fallbackModel={model}
          contextUsed={contextUsed}
          status={studio.status}
        />
      )}

      <GoalDialog
        open={goalOpen}
        onClose={() => setGoalOpen(false)}
        onStart={(input) => void studio.startGoal(input)}
      />

      <MultiRunDialog
        open={runOpen}
        onClose={() => setRunOpen(false)}
        models={studio.models}
        onStart={(input) => void studio.startRun(input)}
      />

      <SplitPicker
        open={splitOpen}
        onClose={() => setSplitOpen(false)}
        sessions={studio.sessions}
        activeID={studio.activeID}
        onPick={(id) => setSplit(id)}
      />

      <DiffDrawer
        open={diffOpen}
        sessionID={studio.activeID}
        diffs={studio.diff}
        loading={studio.diffLoading}
        onClose={() => setDiffOpen(false)}
        onRefresh={() => studio.activeID && void studio.loadDiff(studio.activeID)}
        onComment={(text) => {
          queueCompose(text)
          window.setTimeout(() => document.getElementById("composer-input")?.focus(), 120)
        }}
      />
    </div>
  )
}
