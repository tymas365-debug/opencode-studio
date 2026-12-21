import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Columns2, Columns3, Copy, FileDiff as FileDiffIcon, GitBranch, Globe, ListChecks, Minimize2, MoreHorizontal, RefreshCw, ShieldQuestion, Sparkles, Target, Terminal, Volume2, Workflow } from "lucide-react"
import type { Studio } from "../hooks/useStudio"
import type { AssistantPart, MessageInfo, ModelRef, SessionInfo } from "../lib/types"
import { Composer } from "../components/Composer"
import { BrowserPane } from "../components/BrowserPane"
import { ConfirmDialog } from "../components/ConfirmDialog"
import { ConsolePanel } from "../components/ConsolePanel"
import { DiffDrawer } from "../components/DiffDrawer"
import { GoalBar } from "../components/GoalBar"
import { GoalDialog } from "../components/GoalDialog"
import { PlanDialog } from "../components/PlanDialog"
import { OrchestratorDialog } from "../components/OrchestratorDialog"
import { MultiRunDialog } from "../components/MultiRunDialog"
import { FormPrompt } from "../components/FormPrompt"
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
import { closeBrowser, setBrowserOpen, useBrowserPanel } from "../lib/browserPanel"
import { hasPricing } from "../lib/cost"
import { useTicker } from "../hooks/useTicker"
import { queueCompose } from "../lib/composeQueue"
import { api } from "../lib/api"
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
  const scroller = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const [diffOpen, setDiffOpen] = useState(false)
  const [goalOpen, setGoalOpen] = useState(false)
  const [planOpen, setPlanOpen] = useState(false)
  const [orchestratorOpen, setOrchestratorOpen] = useState(false)
  const [selectionQuote, setSelectionQuote] = useState<string | null>(null)
  const [planDismissed, setPlanDismissed] = useState(false)
  const [runOpen, setRunOpen] = useState(false)
  const [splitOpen, setSplitOpen] = useState(false)
  const [consoleOpen, setConsoleOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const moreRef = useRef<HTMLDivElement>(null)
  const [rulesOpen, setRulesOpen] = useState(false)
  const [rules, setRules] = useState<{ key: string; text: string }[]>([])
  const [ruleText, setRuleText] = useState("")
  const [revertOpen, setRevertOpen] = useState(false)
  const [dialogBusy, setDialogBusy] = useState(false)
  const [dialogError, setDialogError] = useState<string | null>(null)
  const [assist, setAssist] = useState<null | "second" | "side">(null)
  const [assistPrompt, setAssistPrompt] = useState("")
  const [assistAnswer, setAssistAnswer] = useState("")
  const [moveOpen, setMoveOpen] = useState(false)
  const [moveDir, setMoveDir] = useState("")
  const [confirmCompact, setConfirmCompact] = useState(false)
  const [visibleGroups, setVisibleGroups] = useState(120)
  const [openTabs, setOpenTabs] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem("ocstudio.openTabs") || "[]")
      const list = Array.isArray(saved) ? saved.filter((item): item is string => typeof item === "string") : []
      return list.slice(-12)
    } catch {
      return []
    }
  })
  const closedTabs = useRef<string[]>([])
  const [rejecting, setRejecting] = useState<{ id: string; reason: string } | null>(null)
  const [expandedResources, setExpandedResources] = useState<Record<string, boolean>>({})
  const splitID = useSplit()
  const composerRef = useRef<HTMLDivElement>(null)
  const browser = useBrowserPanel()
  const voice = useVoice()
  const { auto: voiceAuto, speak: voiceSpeak } = voice
  const spokenTurn = useRef<string | null>(null)
  const busyTurn = useRef(false)
  const announced = useRef<string | null>(null)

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

  const scrollToBottom = useCallback(() => {
    const element = scroller.current
    if (element) element.scrollTop = element.scrollHeight
  }, [])

  // Opening a session always lands on the newest message, even when images and
  // code blocks change the height after the first paint.
  useEffect(() => {
    if (!studio.activeID || studio.loadingMessages) return
    pinned.current = true
    scrollToBottom()
    const first = window.setTimeout(scrollToBottom, 80)
    const second = window.setTimeout(scrollToBottom, 320)
    return () => {
      window.clearTimeout(first)
      window.clearTimeout(second)
    }
  }, [studio.activeID, studio.loadingMessages, scrollToBottom])

  // Follow new content only while the reader is already at the bottom.
  useEffect(() => {
    if (!pinned.current) return
    scrollToBottom()
  }, [studio.messages.length, studio.live?.id, scrollToBottom])

  // Attachments and late layout grow the feed: keep the bottom pinned.
  useEffect(() => {
    const element = scroller.current
    const inner = content.current
    if (!element || !inner) return
    const observer = new ResizeObserver(() => {
      if (pinned.current) element.scrollTop = element.scrollHeight
    })
    observer.observe(inner)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    setVisibleGroups(120)
    setPlanDismissed(false)
  }, [studio.activeID])

  // Open session tabs: the active chat joins them, and the choice survives a reload.
  useEffect(() => {
    if (!studio.activeID) return
    setOpenTabs((current) => {
      const next = current.includes(studio.activeID!)
        ? current
        : [...current, studio.activeID!].slice(-12)
      try {
        window.localStorage.setItem("ocstudio.openTabs", JSON.stringify(next))
      } catch {
        /* private mode */
      }
      return next
    })
  }, [studio.activeID])

  const closeTab = (id: string) => {
    setOpenTabs((current) => {
      const index = current.indexOf(id)
      const next = current.filter((item) => item !== id)
      closedTabs.current = [...closedTabs.current.filter((item) => item !== id), id].slice(-20)
      try {
        window.localStorage.setItem("ocstudio.openTabs", JSON.stringify(next))
      } catch {
        /* private mode */
      }
      if (id === studio.activeID) {
        const fallback = next[Math.min(index, next.length - 1)] ?? next[0]
        if (fallback) studio.selectSession(fallback)
        else void studio.createSession()
      }
      return next
    })
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !event.shiftKey || event.key.toLowerCase() !== "t") return
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return
      event.preventDefault()
      const id = closedTabs.current.pop()
      if (id) studio.selectSession(id)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [studio.selectSession])

  const groups = useMemo(() => {
    const result: MessageInfo[][] = []
    for (const message of studio.messages) {
      const previous = result[result.length - 1]
      if (message.type === "assistant" && previous?.[0]?.type === "assistant") previous.push(message)
      else result.push([message])
    }
    return result
  }, [studio.messages])
  const shownGroups = groups.length > visibleGroups ? groups.slice(-visibleGroups) : groups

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
    if (studio.status === "busy" || studio.status === "retry") busyTurn.current = true
  }, [studio.status])

  useEffect(() => {
    if (!voiceAuto || !busyTurn.current || studio.status !== "idle" || studio.live) return
    const message = [...studio.messages].reverse().find((entry) => entry.type === "assistant")
    if (!message || spokenTurn.current === message.id) return
    const text = (message.content ?? [])
      .map((part) => part as AssistantPart)
      .filter((part) => part.type === "text" && part.text)
      .map((part) => part.text ?? "")
      .join("\n\n")
    if (!text) return
    busyTurn.current = false
    spokenTurn.current = message.id
    void voiceSpeak(text)
  }, [voiceAuto, voiceSpeak, studio.status, studio.messages, studio.live])

  const planText = lastAnswer()
  const planReady =
    !planDismissed &&
    studio.status !== "busy" &&
    studio.status !== "retry" &&
    !studio.live &&
    (studio.activeSession?.agent === "plan" || studio.activeSession?.agent === "planner") &&
    planText.trim().length > 20
  const model: ModelRef | null =
    studio.activeSession?.model ??
    (studio.defaultModel ? { id: studio.defaultModel.id, providerID: studio.defaultModel.providerID } : null)
  const busy = studio.status === "busy" || studio.status === "retry"
  const offline = studio.connection === "offline"
  const permissions = useMemo(
    () => [...studio.activePermissions].sort((a, b) => (a.askAt ?? 0) - (b.askAt ?? 0)),
    [studio.activePermissions],
  )

  // A question is urgent wherever it came from: show every pending form, not
  // only the one that belongs to the open session.
  const activeForms = studio.forms
  const now = useTicker(permissions.length > 0, 1000)
  const activeActivity = studio.activeID ? studio.activity[studio.activeID] : undefined

  // A short spoken status at the start of a turn: what the agent is working on.
  useEffect(() => {
    if (!voiceAuto || !studio.activeID) return
    if (studio.status !== "busy" && studio.status !== "retry") return
    const what = activeActivity?.tool || activeActivity?.summary || ""
    // One status line per turn, not one per tool call.
    const key = `${studio.activeID}:${activeActivity?.started ?? ""}`
    if (announced.current === key) return
    announced.current = key
    voice.announce(
      what
        ? t("Приступаю к работе. Сейчас займусь: {what}.", { what })
        : t("Приступаю к работе, сейчас разберусь с задачей."),
    )
  }, [voiceAuto, studio.activeID, studio.status, activeActivity, voice])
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

  // The browser pane and the second session want the same room; a page the
  // person asked for wins, so the split steps aside instead of hiding the page.
  useEffect(() => {
    if (browser.open && splitID) setSplit(null)
  }, [browser.open, splitID])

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

  // The overflow menu closes on a click outside or Escape, like any native menu.
  useEffect(() => {
    if (!moreOpen) return
    const onDown = (event: MouseEvent) => {
      if (!moreRef.current?.contains(event.target as Node)) setMoreOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMoreOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [moreOpen])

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
        {openTabs.length > 0 && (
          <div role="group" aria-label={t("Открытые чаты")} className="flex items-center gap-1 overflow-x-auto border-b border-line px-2 py-1.5">
            {openTabs.map((id) => {
              const session = studio.sessions.find((item) => item.id === id)
              const active = id === studio.activeID
              return (
                <div
                  key={id}
                  className={`group flex h-7 max-w-[200px] shrink-0 items-center gap-1 rounded-lg border pl-2 pr-1 text-[11px] ${
                    active
                      ? "border-accent/35 bg-accent/10 text-text"
                      : "border-transparent text-muted hover:border-line hover:bg-white/[0.03] hover:text-text"
                  }`}
                >
                  <button
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => studio.selectSession(id)}
                    title={session?.title?.trim() || id}
                    className="min-w-0 flex-1 truncate text-left"
                  >
                    {session?.title?.trim() || t("Без названия")}
                  </button>
                  <button
                    type="button"
                    onClick={() => closeTab(id)}
                    aria-label={t("Закрыть вкладку")}
                    title={t("Закрыть вкладку")}
                    className="grid size-5 shrink-0 place-items-center rounded text-faint hover:bg-white/10 hover:text-text"
                  >
                    ×
                  </button>
                </div>
              )
            })}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 gap-y-2 border-b border-line px-4 py-2.5">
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
              {(busy || activeForms.length > 0) && (
                <span
                  className={`flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] ${
                    activeForms.length > 0
                      ? "border-warn/35 bg-warn/10 text-warn"
                      : "border-accent/30 bg-accent/10 text-accent"
                  }`}
                >
                  <span className={`pulse-dot size-1 rounded-full ${activeForms.length > 0 ? "bg-warn" : "bg-accent"}`} />
                  <span className="truncate max-w-[160px]">
                    {activeForms.length > 0
                      ? t("ждёт ответа")
                      : `${t(" работает")}${activeActivity?.tool ? ` · ${activeActivity.tool}` : ""}`}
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
            onClick={() => setBrowserOpen(!browser.open)}
            title={browser.open ? t("Скрыть браузер") : t("Встроенный браузер")}
            aria-label={browser.open ? t("Скрыть браузер") : t("Встроенный браузер")}
            aria-pressed={browser.open}
            className={`flex h-8 items-center gap-1.5 rounded-lg border px-2 text-[11px] transition-colors ${
              browser.open
                ? "border-accent/35 bg-accent/10 text-accent hover:bg-accent/15"
                : "border-line bg-white/[0.03] text-muted hover:border-white/25 hover:text-text"
            }`}
          >
            <Globe size={13} />
            <span className="hidden sm:inline">{t("браузер")}</span>
          </button>

          <div className="relative" ref={moreRef}>
            <button
              type="button"
              onClick={() => setMoreOpen((value) => !value)}
              title={t("Ещё")}
              aria-label={t("Ещё")}
              aria-haspopup="menu"
              aria-expanded={moreOpen}
              className={`flex h-8 items-center gap-1.5 rounded-lg border px-2 text-[11px] transition-colors ${
                moreOpen
                  ? "border-accent/35 bg-accent/10 text-accent hover:bg-accent/15"
                  : "border-line bg-white/[0.03] text-muted hover:border-white/25 hover:text-text"
              }`}
            >
              <MoreHorizontal size={13} />
              <span className="hidden sm:inline">{t("ещё")}</span>
            </button>
            {moreOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full z-50 mt-1.5 w-44 overflow-hidden rounded-xl border border-line bg-[#12101a]/95 p-1 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setConsoleOpen((value) => !value)
                    setMoreOpen(false)
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-muted transition-colors hover:bg-white/[0.06] hover:text-text"
                >
                  <Terminal size={13} className={consoleOpen ? "text-accent" : ""} />
                  <span className="flex-1">{t("консоль")}</span>
                  <span className="font-mono text-[10.5px] text-faint">Ctrl+`</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setRunOpen(true)
                    setMoreOpen(false)
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-muted transition-colors hover:bg-white/[0.06] hover:text-text"
                >
                  <Columns3 size={13} />
                  <span className="flex-1">{t("Мультизапуск")}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    void studio.startCopySession(studio.activeID)
                    setMoreOpen(false)
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-muted transition-colors hover:bg-white/[0.06] hover:text-text"
                >
                  <Copy size={13} />
                  <span className="flex-1">{t("Новый чат в копии")}</span>
                </button>
                {studio.activeID && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      void studio.continueInCopy(studio.activeID!)
                      setMoreOpen(false)
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-muted transition-colors hover:bg-white/[0.06] hover:text-text"
                  >
                    <GitBranch size={13} />
                    <span className="flex-1">{t("Продолжить в копии")}</span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOrchestratorOpen(true)
                    setMoreOpen(false)
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-muted transition-colors hover:bg-white/[0.06] hover:text-text"
                >
                  <Workflow size={13} />
                  <span className="flex-1">{t("Дирижёр")}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="menu-rules"
                  onClick={async () => {
                    setMoreOpen(false)
                    setDialogError(null)
                    setRulesOpen(true)
                    try {
                      const answer = await api.instructions(studio.activeID!)
                      const list = (answer.data ?? []).map((entry) => ({
                        key: String(entry.key ?? entry.id ?? ""),
                        text:
                          typeof entry.value === "string"
                            ? entry.value
                            : typeof entry.text === "string"
                              ? entry.text
                              : JSON.stringify(entry.value ?? entry),
                      }))
                      setRules(list.filter((item) => item.key))
                    } catch (cause) {
                      setDialogError(cause instanceof Error ? cause.message : String(cause))
                    }
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-muted transition-colors hover:bg-white/[0.06] hover:text-text"
                >
                  <ShieldQuestion size={13} />
                  <span className="flex-1">{t("Правила чата")}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="menu-revert"
                  onClick={() => {
                    setMoreOpen(false)
                    setDialogError(null)
                    setRevertOpen(true)
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-muted transition-colors hover:bg-white/[0.06] hover:text-text"
                >
                  <ListChecks size={13} />
                  <span className="flex-1">{t("Отмотать ход")}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="menu-move"
                  onClick={() => {
                    setMoreOpen(false)
                    setMoveDir(studio.directory || "")
                    setDialogError(null)
                    setMoveOpen(true)
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-muted transition-colors hover:bg-white/[0.06] hover:text-text"
                >
                  <GitBranch size={13} />
                  <span className="flex-1">{t("Перенести чат в проект")}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="menu-second"
                  onClick={async () => {
                    setMoreOpen(false)
                    setAssist("second")
                    setAssistAnswer("")
                    setDialogError(null)
                    const last = [...studio.messages].reverse().find((item) => item.type === "assistant")
                    const text = last
                      ? (last.content ?? [])
                          .filter((part) => part.type === "text" && part.text)
                          .map((part) => part.text)
                          .join("\n")
                      : ""
                    try {
                      const answer = await api.generateText(
                        `Проверь ответ ассистента вторым взглядом: найди ошибки, риски и что упущено. Коротко и по делу.\n\n${text.slice(-4000)}`,
                      )
                      setAssistAnswer(answer.data?.text || "")
                    } catch (cause) {
                      setDialogError(cause instanceof Error ? cause.message : String(cause))
                    }
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-muted transition-colors hover:bg-white/[0.06] hover:text-text"
                >
                  <Sparkles size={13} />
                  <span className="flex-1">{t("Второе мнение")}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="menu-side"
                  onClick={() => {
                    setMoreOpen(false)
                    setAssist("side")
                    setAssistPrompt("")
                    setAssistAnswer("")
                    setDialogError(null)
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-muted transition-colors hover:bg-white/[0.06] hover:text-text"
                >
                  <Sparkles size={13} />
                  <span className="flex-1">{t("Спросить сбоку")}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setPlanOpen(true)
                    setMoreOpen(false)
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-muted transition-colors hover:bg-white/[0.06] hover:text-text"
                >
                  <ListChecks size={13} />
                  <span className="flex-1">{t("План задачи")}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setGoalOpen(true)
                    setMoreOpen(false)
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-muted transition-colors hover:bg-white/[0.06] hover:text-text"
                >
                  <Target size={13} className={goal ? "text-accent" : ""} />
                  <span className="flex-1">{t("Цель сессии")}</span>
                </button>
              </div>
            )}
          </div>

          {studio.activeID && contextLimit > 0 && contextUsed / contextLimit >= 0.8 && (
            <button
              type="button"
              onClick={() => setConfirmCompact(true)}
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
            onCompact={() => setConfirmCompact(true)}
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
          onMouseUp={() => {
            const selected = window.getSelection()?.toString().trim() ?? ""
            if (selected.length >= 3 && selected.length <= 4000) setSelectionQuote(selected)
            else setSelectionQuote(null)
          }}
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
                  ? t("Studio поднимает сервис OpenCode сама. Если он не отвечает, проверь, что OpenCode установлен.")
                  : t("Сообщение уходит в сессию OpenCode и возвращается сюда же: текст, инструменты, токены.")}
              </p>
              {!offline && (
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => queueCompose(suggestion)}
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

          <div ref={content} className="w-full space-y-6 pb-24">
            {groups.length > shownGroups.length && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => setVisibleGroups((value) => value + 120)}
                  className="rounded-lg border border-line bg-white/[0.03] px-3 py-1.5 text-[11.5px] text-muted transition-colors hover:border-white/25 hover:text-text"
                >
                  {t("Показать предыдущие ({n})", { n: groups.length - shownGroups.length })}
                </button>
              </div>
            )}
            {shownGroups.map((group, index) =>
              group[0].type === "assistant" ? (
                <div key={group[0].id} style={offscreen(index)}>
                  <MessageGroup
                    messages={group}
                    onFork={studio.activeID ? () => void studio.forkSession(studio.activeID!, group[group.length - 1].id) : undefined}
                  />
                </div>
              ) : (
                <div key={group[0].id} style={offscreen(index)}>
                  <MessageItem message={group[0]} models={studio.models} />
                </div>
              ),
            )}
            {studio.live && <LiveMessageView live={studio.live} />}
          </div>
        </div>

        {permissions.length > 0 && (
          <div className="border-t border-line/70 bg-warn/[0.04] px-4 py-3">
            <div className="w-full space-y-2">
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
                  <div className="mt-2 rounded-lg border border-line/60 bg-black/20 px-2.5 py-2">
                    <ul className="space-y-0.5 font-mono text-[11px] leading-relaxed text-text/80">
                      {(expandedResources[request.id] ? request.resources : request.resources.slice(0, 4)).map((resource) => (
                        <li key={resource} className="whitespace-pre-wrap break-all">
                          {resource}
                        </li>
                      ))}
                    </ul>
                    {request.resources.length > 4 && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedResources((current) => ({ ...current, [request.id]: !current[request.id] }))
                        }
                        className="mt-1.5 font-mono text-[10.5px] text-warn/80 transition-colors hover:text-warn"
                      >
                        {expandedResources[request.id]
                          ? t("Свернуть")
                          : t("Показать всё ({n})", { n: request.resources.length })}
                      </button>
                    )}
                  </div>
                )}
                <div
                  className="mt-2.5 flex flex-wrap items-center gap-2"
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      event.preventDefault()
                      void studio.replyPermission(request, "reject")
                    } else if (event.key === "Enter" && event.target === event.currentTarget) {
                      event.preventDefault()
                      void studio.replyPermission(request, "once")
                    }
                  }}
                >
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
                    title={t("Больше не спрашивать про {tool} до конца сессии", { tool: request.action })}
                    className="h-8 rounded-lg border border-warn/40 px-3 text-[11.5px] text-warn transition-colors hover:bg-warn/10"
                  >
                    {t("Всегда для {tool}", { tool: request.action })}</button>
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
                  <span className="ml-auto font-mono text-[10.5px] text-faint">{t("Enter — разрешить · Esc — отклонить")}</span>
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
          </div>
        )}

        {activeForms.length > 0 && (
          <FormPrompt
            forms={activeForms}
            onReply={(form, answer) => void studio.replyForm(form, answer)}
            onCancel={(form) => void studio.cancelForm(form)}
          />
        )}

        {selectionQuote && (
          <div className="mx-4 mb-2 flex items-center gap-2 rounded-xl border border-accent/30 bg-accent/[0.06] px-3 py-2 text-[11.5px] text-muted">
            <span className="min-w-0 flex-1 truncate" title={selectionQuote}>
              {t("Выделено")}: «{selectionQuote.replace(/\s+/g, " ").slice(0, 140)}»
            </span>
            <button
              type="button"
              onClick={() => {
                queueCompose(`> ${selectionQuote.replace(/\n/g, "\n> ")}\n\n`)
                setSelectionQuote(null)
                window.getSelection()?.removeAllRanges()
              }}
              className="h-7 shrink-0 rounded-lg bg-accent px-2.5 text-[11px] font-medium text-on-accent transition-opacity hover:opacity-90"
            >
              {t("Цитировать в чат")}
            </button>
            <button
              type="button"
              onClick={() => setSelectionQuote(null)}
              className="h-7 shrink-0 rounded-lg border border-line px-2 text-[11px] text-muted hover:text-text"
            >
              {t("Отмена")}
            </button>
          </div>
        )}

        {planReady && (
          <div className="mx-4 mb-2 rounded-xl border border-accent/30 bg-accent/[0.06] p-3">
            <div className="flex items-center gap-1.5 text-[12px] font-medium text-accent">
              <ListChecks size={12} />
              {t("Агент составил план — выполнить?")}
            </div>
            <p className="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap text-[11.5px] leading-relaxed text-muted">
              {planText.slice(0, 800)}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setPlanDismissed(true)
                  void studio.executePlan(planText)
                }}
                className="h-7 rounded-lg bg-accent px-3 text-[11px] font-medium text-on-accent transition-opacity hover:opacity-90"
              >
                {t("Выполнить план")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlanDismissed(true)
                  queueCompose(planText)
                }}
                className="h-7 rounded-lg border border-line px-3 text-[11px] text-muted transition-colors hover:text-text"
              >
                {t("Поправить в чате")}
              </button>
              <button
                type="button"
                onClick={() => setPlanDismissed(true)}
                className="h-7 rounded-lg px-2 text-[11px] text-faint transition-colors hover:text-text"
              >
                {t("Скрыть")}
              </button>
            </div>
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
            onSend={(text, attachments) => studio.send(text, attachments)}
            onStop={() => void studio.stop()}
            disabled={offline}
          />
        </div>
      </section>

      <ConfirmDialog
        open={confirmCompact}
        onClose={() => setConfirmCompact(false)}
        onConfirm={() => studio.activeID && void studio.compactSession(studio.activeID)}
        title={t("Сжать контекст?")}
        hint={t(
          "История сожмётся в сводку: ранние сообщения станут короче, детали потеряются. Сессия продолжится с того же места.",
        )}
        confirmLabel={t("Сжать")}
        icon={<Minimize2 size={14} />}
      />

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

      {!splitSession &&
        (browser.open ? (
          <BrowserPane onClose={closeBrowser} />
        ) : (
          <Inspector
            session={studio.activeSession}
            models={studio.models}
            fallbackModel={model}
            contextUsed={contextUsed}
            status={studio.status}
            messages={studio.messages}
            onCompact={() => studio.activeID && void studio.compactSession(studio.activeID)}
            sessions={studio.sessions}
            activity={studio.activity}
            onOpenSession={studio.selectSession}
            onStopSession={(id) => void studio.stopSession(id)}
          />
        ))}

      <OrchestratorDialog
        open={orchestratorOpen}
        onClose={() => setOrchestratorOpen(false)}
        onStart={(text) => void studio.startOrchestrator(text)}
      />

      <PlanDialog
        open={planOpen}
        onClose={() => setPlanOpen(false)}
        onStart={(text) => {
          setPlanDismissed(false)
          void studio.startPlan(text)
        }}
      />

      <GoalDialog
        open={goalOpen}
        onClose={() => setGoalOpen(false)}
        onStart={(input) => void studio.startGoal(input)}
      />

      <MultiRunDialog
        open={runOpen}
        onClose={() => setRunOpen(false)}
        models={studio.models}
        isolation={studio.isolation}
        onIsolation={studio.setIsolation}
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
        cwd={studio.activeSession?.location?.directory || studio.directory}
        diffs={studio.diff}
        loading={studio.diffLoading}
        onClose={() => setDiffOpen(false)}
        onRefresh={() => studio.activeID && void studio.loadDiff(studio.activeID)}
        onComment={(text) => {
          queueCompose(text)
          window.setTimeout(() => document.getElementById("composer-input")?.focus(), 120)
        }}
      />

      {rulesOpen && studio.activeID && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-black/55 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={t("Правила чата")}>
          <div className="glass w-full max-w-[560px] rounded-2xl p-4">
            <div className="eyebrow">{t("Правила чата на лету")}</div>
            <p className="mt-1 text-[11px] text-faint">{t("Правило подхватится агентом со следующего шага — без перезапуска и сжатия контекста.")}</p>
            {dialogError && <p className="mt-2 text-[11.5px] text-bad" data-testid="rules-error">{dialogError}</p>}
            <div className="mt-2 flex gap-2">
              <input
                data-testid="rule-input"
                value={ruleText}
                onChange={(event) => setRuleText(event.target.value)}
                placeholder={t("Например: не трогай папку docs без спроса")}
                className="h-8 min-w-0 flex-1 rounded-lg border border-line-field bg-white/[0.04] px-2.5 text-[12px] text-text outline-none placeholder:text-faint focus:border-accent/50"
              />
              <button
                type="button"
                data-testid="rule-add"
                disabled={dialogBusy || !ruleText.trim()}
                onClick={() => {
                  const text = ruleText.trim()
                  const key = `studio_${Date.now().toString(36)}`
                  setDialogBusy(true)
                  setDialogError(null)
                  void api
                    .setInstruction(studio.activeID!, key, text)
                    .then(() => {
                      setRules((current) => [...current, { key, text }])
                      setRuleText("")
                    })
                    .catch((cause) => setDialogError(cause instanceof Error ? cause.message : String(cause)))
                    .finally(() => setDialogBusy(false))
                }}
                className="h-8 shrink-0 rounded-lg bg-accent px-3 text-[11.5px] font-medium text-on-accent disabled:opacity-40"
              >
                {t("Добавить")}
              </button>
            </div>
            <div className="mt-3 max-h-56 space-y-1.5 overflow-y-auto" data-testid="rules-list">
              {rules.map((rule) => (
                <div key={rule.key} className="flex items-center gap-2 rounded-lg border border-line bg-white/[0.02] px-2.5 py-1.5 text-[11.5px] text-text/85">
                  <span className="min-w-0 flex-1">{rule.text}</span>
                  <button
                    type="button"
                    aria-label={t("Удалить правило")}
                    onClick={() =>
                      void api
                        .removeInstruction(studio.activeID!, rule.key)
                        .then(() => setRules((current) => current.filter((item) => item.key !== rule.key)))
                        .catch((cause) => setDialogError(cause instanceof Error ? cause.message : String(cause)))
                    }
                    className="shrink-0 font-mono text-[10px] text-faint hover:text-bad"
                  >
                    ✕
                  </button>
                </div>
              ))}
              {rules.length === 0 && <p className="text-[11.5px] text-faint">{t("Правил пока нет.")}</p>}
            </div>
            <div className="mt-3 flex justify-end">
              <button type="button" onClick={() => setRulesOpen(false)} className="h-8 rounded-lg border border-line px-3 text-[11.5px] text-muted hover:text-text">
                {t("Закрыть")}
              </button>
            </div>
          </div>
        </div>
      )}

      {revertOpen && studio.activeID && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-black/55 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={t("Отмотать ход")}>
          <div className="glass w-full max-w-[560px] rounded-2xl p-4">
            <div className="eyebrow">{t("Машина времени")}</div>
            <p className="mt-1 text-[11px] text-faint">{t("Файлы вернутся как были до выбранного сообщения, а текст запроса — в поле ввода.")}</p>
            {dialogError && <p className="mt-2 text-[11.5px] text-bad" data-testid="revert-error">{dialogError}</p>}
            <div className="mt-2 max-h-64 space-y-1.5 overflow-y-auto" data-testid="revert-list">
              {studio.messages
                .filter((message) => message.type === "user")
                .map((message) => (
                  <div key={message.id} className="flex items-center gap-2 rounded-lg border border-line bg-white/[0.02] px-2.5 py-1.5 text-[11.5px]">
                    <span className="min-w-0 flex-1 truncate text-text/85" title={message.text}>
                      {message.text || "…"}
                    </span>
                    <button
                      type="button"
                      data-testid="revert-apply"
                      disabled={dialogBusy}
                      onClick={() => {
                        setDialogBusy(true)
                        setDialogError(null)
                        void api
                          .revertStage(studio.activeID!, message.id, true)
                          .then(() => api.revertCommit(studio.activeID!))
                          .then(() => {
                            if (message.text) queueCompose(message.text)
                            setRevertOpen(false)
                            studio.selectSession(studio.activeID!)
                          })
                          .catch((cause) => setDialogError(cause instanceof Error ? cause.message : String(cause)))
                          .finally(() => setDialogBusy(false))
                      }}
                      className="shrink-0 rounded-md border border-accent/40 px-2 py-0.5 text-[10.5px] text-accent hover:bg-accent/10"
                    >
                      {t("Отмотать сюда")}
                    </button>
                  </div>
                ))}
              {studio.messages.filter((message) => message.type === "user").length === 0 && (
                <p className="text-[11.5px] text-faint">{t("В этом чате ещё нет сообщений.")}</p>
              )}
            </div>
            <div className="mt-3 flex justify-end">
              <button type="button" onClick={() => setRevertOpen(false)} className="h-8 rounded-lg border border-line px-3 text-[11.5px] text-muted hover:text-text">
                {t("Закрыть")}
              </button>
            </div>
          </div>
        </div>
      )}

      {moveOpen && studio.activeID && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-black/55 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={t("Перенести чат в проект")}>
          <div className="glass w-full max-w-[560px] rounded-2xl p-4">
            <div className="eyebrow">{t("Перенести чат в проект")}</div>
            <p className="mt-1 text-[11px] text-faint">{t("Сессия и её история переедут в другую рабочую папку.")}</p>
            {dialogError && <p className="mt-2 text-[11.5px] text-bad">{dialogError}</p>}
            <div className="mt-2 flex gap-2">
              <input
                data-testid="move-dir"
                value={moveDir}
                onChange={(event) => setMoveDir(event.target.value)}
                placeholder="C:\\projects\\other"
                className="h-8 min-w-0 flex-1 rounded-lg border border-line-field bg-white/[0.04] px-2.5 font-mono text-[11.5px] text-text outline-none placeholder:text-faint focus:border-accent/50"
              />
              <button
                type="button"
                data-testid="move-apply"
                disabled={dialogBusy || !moveDir.trim()}
                onClick={() => {
                  setDialogBusy(true)
                  setDialogError(null)
                  void api
                    .moveSession(studio.activeID!, moveDir.trim())
                    .then(() => {
                      setMoveOpen(false)
                      void studio.refreshSessions()
                    })
                    .catch((cause) => setDialogError(cause instanceof Error ? cause.message : String(cause)))
                    .finally(() => setDialogBusy(false))
                }}
                className="h-8 shrink-0 rounded-lg bg-accent px-3 text-[11.5px] font-medium text-on-accent disabled:opacity-40"
              >
                {t("Перенести")}
              </button>
            </div>
            <div className="mt-3 flex justify-end">
              <button type="button" onClick={() => setMoveOpen(false)} className="h-8 rounded-lg border border-line px-3 text-[11.5px] text-muted hover:text-text">
                {t("Закрыть")}
              </button>
            </div>
          </div>
        </div>
      )}

      {assist && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-black/55 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={assist === "second" ? t("Второе мнение") : t("Спросить сбоку")}>
          <div className="glass w-full max-w-[620px] rounded-2xl p-4">
            <div className="eyebrow">{assist === "second" ? t("Второе мнение другой модели") : t("Вопрос сбоку — не попадёт в чат")}</div>
            {dialogError && <p className="mt-2 text-[11.5px] text-bad">{dialogError}</p>}
            {assist === "side" && (
              <div className="mt-2 flex gap-2">
                <input
                  data-testid="assist-input"
                  value={assistPrompt}
                  onChange={(event) => setAssistPrompt(event.target.value)}
                  placeholder={t("Короткий вопрос по текущему разговору")}
                  className="h-8 min-w-0 flex-1 rounded-lg border border-line-field bg-white/[0.04] px-2.5 text-[12px] text-text outline-none placeholder:text-faint focus:border-accent/50"
                />
                <button
                  type="button"
                  data-testid="assist-ask"
                  disabled={dialogBusy || !assistPrompt.trim() || !studio.activeID}
                  onClick={() => {
                    const context = studio.messages
                      .slice(-12)
                      .map((message) =>
                        message.type === "user"
                          ? `Вы: ${message.text || ""}`
                          : `Агент: ${(message.content ?? [])
                              .filter((part) => part.type === "text")
                              .map((part) => part.text || "")
                              .join(" ")}`,
                      )
                      .join("\n")
                      .slice(-6000)
                    setDialogBusy(true)
                    setDialogError(null)
                    void api
                      .generateText(`Краткий контекст разговора:\n${context}\n\nВопрос сбоку (ответь коротко, не меняй код): ${assistPrompt}`)
                      .then((answer) => setAssistAnswer(answer.data?.text || ""))
                      .catch((cause) => setDialogError(cause instanceof Error ? cause.message : String(cause)))
                      .finally(() => setDialogBusy(false))
                  }}
                  className="h-8 shrink-0 rounded-lg bg-accent px-3 text-[11.5px] font-medium text-on-accent disabled:opacity-40"
                >
                  {t("Спросить")}
                </button>
              </div>
            )}
            {assistBusy(assist, dialogBusy) && <p className="mt-2 text-[11.5px] text-faint">{t("Думает…")}</p>}
            {assistAnswer && (
              <div className="mt-3 whitespace-pre-wrap rounded-lg border border-line bg-black/30 p-2.5 text-[12px] leading-relaxed text-text/90" data-testid="assist-answer">
                {assistAnswer}
              </div>
            )}
            <div className="mt-3 flex justify-end gap-2">
              {assistAnswer && (
                <button type="button" className="h-8 rounded-lg border border-line px-3 text-[11.5px] text-muted hover:text-text" onClick={() => queueCompose(assistAnswer)}>
                  {t("В поле ввода")}
                </button>
              )}
              <button type="button" onClick={() => setAssist(null)} className="h-8 rounded-lg border border-line px-3 text-[11.5px] text-muted hover:text-text">
                {t("Закрыть")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function assistBusy(assist: "second" | "side", busy: boolean): boolean {
  return assist === "second" && busy
}
