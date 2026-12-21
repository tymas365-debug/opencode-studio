import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { api, ApiError, subscribeEvents, type ServerInfo } from "../lib/api"
import { local, type CapsReport, type WorktreeRun } from "../lib/local"
import type {
  AgentInfo,
  AssistantPart,
  Attachment,
  CommandInfo,
  Connection,
  FileDiff,
  FormAnswer,
  FormInfo,
  LiveMessage,
  MessageInfo,
  ModelInfo,
  ModelRef,
  PermissionRequest,
  RunGroup,
  RunItem,
  RunWorktree,
  SessionInfo,
  SessionActivity,
  SessionGoal,
  SessionStatus,
  SkillInfo,
  ToolContent,
  UsageLimits,
} from "../lib/types"
import { t } from "../lib/i18n"
import { notify, playChime } from "../lib/notify"
import { declaredDone, goalPrompt, GOALS_KEY, goalTokens, loadGoals, toolCount } from "../lib/goal"
import { markSessionSeen, revealAfterReply } from "../lib/sessionPrefs"

const AUTO_RESUME_KEY = "ocstudio.autoResume"

export interface AutoResume {
  sessionID: string
  text: string
  attachments: Attachment[]
  at: number
  reason?: string
}

function loadAutoResume(): AutoResume | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(AUTO_RESUME_KEY) || "null")
    if (!parsed || typeof parsed !== "object") return null
    if (typeof parsed.sessionID !== "string" || typeof parsed.text !== "string") return null
    const at = Number(parsed.at)
    if (!Number.isFinite(at)) return null
    return {
      sessionID: parsed.sessionID,
      text: parsed.text,
      attachments: Array.isArray(parsed.attachments) ? (parsed.attachments as Attachment[]) : [],
      at,
      reason: typeof parsed.reason === "string" ? parsed.reason : undefined,
    }
  } catch {
    return null
  }
}

function limitLike(message: string): boolean {
  return /limit|quota|usage|rate|too many|429|resets|лимит/i.test(message || "")
}


interface StudioState {
  connection: Connection
  server: ServerInfo | null
  directory: string
  sessions: SessionInfo[]
  models: ModelInfo[]
  defaultModel: ModelInfo | null
  agents: AgentInfo[]
  commands: CommandInfo[]
  skills: SkillInfo[]
  limits: UsageLimits | null
  activeID: string | null
  messages: MessageInfo[]
  live: LiveMessage | null
  status: SessionStatus
  permissions: PermissionRequest[]
  forms: FormInfo[]
  loadingMessages: boolean
  synced: boolean
  notice: string | null
}

/** The last model change, kept so a misclick in any picker can be taken back. */
interface ModelSwitch {
  sessionID: string
  from: ModelRef | null
  fromName: string
  toName: string
}

/** Archiving is instant and hides the session, so the undo needs its name up front. */
interface ArchiveUndo {
  sessionID: string
  title: string
}

const emptyState: StudioState = {
  connection: "connecting",
  server: null,
  directory: "",
  sessions: [],
  models: [],
  defaultModel: null,
  agents: [],
  commands: [],
  skills: [],
  limits: null,
  activeID: null,
  messages: [],
  live: null,
  status: "unknown",
  permissions: [],
  forms: [],
  loadingMessages: false,
  synced: false,
  notice: null,
}

function sortSessions(sessions: SessionInfo[]) {
  return [...sessions].sort((a, b) => (b.time?.updated ?? 0) - (a.time?.updated ?? 0))
}

/** The service pages sessions 50 at a time; the list should show the whole history. */
async function fetchAllSessions(): Promise<SessionInfo[]> {
  const all: SessionInfo[] = []
  let cursor: string | undefined
  for (let page = 0; page < 10; page += 1) {
    const result = await api.sessions({ limit: 200, order: "desc", cursor })
    all.push(...(result.data ?? []))
    const next = result.cursor?.next ?? null
    if (!next) break
    cursor = next
  }
  return all
}

function toolText(content: ToolContent[] | undefined): string {
  if (!content?.length) return ""
  return content
    .map((part) => (part.type === "text" ? String((part as { text?: string }).text ?? "") : `[${part.type}]`))
    .join("\n")
    .trim()
}

function summarizeInput(input: Record<string, unknown> | undefined): string {
  if (!input) return ""
  for (const key of ["description", "command", "filePath", "path", "url", "query", "pattern", "code", "text"]) {
    const value = input[key]
    if (typeof value === "string" && value.trim()) {
      return value.trim().split("\n")[0].slice(0, 180)
    }
  }
  return ""
}

function progressText(metadata: Record<string, unknown> | undefined): string {
  if (!metadata) return ""
  for (const key of ["title", "message", "status", "progress", "percent", "output"]) {
    const value = metadata[key]
    if (typeof value === "string" && value.trim()) return value.trim().slice(0, 180)
    if (typeof value === "number") return String(value)
  }
  const text = Object.values(metadata).filter((value): value is string => typeof value === "string")
  return text.sort((a, b) => b.length - a.length)[0]?.slice(0, 180) ?? ""
}

/** Turns a live stream into a normal message so a finished step stays visible. */
function liveToMessage(live: LiveMessage): MessageInfo {
  const content: AssistantPart[] = []
  for (const key of live.sequence) {
    if (key.startsWith("t")) {
      const text = live.texts[Number(key.slice(1))]
      if (text) content.push({ type: "text", text })
    } else if (key.startsWith("r")) {
      const text = live.reasoning[Number(key.slice(1))]
      if (text) content.push({ type: "reasoning", text })
    } else if (key.startsWith("x")) {
      const tool = live.tools.find((item) => `x${item.id}` === key)
      if (tool) {
        content.push({
          type: "tool",
          id: tool.id,
          name: tool.name,
          state: {
            status: tool.status,
            input: tool.input,
            content: tool.content,
            error: tool.error,
          },
        })
      }
    }
  }
  return {
    id: live.id,
    type: "assistant",
    agent: live.agent,
    model: live.model,
    time: { created: live.started },
    content,
  }
}

/** Replaces the live draft with the full part list the service just sent. */
function applyContent(draft: LiveMessage, content: AssistantPart[]) {
  const texts: Record<number, string> = {}
  const reasoning: Record<number, string> = {}
  const tools: LiveMessage["tools"] = []
  const sequence: string[] = []
  let textIndex = 0
  let reasoningIndex = 0
  for (const part of content) {
    if (part.type === "text") {
      texts[textIndex] = part.text ?? ""
      sequence.push(`t${textIndex}`)
      textIndex += 1
    } else if (part.type === "reasoning") {
      reasoning[reasoningIndex] = part.text ?? ""
      sequence.push(`r${reasoningIndex}`)
      reasoningIndex += 1
    } else if (part.type === "tool" && part.id) {
      const state = part.state
      tools.push({
        id: part.id,
        name: part.name ?? "tool",
        status: (state?.status ?? "completed") as LiveMessage["tools"][number]["status"],
        input: state?.input,
        content: state?.content,
        error: state?.error ? String((state.error as { message?: string }).message ?? state.error) : undefined,
      })
      sequence.push(`x${part.id}`)
    }
  }
  draft.texts = texts
  draft.reasoning = reasoning
  draft.tools = tools
  draft.sequence = sequence
}

/** A finished question becomes a readable card in the feed, like OpenCode shows it. */
function buildFormNote(form: FormInfo, answer: FormAnswer, source: "studio" | "opencode"): MessageInfo {
  const items: { question: string; answer: string }[] = []
  for (const field of form.fields) {
    const value = answer[field.key]
    if (value === undefined) continue
    let shown: string
    if (Array.isArray(value)) {
      shown = value
        .map((item) =>
          field.type === "multiselect"
            ? field.options.find((option) => option.value === item)?.label ?? item
            : item,
        )
        .join(", ")
    } else if (typeof value === "boolean") {
      shown = value ? t("Да") : t("Нет")
    } else {
      shown = String(value)
    }
    items.push({ question: field.title ?? field.key, answer: shown })
  }
  return {
    id: `form_${form.id}`,
    type: "user",
    time: { created: Date.now() },
    text: [`${t("Ответ на вопрос")}: ${form.title}`, ...items.map((item) => `${item.question}: ${item.answer}`)].join("\n"),
    metadata: { formAnswers: { title: form.title, items, source } },
  }
}

export function useStudio() {
  const [state, setState] = useState<StudioState>(emptyState)
  const [actionError, setActionError] = useState<string | null>(null)
  const [modelSwitch, setModelSwitch] = useState<ModelSwitch | null>(null)
  const [archiveUndo, setArchiveUndo] = useState<ArchiveUndo | null>(null)
  const [activity, setActivity] = useState<Record<string, SessionActivity>>({})
  const [background, setBackground] = useState<string[]>([])
  const [autoResume, setAutoResumeState] = useState<AutoResume | null>(loadAutoResume)
  const autoResumeRef = useRef(autoResume)
  autoResumeRef.current = autoResume
  const resumeBusy = useRef(false)
  const setAutoResume = useCallback((value: AutoResume | null) => {
    autoResumeRef.current = value
    setAutoResumeState(value)
    try {
      if (value) window.localStorage.setItem(AUTO_RESUME_KEY, JSON.stringify(value))
      else window.localStorage.removeItem(AUTO_RESUME_KEY)
    } catch {
      /* private mode */
    }
  }, [])
  const nextLimitResetAt = useCallback((): number | null => {
    const limits = stateRef.current.limits
    const meters = [limits?.go?.rolling, limits?.go?.weekly, limits?.go?.monthly].filter(Boolean) as {
      limited?: boolean
      resetsAt?: number
      percent?: number
    }[]
    const now = Date.now()
    const blocked = meters
      .filter((meter) => (meter.limited || (meter.percent ?? 0) >= 100) && Number(meter.resetsAt) > now)
      .map((meter) => Number(meter.resetsAt))
    if (blocked.length) return Math.min(...blocked)
    const future = meters.map((meter) => Number(meter.resetsAt)).filter((value) => Number.isFinite(value) && value > now)
    return future.length ? Math.min(...future) : null
  }, [])
  const activeRef = useRef<string | null>(null)
  const refreshTimer = useRef<number | null>(null)
  const liveRef = useRef<LiveMessage | null>(null)
  const liveFrame = useRef<number | null>(null)
  const [goals, setGoals] = useState<Record<string, SessionGoal>>(loadGoals)
  const goalsRef = useRef(goals)
  goalsRef.current = goals
  const [runs, setRuns] = useState<RunGroup[]>(() => {
    try {
      const raw = window.localStorage.getItem("ocstudio.runs")
      const parsed = raw ? JSON.parse(raw) : []
      const saved: RunGroup[] = Array.isArray(parsed) ? parsed.slice(0, 3) : []
      // A run interrupted while its copies were being made has no sessions yet.
      return saved
        .map((run) => ({ ...run, items: (run.items ?? []).filter((item) => !String(item.sessionID).startsWith("pending-")) }))
        .filter((run) => run.items.length > 0)
    } catch {
      return []
    }
  })
  const stateRef = useRef(state)
  stateRef.current = state
  const activityRef = useRef(activity)
  activityRef.current = activity
  const goalSending = useRef(new Set<string>())
  const goalCooldown = useRef(new Map<string, number>())
  /** Forms this studio answered itself, so the echo from the service is not repeated. */
  const handledForms = useRef(new Set<string>())
  const rawListeners = useRef(new Set<(event: { type: string; data: Record<string, unknown> }) => void>())
  /** Run isolation is on by default: two agents in one folder overwrite each other. */
  const [isolation, setIsolation] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("ocstudio.runIsolation") !== "0"
    } catch {
      return true
    }
  })
  const [staleCopies, setStaleCopies] = useState<WorktreeRun[]>([])
  const [caps, setCaps] = useState<CapsReport | null>(null)

  useEffect(() => {
    try {
      window.localStorage.setItem("ocstudio.runIsolation", isolation ? "1" : "0")
    } catch {
      /* private mode */
    }
  }, [isolation])

  const patch = useCallback((next: Partial<StudioState> | ((current: StudioState) => Partial<StudioState>)) => {
    setState((current) => ({ ...current, ...(typeof next === "function" ? next(current) : next) }))
  }, [])

  /** A secondary pane listens to the same stream the main chat does. */
  const onStudioEvent = useCallback((listener: (event: { type: string; data: Record<string, unknown> }) => void) => {
    rawListeners.current.add(listener)
    return () => {
      rawListeners.current.delete(listener)
    }
  }, [])

  // Every session reports what it is doing, so work can continue in the background.
  const trackActivity = useCallback((sessionID: string, entry: Partial<SessionActivity>) => {
    setActivity((current) => {
      const previous = current[sessionID]
      const status = (entry.status ?? previous?.status ?? "unknown") as SessionStatus
      const busy = status === "busy" || status === "retry"
      const nextTool = "tool" in entry ? entry.tool : previous?.tool
      const nextSummary = "summary" in entry ? entry.summary : previous?.summary
      const next: SessionActivity = {
        status,
        tool: nextTool,
        summary: nextSummary,
        detail: "detail" in entry ? entry.detail : previous?.detail,
        started: entry.started ?? (busy && previous?.status !== "busy" && previous?.status !== "retry" ? Date.now() : previous?.started) ?? Date.now(),
        toolStarted: "toolStarted" in entry ? entry.toolStarted : previous?.toolStarted,
        finished: busy ? undefined : entry.finished ?? previous?.finished,
        updated: Date.now(),
        lastTool: nextTool ?? previous?.lastTool,
        lastSummary: nextSummary ?? previous?.lastSummary,
      }
      return { ...current, [sessionID]: next }
    })
  }, [])

  // ---- session goal loop -------------------------------------------------
  const updateGoal = useCallback((sessionID: string, updater: (goal: SessionGoal) => SessionGoal) => {
    setGoals((current) => {
      const goal = current[sessionID]
      if (!goal) return current
      const next = { ...current, [sessionID]: updater(goal) }
      goalsRef.current = next
      return next
    })
  }, [])

  const finishGoal = useCallback(
    (
      sessionID: string,
      goal: SessionGoal,
      status: SessionGoal["status"],
      reason: SessionGoal["reason"],
      title: string,
    ) => {
      updateGoal(sessionID, (current) => ({ ...current, status, reason }))
      notify({
        title,
        body: goal.text.slice(0, 140),
        tag: `goal:${sessionID}`,
        sessionID,
        urgency: status === "done" ? "normal" : "critical",
      })
      playChime(status === "done" ? "done" : "ask")
    },
    [updateGoal],
  )

  const continueGoal = useCallback(
    async (sessionID: string, finishedAt: number, force = false) => {
      const goal = goalsRef.current[sessionID]
      if (!goal || goal.status !== "active") return
      if (!force && goal.lastFinished === finishedAt) return
      const now = Date.now()
      if (!force && now - (goalCooldown.current.get(sessionID) ?? 0) < 3000) return
      if (goalSending.current.has(sessionID)) return
      goalCooldown.current.set(sessionID, now)

      const snapshot = stateRef.current
      const session = snapshot.sessions.find((item) => item.id === sessionID)

      if (session?.outcome === "failed") {
        finishGoal(sessionID, goal, "stopped", "failed", t("Цель остановлена: сессия завершилась ошибкой"))
        return
      }
      if (goal.maxTokens > 0 && goalTokens(session) - goal.tokensAtStart >= goal.maxTokens) {
        finishGoal(sessionID, goal, "stopped", "budget", t("Цель остановлена: бюджет токенов израсходован"))
        return
      }
      if (goal.turns >= goal.maxTurns) {
        finishGoal(sessionID, goal, "stopped", "turns", t("Цель остановлена: лимит ходов"))
        return
      }
      if (snapshot.permissions.some((request) => request.sessionID === sessionID)) {
        updateGoal(sessionID, (current) => ({ ...current, status: "paused", reason: "permission", lastFinished: finishedAt }))
        notify({
          title: t("Цель ждёт разрешения"),
          body: goal.text.slice(0, 140),
          tag: `goal:${sessionID}`,
          sessionID,
          urgency: "critical",
        })
        return
      }

      // Book this finished turn before any request, so a second event cannot repeat it.
      updateGoal(sessionID, (current) => ({ ...current, lastFinished: finishedAt }))

      let messages: MessageInfo[] = []
      try {
        const result = await api.messages(sessionID)
        messages = [...(result.data ?? [])].reverse()
      } catch {
        messages = []
      }
      if (!messages.length) {
        finishGoal(sessionID, goal, "stopped", "send-failed", t("Цель остановлена: не удалось прочитать историю"))
        return
      }
      if (declaredDone(messages)) {
        finishGoal(sessionID, goal, "done", undefined, t("Цель достигнута"))
        return
      }

      // Two silent turns in a row mean the agent is stuck or waiting for words.
      const idleTurns = toolCount(messages) === 0 ? (goal.idleTurns ?? 0) + 1 : 0
      if (idleTurns >= 2) {
        finishGoal(sessionID, goal, "stopped", "no-progress", t("Цель остановлена: два хода без действий"))
        return
      }

      goalSending.current.add(sessionID)
      try {
        await api.prompt(sessionID, goalPrompt(goal, false))
        trackActivity(sessionID, { status: "busy", tool: undefined, summary: undefined, detail: undefined })
        updateGoal(sessionID, (current) => ({ ...current, turns: current.turns + 1, idleTurns, lastFinished: finishedAt }))
      } catch {
        finishGoal(sessionID, goal, "stopped", "send-failed", t("Цель остановлена: запрос не отправился"))
      } finally {
        goalSending.current.delete(sessionID)
      }
    },
    [finishGoal, trackActivity, updateGoal],
  )

  useEffect(() => {
    try {
      window.localStorage.setItem(GOALS_KEY, JSON.stringify(goals))
    } catch {
      /* private mode */
    }
  }, [goals])


  const flushLive = useCallback(() => {
    liveFrame.current = null
    if (!liveRef.current) return
    patch({ live: { ...liveRef.current } })
  }, [patch])

  const resetLive = useCallback(() => {
    liveRef.current = null
    if (liveFrame.current != null) {
      cancelAnimationFrame(liveFrame.current)
      liveFrame.current = null
    }
  }, [])

  const loadMessages = useCallback(async (sessionID: string) => {
    patch({ loadingMessages: true })
    try {
      // The service answers 50 messages per page by default. Walk every page so a
      // long session opens as the whole conversation, not just the recent part.
      const all: MessageInfo[] = []
      let cursor: string | undefined
      let order: "asc" | "desc" | undefined = "asc"
      for (let page = 0; page < 40; page += 1) {
        const result = await api.messages(sessionID, { limit: 200, order, cursor })
        all.push(...(result.data ?? []))
        if (activeRef.current !== sessionID) return
        const next = result.cursor?.next
        if (!next) break
        cursor = next
        order = undefined
      }
      if (activeRef.current !== sessionID) return
      patch({ messages: all, loadingMessages: false })
    } catch (error) {
      if (activeRef.current !== sessionID) return
      patch({ loadingMessages: false })
      setActionError(error instanceof ApiError ? error.message : t("Не удалось загрузить историю"))
    }
  }, [patch])

  const refreshSessions = useCallback(async () => {
    try {
      patch({ sessions: sortSessions(await fetchAllSessions()) })
    } catch {
      /* the connection banner already reports outages */
    }
  }, [patch])

  /** Marks a session idle everywhere at once: activity, goal loop, active chat. */
  const settleIdle = useCallback(
    (sessionID: string, finishedAt = Date.now()) => {
      revealAfterReply(sessionID)
      trackActivity(sessionID, {
        status: "idle",
        tool: undefined,
        toolStarted: undefined,
        summary: undefined,
        detail: undefined,
        finished: finishedAt,
      })
      void continueGoal(sessionID, finishedAt)
      if (activeRef.current === sessionID) {
        resetLive()
        patch({ status: "idle", live: null })
        window.setTimeout(() => {
          if (activeRef.current === sessionID) void loadMessages(sessionID)
          void refreshSessions()
        }, 150)
      }
    },
    [continueGoal, loadMessages, patch, refreshSessions, resetLive, trackActivity],
  )

  /**
   * The service stores when a session was busy and when it went idle. When the
   * event stream missed the end of a turn (a reconnect, a restarted service),
   * this check settles the spinner instead of leaving it busy forever.
   */
  const reconcileBusy = useCallback(async () => {
    const now = Date.now()
    const pending = Object.entries(activityRef.current).filter(
      ([, entry]) =>
        (entry.status === "busy" || entry.status === "retry") && now - entry.started >= 5000,
    )
    if (pending.length === 0) return
    let sessions: SessionInfo[]
    try {
      sessions = await fetchAllSessions()
    } catch {
      return
    }
    const byId = new Map(sessions.map((session) => [session.id, session]))
    for (const [sessionID] of pending) {
      const session = byId.get(sessionID)
      const busyAt = session?.time?.busy ?? 0
      const idleAt = session?.time?.idle ?? 0
      // A busy stamp newer than the idle stamp means the service is still working.
      if (busyAt > 0 && busyAt > idleAt) continue
      settleIdle(sessionID, idleAt || Date.now())
    }
  }, [settleIdle])

  const bootstrap = useCallback(async () => {
    patch({ connection: "connecting", notice: null })

    const load = async () => {
      // What this service can actually do decides which extras are even asked for.
      const caps = await local.caps().catch(() => null)
      setCaps(caps)
      const formsOn = caps?.features?.forms !== false
      const limitsOn = caps?.features?.limits !== false
      const [info, location, models, sessions, fallback, limits, agents, commands, skills, forms] = await Promise.all([
        api.info(),
        api.location().catch(() => null),
        api.models().catch(() => ({ data: [] as ModelInfo[] })),
        fetchAllSessions(),
        api.defaultModel().catch(() => null),
        limitsOn ? api.limits().catch(() => ({ data: null })) : Promise.resolve({ data: null }),
        api.agents().catch(() => ({ data: [] as AgentInfo[] })),
        api.commands().catch(() => ({ data: [] as CommandInfo[] })),
        api.skills().catch(() => ({ data: [] as SkillInfo[] })),
        formsOn ? api.forms().catch(() => ({ data: [] as FormInfo[] })) : Promise.resolve({ data: [] as FormInfo[] }),
      ])
      patch({
        connection: "online",
        synced: true,
        server: info,
        directory: location?.directory || "",
        models: models.data ?? [],
        defaultModel: fallback?.data ?? null,
        limits: limits?.data ?? null,
        agents: (agents.data ?? []).filter((agent) => !agent.hidden),
        commands: commands.data ?? [],
        skills: skills.data ?? [],
        forms: forms.data ?? [],
        sessions: sortSessions(sessions),
      })
    }

    try {
      await load()
      return
    } catch (error) {
      // The desktop app may be closed. Bring the shared service up ourselves,
      // then try once more — the app should not depend on its window running.
      const started = await local.ensureService().catch(() => null)
      if (started?.started) {
        try {
          await load()
          return
        } catch {
          /* fall through to the offline state */
        }
      }
      patch({
        connection: "offline",
        notice: error instanceof ApiError ? error.message : t("Сервис OpenCode недоступен"),
      })
    }
  }, [patch])

  useEffect(() => {
    void bootstrap()
  }, [bootstrap])

  /** The compatibility block asks the service again instead of trusting the minute cache. */
  const refreshCaps = useCallback(async () => {
    const report = await local.caps(true).catch(() => null)
    if (report) setCaps(report)
  }, [])

  // ---- live event stream -------------------------------------------------
  useEffect(() => {
    const mergeLive = (assistantID: string, update: (draft: LiveMessage) => void) => {
      if (activeRef.current == null) return
      // A turn may contain several assistant messages (one per step). Keep the
      // finished one in the feed while the next step starts streaming.
      if (liveRef.current && liveRef.current.id !== assistantID) {
        const finished = liveToMessage(liveRef.current)
        liveRef.current = null
        if (finished.content && finished.content.length > 0) {
          setState((current) =>
            current.messages.some((item) => item.id === finished.id)
              ? current
              : { ...current, messages: [...current.messages, finished] },
          )
        }
      }
      const draft: LiveMessage =
        liveRef.current && liveRef.current.id === assistantID
          ? liveRef.current
          : { id: assistantID, texts: {}, reasoning: {}, tools: [], sequence: [], started: Date.now() }
      update(draft)
      liveRef.current = draft
      if (liveFrame.current == null) liveFrame.current = requestAnimationFrame(flushLive)
    }

    const unsubscribe = subscribeEvents({
      onStatus: (status) => {
        if (status === "open") {
          patch({ connection: "online", notice: null })
          // The stream may have been away for a while: catch up on anything
          // that finished while Studio was offline.
          void refreshSessions()
          const active = activeRef.current
          if (active) void loadMessages(active)
          void reconcileBusy()
        }
        if (status === "retry") patch({ connection: "connecting" })
        if (status === "closed") patch({ connection: "offline" })
      },
      onEvent: ({ type, data }) => {
        for (const listener of rawListeners.current) listener({ type, data })
        const sessionID = data.sessionID as string | undefined
        const isActive = sessionID != null && sessionID === activeRef.current

        // Track every session, not only the open one: background work stays visible.
        if (sessionID) {
          switch (type) {
            case "session.status": {
              const status = (data.status as { type?: string } | undefined)?.type as SessionStatus | undefined
              if (status === "idle") {
                trackActivity(sessionID, { status, tool: undefined, toolStarted: undefined, summary: undefined, detail: undefined, finished: Date.now() })
              } else if (status) {
                trackActivity(sessionID, { status })
              }
              break
            }
            case "session.execution.started":
              trackActivity(sessionID, { status: "busy", tool: undefined, toolStarted: undefined, summary: undefined, detail: undefined })
              break
            case "session.tool.input.started":
              trackActivity(sessionID, { status: "busy", tool: String(data.name ?? "tool"), toolStarted: Date.now() })
              break
            case "session.tool.called": {
              const input = data.input as Record<string, unknown> | undefined
              const calledName =
                (data.native as { name?: string } | undefined)?.name ??
                (typeof data.name === "string" && data.name.trim() ? data.name : undefined)
              trackActivity(sessionID, {
                status: "busy",
                ...(calledName ? { tool: calledName } : {}),
                summary: summarizeInput(input),
                detail: undefined,
              })
              break
            }
            case "session.tool.progress":
              trackActivity(sessionID, { detail: progressText(data.metadata as Record<string, unknown> | undefined) })
              break
            case "session.tool.success":
            case "session.tool.failed":
              trackActivity(sessionID, { detail: undefined })
              break
            case "session.execution.succeeded":
            case "session.execution.interrupted":
            case "session.idle": {
              settleIdle(sessionID, Date.now())
              break
            }
          }
        }

        switch (type) {
          case "server.connected":
            patch({ connection: "online", notice: null })
            void reconcileBusy()
            return
          case "session.status": {
            const status = (data.status as { type?: string } | undefined)?.type
            if (isActive) patch({ status: (status as SessionStatus) || "unknown" })
            return
          }
          case "session.created":
          case "session.deleted":
          case "session.renamed":
          case "session.metadata.updated":
          case "session.usage.updated":
          case "session.archived": {
            if (refreshTimer.current) window.clearTimeout(refreshTimer.current)
            refreshTimer.current = window.setTimeout(() => void refreshSessions(), 250)
            return
          }
          case "permission.asked": {
            const request = { ...(data as unknown as PermissionRequest), askAt: Date.now() }
            setState((current) => ({
              ...current,
              permissions: [...current.permissions.filter((item) => item.id !== request.id), request],
            }))
            return
          }
          case "permission.replied": {
            const requestID = data.requestID as string
            setState((current) => ({
              ...current,
              permissions: current.permissions.filter((item) => item.id !== requestID),
            }))
            return
          }
          case "form.created": {
            const form = data.form as FormInfo
            if (!form?.id) return
            setState((current) => ({
              ...current,
              forms: [...current.forms.filter((item) => item.id !== form.id), form],
            }))
            return
          }
          case "form.replied": {
            const formID = data.id as string
            const answer = data.answer as FormAnswer | undefined
            const sessionID = data.sessionID as string
            const form = stateRef.current.forms.find((item) => item.id === formID)
            const own = handledForms.current.has(formID)
            handledForms.current.delete(formID)
            setState((current) => ({
              ...current,
              forms: current.forms.filter((item) => item.id !== formID),
              messages:
                form && answer && !current.messages.some((item) => item.id === `form_${formID}`)
                  ? [...current.messages, buildFormNote(form, answer, own ? "studio" : "opencode")]
                  : current.messages,
            }))
            // The agent must know which client answered. Our own answer already
            // pushed its note; an answer from the original app is announced here.
            if (!own && form && answer && sessionID) {
              const lines = buildFormNote(form, answer, "opencode").text ?? ""
              void api.synthetic(sessionID, `[OpenCode] ${lines}`, {
                source: "opencode",
                formID,
              }).catch(() => undefined)
            }
            return
          }
          case "form.cancelled": {
            const formID = data.id as string
            setState((current) => ({ ...current, forms: current.forms.filter((item) => item.id !== formID) }))
            return
          }
          case "session.model.selected": {
            const model = data.model as ModelRef | undefined
            const previous = data.previous as ModelRef | undefined
            if (!model) return
            const note: MessageInfo | null = isActive
              ? { id: `evt_model_${Date.now()}`, type: "model-switched", time: { created: Date.now() }, model, previous }
              : null
            setState((current) => ({
              ...current,
              sessions: current.sessions.map((session) =>
                session.id === sessionID ? { ...session, model } : session,
              ),
              messages: note ? [...current.messages, note] : current.messages,
            }))
            return
          }
          case "session.agent.selected": {
            const agent = data.agent as string | undefined
            if (!agent) return
            const note: MessageInfo | null = isActive
              ? {
                  id: `evt_agent_${Date.now()}`,
                  type: "agent-switched",
                  time: { created: Date.now() },
                  agent,
                  previous: data.previous as string | undefined,
                }
              : null
            setState((current) => ({
              ...current,
              sessions: current.sessions.map((session) =>
                session.id === sessionID ? { ...session, agent } : session,
              ),
              messages: note ? [...current.messages, note] : current.messages,
            }))
            return
          }
          case "session.execution.failed": {
            if (!isActive) return
            const error = data.error as { message?: string } | undefined
            setActionError(error?.message || t("Выполнение завершилось ошибкой"))
            return
          }
        }

        if (!isActive) return

        switch (type) {
          case "session.step.started": {
            const assistantID = data.assistantMessageID as string
            mergeLive(assistantID, (draft) => {
              draft.agent = data.agent as string | undefined
              draft.model = data.model as LiveMessage["model"]
            })
            return
          }
          case "session.text.started": {
            const assistantID = data.assistantMessageID as string
            const ordinal = Number(data.ordinal ?? 0)
            mergeLive(assistantID, (draft) => {
              const key = `t${ordinal}`
              if (!draft.sequence.includes(key)) draft.sequence.push(key)
              if (draft.texts[ordinal] === undefined) draft.texts[ordinal] = ""
            })
            return
          }
          case "session.text.ended": {
            const assistantID = data.assistantMessageID as string
            const ordinal = Number(data.ordinal ?? 0)
            mergeLive(assistantID, (draft) => {
              const key = `t${ordinal}`
              if (!draft.sequence.includes(key)) draft.sequence.push(key)
              draft.texts[ordinal] = String(data.text ?? "")
            })
            return
          }
          case "session.reasoning.ended": {
            const assistantID = data.assistantMessageID as string
            const ordinal = Number(data.ordinal ?? 0)
            mergeLive(assistantID, (draft) => {
              const key = `r${ordinal}`
              if (!draft.sequence.includes(key)) draft.sequence.push(key)
              draft.reasoning[ordinal] = String(data.text ?? "")
            })
            return
          }
          case "session.message.content.updated": {
            const assistantID = data.messageID as string
            const content = data.content as AssistantPart[] | undefined
            if (!assistantID || !Array.isArray(content)) return
            mergeLive(assistantID, (draft) => applyContent(draft, content))
            return
          }
          case "session.text.delta": {
            const assistantID = data.assistantMessageID as string
            const ordinal = Number(data.ordinal ?? 0)
            mergeLive(assistantID, (draft) => {
              const key = `t${ordinal}`
              if (!draft.sequence.includes(key)) draft.sequence.push(key)
              draft.texts[ordinal] = (draft.texts[ordinal] ?? "") + String(data.delta ?? "")
            })
            return
          }
          case "session.reasoning.delta": {
            const assistantID = data.assistantMessageID as string
            const ordinal = Number(data.ordinal ?? 0)
            mergeLive(assistantID, (draft) => {
              const key = `r${ordinal}`
              if (!draft.sequence.includes(key)) draft.sequence.push(key)
              draft.reasoning[ordinal] = (draft.reasoning[ordinal] ?? "") + String(data.delta ?? "")
            })
            return
          }
          case "session.tool.input.started": {
            const assistantID = data.assistantMessageID as string
            const id = data.id as string
            mergeLive(assistantID, (draft) => {
              const key = `x${id}`
              if (!draft.sequence.includes(key)) draft.sequence.push(key)
              if (!draft.tools.some((tool) => tool.id === id)) {
                draft.tools.push({ id, name: String(data.name ?? "tool"), status: "streaming" })
              }
            })
            return
          }
          case "session.tool.called": {
            const assistantID = data.assistantMessageID as string
            const id = data.id as string
            mergeLive(assistantID, (draft) => {
              const tool = draft.tools.find((item) => item.id === id)
              if (tool) {
                tool.status = "running"
                tool.input = data.input as Record<string, unknown>
              } else {
                draft.tools.push({
                  id,
                  name: String((data.native as { name?: string } | undefined)?.name ?? "tool"),
                  status: "running",
                  input: data.input as Record<string, unknown>,
                })
              }
            })
            return
          }
          case "session.tool.progress": {
            const assistantID = data.assistantMessageID as string
            const id = data.id as string
            const detail = progressText(data.metadata as Record<string, unknown> | undefined)
            if (!detail) return
            mergeLive(assistantID, (draft) => {
              const tool = draft.tools.find((item) => item.id === id)
              if (tool) tool.detail = detail
            })
            return
          }
          case "session.tool.success": {
            const assistantID = data.assistantMessageID as string
            const id = data.id as string
            mergeLive(assistantID, (draft) => {
              const tool = draft.tools.find((item) => item.id === id)
              if (tool) {
                tool.status = "completed"
                tool.content = data.content as ToolContent[]
              }
            })
            return
          }
          case "session.tool.failed": {
            const assistantID = data.assistantMessageID as string
            const id = data.id as string
            mergeLive(assistantID, (draft) => {
              const tool = draft.tools.find((item) => item.id === id)
              if (tool) {
                tool.status = "error"
                tool.error = toolText(data.content as ToolContent[]) || t("Инструмент вернул ошибку")
              }
            })
            return
          }
          case "session.execution.started": {
            patch({ status: "busy" })
            return
          }
        }
      },
    })

    return () => {
      unsubscribe()
      if (refreshTimer.current) window.clearTimeout(refreshTimer.current)
    }
  }, [flushLive, loadMessages, patch, reconcileBusy, refreshSessions, settleIdle, trackActivity])

  const anyBusy = useMemo(
    () => Object.values(activity).some((entry) => entry.status === "busy" || entry.status === "retry"),
    [activity],
  )

  // While a turn is marked busy, ask the service's own timestamps now and then.
  // A missed event must never leave the spinner turning forever.
  useEffect(() => {
    if (!anyBusy) return
    const timer = window.setInterval(() => void reconcileBusy(), 3000)
    return () => window.clearInterval(timer)
  }, [anyBusy, reconcileBusy])

  // A prompt stopped by a usage limit is retried automatically when the limit resets.
  useEffect(() => {
    const pending = autoResume
    if (!pending) return
    const delay = Math.max(250, pending.at - Date.now())
    const timer = window.setTimeout(async () => {
      const current = autoResumeRef.current
      if (!current || resumeBusy.current) return
      resumeBusy.current = true
      try {
        // Smart fallback: when the allowance is gone, switch the session to the
        // model the person picked in Usage before sending the queued prompt.
        try {
          const saved = window.localStorage.getItem("ocstudio.fallbackModel") || ""
          const slash = saved.indexOf("/")
          if (slash > 0) {
            const providerID = saved.slice(0, slash)
            const id = saved.slice(slash + 1)
            if (providerID && id) await api.setModel(current.sessionID, { providerID, id }).catch(() => undefined)
          }
        } catch {
          /* private mode */
        }
        await api.prompt(current.sessionID, current.text, current.attachments ?? [])
        setAutoResume(null)
        trackActivity(current.sessionID, { status: "busy", tool: undefined, summary: undefined, detail: undefined })
        void refreshSessions()
        if (activeRef.current === current.sessionID) {
          window.setTimeout(() => void loadMessages(current.sessionID), 250)
        }
      } catch (error) {
        const message = error instanceof ApiError ? error.message : String(error)
        if (limitLike(message)) {
          const nextAt = nextLimitResetAt() ?? Date.now() + 60_000
          setAutoResume({ ...current, at: Math.max(Date.now() + 1000, nextAt), reason: message })
        } else {
          setAutoResume(null)
          setActionError(t("Автопродолжение не удалось: {error}", { error: message }))
        }
      } finally {
        resumeBusy.current = false
      }
    }, delay)
    return () => window.clearTimeout(timer)
  }, [autoResume, loadMessages, nextLimitResetAt, refreshSessions, setAutoResume, trackActivity])

  // ---- actions ------------------------------------------------------------
  const selectSession = useCallback(
    (sessionID: string) => {
      activeRef.current = sessionID
      markSessionSeen(sessionID)
      resetLive()
      setBackground((current) => current.filter((item) => item !== sessionID))
      patch({ activeID: sessionID, messages: [], live: null, status: "unknown", loadingMessages: true })
      void loadMessages(sessionID)
    },
    [loadMessages, patch, resetLive],
  )

  const createSession = useCallback(
    async (directory?: string) => {
      try {
        const created = await api.createSession(directory || state.directory || undefined)
        const session = created.data
        setState((current) => ({ ...current, sessions: sortSessions([session, ...current.sessions]) }))
        activeRef.current = session.id
        resetLive()
        patch({ activeID: session.id, messages: [], live: null, status: "idle" })
        return session
      } catch (error) {
        setActionError(error instanceof ApiError ? error.message : t("Не удалось создать сессию"))
        return null
      }
    },
    [patch, resetLive, state.directory],
  )

  const startGoal = useCallback(
    async (input: { text: string; maxTurns: number; maxTokens: number }) => {
      const text = input.text.trim()
      if (!text) return
      let id = activeRef.current
      if (!id) {
        const session = await createSession()
        if (!session) return
        id = session.id
      }
      const sessionID = id
      const session = stateRef.current.sessions.find((item) => item.id === sessionID)
      const goal: SessionGoal = {
        text,
        maxTurns: Math.min(20, Math.max(1, Math.round(input.maxTurns))),
        maxTokens: Math.max(0, Math.round(input.maxTokens)),
        turns: 1,
        tokensAtStart: goalTokens(session),
        startedAt: Date.now(),
        status: "active",
        idleTurns: 0,
      }
      const next = { ...goalsRef.current, [sessionID]: goal }
      goalsRef.current = next
      setGoals(next)
      goalSending.current.add(sessionID)
      try {
        await api.prompt(sessionID, goalPrompt(goal, true))
        trackActivity(sessionID, { status: "busy", tool: undefined, summary: undefined, detail: undefined })
      } catch (error) {
        updateGoal(sessionID, (current) => ({ ...current, status: "stopped", reason: "send-failed" }))
        setActionError(error instanceof ApiError ? error.message : t("Цель не запустилась"))
      } finally {
        goalSending.current.delete(sessionID)
      }
    },
    [createSession, trackActivity, updateGoal],
  )

  const stopGoal = useCallback(
    (sessionID: string) => {
      updateGoal(sessionID, (current) => ({ ...current, status: "stopped", reason: "user" }))
    },
    [updateGoal],
  )

  const pauseGoal = useCallback(
    (sessionID: string) => {
      updateGoal(sessionID, (current) => ({ ...current, status: "paused", reason: undefined }))
    },
    [updateGoal],
  )

  const resumeGoal = useCallback(
    (sessionID: string) => {
      const goal = goalsRef.current[sessionID]
      if (!goal) return
      const next = { ...goalsRef.current, [sessionID]: { ...goal, status: "active" as const, reason: undefined } }
      goalsRef.current = next
      setGoals(next)
      void continueGoal(sessionID, Date.now(), true)
    },
    [continueGoal],
  )

  const clearGoal = useCallback((sessionID: string) => {
    setGoals((current) => {
      const next = { ...current }
      delete next[sessionID]
      goalsRef.current = next
      return next
    })
  }, [])

  const startRun = useCallback(
    async (input: { prompt: string; models: { id: string; providerID: string; label: string }[] }) => {
      const text = input.prompt.trim()
      if (!text || input.models.length < 2) return
      const directory = state.directory || undefined
      const isolate = isolation && Boolean(directory)
      const groupID = `run_${Date.now()}`

      // The bar appears before the copies exist: a big folder takes a while and
      // an empty screen for half a minute looks like a broken button.
      setRuns((current) => [
        {
          id: groupID,
          prompt: text,
          startedAt: Date.now(),
          items: input.models.slice(0, 3).map((model, index) => ({
            sessionID: `pending-${index}`,
            label: model.label,
            model: { id: model.id, providerID: model.providerID },
          })),
        },
        ...current,
      ].slice(0, 3))

      // Copies come first: a session has to be born in the folder it will work
      // in, and a copy that cannot be made must not cost the run.
      const prepared = await Promise.all(
        input.models.slice(0, 3).map(async (model) => {
          let target = directory
          let worktree: RunWorktree | undefined
          if (isolate && directory) {
            try {
              const answer = await local.createWorktree(directory)
              if (answer?.run?.path) {
                target = answer.run.path
                worktree = {
                  id: answer.run.id,
                  path: answer.run.path,
                  mode: answer.run.mode,
                  branch: answer.run.branch ?? null,
                }
              }
            } catch {
              /* no copy: the run still works, the models just share the folder */
            }
          }
          return { model, target, worktree }
        }),
      )

      const items: RunItem[] = []
      for (const { model, target, worktree } of prepared) {
        try {
          const created = await api.createSession(target)
          const session = created.data
          await api.setModel(session.id, { id: model.id, providerID: model.providerID })
          setState((current) => ({ ...current, sessions: sortSessions([session, ...current.sessions]) }))
          items.push({
            sessionID: session.id,
            label: model.label,
            model: { id: model.id, providerID: model.providerID },
            worktree,
          })
        } catch {
          /* a model that failed to open must not block the rest */
          if (worktree) void local.removeWorktree(worktree.id).catch(() => undefined)
        }
      }
      if (items.length < 2) {
        setRuns((current) => current.filter((run) => run.id !== groupID))
        setActionError(t("Не удалось создать сессии для прогона"))
        return
      }
      setRuns((current) => current.map((run) => (run.id === groupID ? { ...run, items } : run)))
      await Promise.all(
        items.map(async (item) => {
          trackActivity(item.sessionID, { status: "busy", tool: undefined, summary: undefined, detail: undefined })
          try {
            await api.prompt(item.sessionID, text)
          } catch {
            /* the session list reports the failure on the next refresh */
          }
        }),
      )
    },
    [isolation, state.directory, trackActivity],
  )

  const stopRun = useCallback(
    async (runID: string) => {
      const group = runs.find((run) => run.id === runID)
      if (!group) return
      await Promise.all(group.items.map((item) => api.interrupt(item.sessionID).catch(() => null)))
    },
    [runs],
  )

  const clearRun = useCallback((runID: string) => {
    setRuns((current) => current.filter((run) => run.id !== runID))
  }, [])

  // A run is a comparison: the user keeps one session and the choice survives a reload.
  const keepRun = useCallback((runID: string, sessionID: string) => {
    setRuns((current) =>
      current.map((run) => (run.id === runID ? { ...run, kept: run.kept === sessionID ? undefined : sessionID } : run)),
    )
  }, [])

  // ---- isolated copies ---------------------------------------------------
  // A copy holds the agent's work, so nothing here deletes one on its own: the
  // user removes a copy, or accepts the offer for copies older than a day.
  const refreshCopies = useCallback(async () => {
    try {
      const answer = await local.worktrees()
      setStaleCopies(answer.stale ?? [])
    } catch {
      /* a plain browser build has no local layer */
    }
  }, [])

  useEffect(() => {
    void refreshCopies()
  }, [refreshCopies])

  const revealCopy = useCallback(async (id: string) => {
    try {
      const answer = await local.openWorktree(id)
      if (!answer.ok) setActionError(t("Не удалось открыть папку копии"))
    } catch {
      setActionError(t("Не удалось открыть папку копии"))
    }
  }, [])

  const discardCopy = useCallback(
    async (runID: string, sessionID: string) => {
      const group = runs.find((run) => run.id === runID)
      const item = group?.items.find((entry) => entry.sessionID === sessionID)
      if (!item?.worktree) return
      try {
        await local.removeWorktree(item.worktree.id)
      } catch {
        setActionError(t("Не удалось удалить копию"))
        return
      }
      setRuns((current) =>
        current.map((run) =>
          run.id === runID
            ? {
                ...run,
                items: run.items.map((entry) =>
                  entry.sessionID === sessionID ? { ...entry, worktree: undefined } : entry,
                ),
              }
            : run,
        ),
      )
    },
    [runs],
  )

  const sweepCopies = useCallback(
    async (all = false) => {
      try {
        await local.sweepWorktrees(all)
      } catch {
        setActionError(t("Не удалось убрать копии"))
      }
      await refreshCopies()
    },
    [refreshCopies],
  )

  const dismissCopies = useCallback(() => setStaleCopies([]), [])

  useEffect(() => {
    try {
      window.localStorage.setItem("ocstudio.runs", JSON.stringify(runs))
    } catch {
      /* private mode */
    }
  }, [runs])

  const send = useCallback(
    async (rawText: string, attachments: Attachment[] = []): Promise<boolean> => {
      const trimmed = rawText.trim()
      if (!trimmed && attachments.length === 0) return true
      let sessionID = activeRef.current
      if (!sessionID) {
        const session = await createSession()
        if (!session) return false
        sessionID = session.id
      }
      const optimistic: MessageInfo = {
        id: `local_${Date.now()}`,
        type: "user",
        text: trimmed || attachments.map((item) => item.name).join(", "),
        time: { created: Date.now() },
      }
      setState((current) => ({
        ...current,
        messages: [...current.messages, optimistic],
        status: "busy",
        live: null,
      }))
      resetLive()
      trackActivity(sessionID, { status: "busy", tool: undefined, summary: undefined, detail: undefined })
      try {
        const command = /^\/([a-zA-Z0-9:_-]+)(?:\s+([\s\S]*))?$/.exec(trimmed)
        const known = command && state.commands.some((item) => item.name === command[1])
        if (command && known) {
          await api.runCommand(sessionID, command[1], command[2] ?? "", attachments)
        } else {
          await api.prompt(sessionID, trimmed, attachments)
        }
        void refreshSessions()
        return true
      } catch (error) {
        setState((current) => ({
          ...current,
          messages: current.messages.filter((message) => message.id !== optimistic.id),
          status: "idle",
        }))
        trackActivity(sessionID, { status: "idle", tool: undefined, toolStarted: undefined, summary: undefined, detail: undefined, finished: Date.now() })
        const message = error instanceof ApiError ? error.message : error instanceof Error ? error.message : ""
        if (limitLike(message)) {
          const at = nextLimitResetAt() ?? Date.now() + 30_000
          setAutoResume({ sessionID, text: trimmed, attachments, at, reason: message })
          const time = new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
          setActionError(t("Лимит исчерпан — задача продолжится автоматически в {time}.", { time }))
          return true
        }
        setActionError(
          error instanceof ApiError
            ? t("{error} — текст вернулся в поле ввода", { error: error.message })
            : t("Сообщение не отправилось — текст вернулся в поле ввода"),
        )
        return false
      }
    },
    [createSession, nextLimitResetAt, refreshSessions, resetLive, setAutoResume, state.commands, trackActivity],
  )

  const stop = useCallback(async () => {
    if (!activeRef.current) return
    try {
      await api.interrupt(activeRef.current)
    } catch (error) {
      setActionError(error instanceof ApiError ? error.message : t("Не удалось прервать"))
    }
  }, [])

  // "Send to background": the turn keeps running in the service, the window moves to
  // another chat, and the run stays visible in the background strip.
  const sendToBackground = useCallback(async () => {
    const id = activeRef.current
    if (!id) return
    setBackground((current) => [id, ...current.filter((item) => item !== id)].slice(0, 5))
    const idle = state.sessions.find(
      (session) =>
        session.id !== id &&
        activity[session.id]?.status !== "busy" &&
        activity[session.id]?.status !== "retry",
    )
    if (idle) selectSession(idle.id)
    else await createSession()
  }, [activity, createSession, selectSession, state.sessions])

  const dismissBackground = useCallback((id: string) => {
    setBackground((current) => current.filter((item) => item !== id))
  }, [])

  const setSessionModel = useCallback(
    async (sessionID: string, model: { id: string; providerID: string; variant?: string }) => {
      try {
        await api.setModel(sessionID, model)
        setState((current) => ({
          ...current,
          sessions: current.sessions.map((session) => (session.id === sessionID ? { ...session, model } : session)),
        }))
        return true
      } catch (error) {
        setActionError(error instanceof ApiError ? error.message : t("Не удалось сменить модель"))
        return false
      }
    },
    [],
  )

  const modelName = useCallback((ref: ModelRef | null | undefined) => {
    if (!ref) return t("модель")
    const found = stateRef.current.models.find(
      (model) => model.id === ref.id && model.providerID === ref.providerID,
    )
    return found?.name || found?.modelID || ref.id
  }, [])

  const switchModel = useCallback(
    async (model: { id: string; providerID: string; variant?: string }) => {
      // A pick with no session open used to be dropped silently. Create the session
      // first so the choice always lands somewhere the user can see it.
      let sessionID = activeRef.current
      if (!sessionID) {
        const session = await createSession()
        if (!session) return false
        sessionID = session.id
      }
      const session = stateRef.current.sessions.find((item) => item.id === sessionID)
      const from = session?.model ?? stateRef.current.defaultModel ?? null
      if (from && from.id === model.id && from.providerID === model.providerID) return true
      const ok = await setSessionModel(sessionID, model)
      if (!ok) return false
      setModelSwitch({ sessionID, from, fromName: modelName(from), toName: modelName(model) })
      return true
    },
    [createSession, modelName, setSessionModel],
  )

  const undoModelSwitch = useCallback(async () => {
    const entry = modelSwitch
    if (!entry) return
    setModelSwitch(null)
    if (!entry.from) return
    await setSessionModel(entry.sessionID, entry.from)
  }, [modelSwitch, setSessionModel])

  const dismissModelSwitch = useCallback(() => setModelSwitch(null), [])

  const promptSession = useCallback(
    async (sessionID: string, text: string, attachments: Attachment[] = []) => {
      trackActivity(sessionID, { status: "busy", tool: undefined, summary: undefined, detail: undefined })
      await api.prompt(sessionID, text, attachments)
    },
    [trackActivity],
  )

  const stopSession = useCallback(async (sessionID: string) => {
    await api.interrupt(sessionID)
  }, [])

  const replyPermission = useCallback(
    async (request: PermissionRequest, decision: "once" | "always" | "reject", message?: string) => {
      try {
        await api.replyPermission(request.sessionID, request.id, decision, message)
        setState((current) => ({
          ...current,
          permissions: current.permissions.filter((item) => item.id !== request.id),
        }))
        // A goal that paused for this permission continues on its own; that is what
        // "pause for the operator" means — otherwise it silently stays stopped.
        const paused = goalsRef.current[request.sessionID]
        if (decision !== "reject" && paused?.status === "paused" && paused.reason === "permission") {
          resumeGoal(request.sessionID)
        }
      } catch (error) {
        setActionError(error instanceof ApiError ? error.message : t("Ответ не отправлен"))
      }
    },
    [resumeGoal],
  )

  const dismissError = useCallback(() => setActionError(null), [])

  const replyForm = useCallback(
    async (form: FormInfo, answer: FormAnswer) => {
      handledForms.current.add(form.id)
      try {
        await api.replyForm(form.sessionID, form.id, answer)
        const note = buildFormNote(form, answer, "studio")
        setState((current) => ({
          ...current,
          forms: current.forms.filter((item) => item.id !== form.id),
          messages: current.messages.some((item) => item.id === note.id) ? current.messages : [...current.messages, note],
        }))
        void api
          .synthetic(form.sessionID, `[Studio] ${note.text ?? ""}`, { source: "studio", formID: form.id })
          .catch(() => undefined)
      } catch (error) {
        handledForms.current.delete(form.id)
        setActionError(error instanceof ApiError ? error.message : t("Ответ не отправлен"))
      }
    },
    [],
  )

  const cancelForm = useCallback(
    async (form: FormInfo) => {
      try {
        await api.cancelForm(form.sessionID, form.id)
      } catch {
        /* the form may already be settled; hiding it is enough */
      }
      setState((current) => ({ ...current, forms: current.forms.filter((item) => item.id !== form.id) }))
    },
    [],
  )

  const [diff, setDiff] = useState<FileDiff[]>([])
  const [diffLoading, setDiffLoading] = useState(false)

  const loadDiff = useCallback(async (sessionID: string) => {
    setDiffLoading(true)
    try {
      const result = await api.diff(sessionID)
      setDiff(result.data ?? [])
    } catch (error) {
      setActionError(error instanceof ApiError ? error.message : t("Не удалось получить изменения"))
    } finally {
      setDiffLoading(false)
    }
  }, [])

  const renameSession = useCallback(
    async (sessionID: string, title: string) => {
      const clean = title.trim()
      if (!clean) return
      setState((current) => ({
        ...current,
        sessions: current.sessions.map((session) => (session.id === sessionID ? { ...session, title: clean } : session)),
      }))
      try {
        await api.rename(sessionID, clean)
      } catch (error) {
        setActionError(error instanceof ApiError ? error.message : t("Не удалось переименовать"))
        void refreshSessions()
      }
    },
    [refreshSessions],
  )

  const deleteSession = useCallback(
    async (sessionID: string) => {
      const remaining = state.sessions.filter((session) => session.id !== sessionID)
      try {
        await api.remove(sessionID)
        setState((current) => ({
          ...current,
          sessions: remaining,
          activeID: current.activeID === sessionID ? (remaining[0]?.id ?? null) : current.activeID,
          messages: current.activeID === sessionID ? [] : current.messages,
          live: current.activeID === sessionID ? null : current.live,
        }))
        if (activeRef.current === sessionID) {
          activeRef.current = remaining[0]?.id ?? null
          if (remaining[0]) void loadMessages(remaining[0].id)
        }
        clearGoal(sessionID)
        void refreshSessions()
      } catch (error) {
        setActionError(error instanceof ApiError ? error.message : t("Не удалось удалить сессию"))
      }
    },
    [clearGoal, loadMessages, refreshSessions, state.sessions],
  )

  const forkSession = useCallback(
    async (sessionID: string, before?: string) => {
      try {
        const result = await api.fork(sessionID, before)
        const session = result.data
        setState((current) => ({
          ...current,
          sessions: sortSessions([session, ...current.sessions]),
        }))
        activeRef.current = session.id
        resetLive()
        patch({ activeID: session.id, messages: [], live: null, status: "idle" })
        void loadMessages(session.id)
        return session
      } catch (error) {
        setActionError(error instanceof ApiError ? error.message : t("Форк не получился"))
        return null
      }
    },
    [loadMessages, patch, resetLive],
  )

  /** Creates a new session inside a fresh isolated copy of the project folder. */
  const startCopySession = useCallback(
    async (sourceID?: string | null) => {
      const directory =
        (sourceID && stateRef.current.sessions.find((session) => session.id === sourceID)?.location?.directory) ||
        stateRef.current.directory
      if (!directory) {
        setActionError(t("Сначала выбери рабочую папку проекта"))
        return null
      }
      try {
        const answer = await local.createWorktree(directory)
        const target = answer?.run?.path
        if (!answer?.ok || !target) {
          setActionError(t("Не удалось создать копию проекта"))
          return null
        }
        const created = await api.createSession(target)
        const session = created.data
        setState((current) => ({ ...current, sessions: sortSessions([session, ...current.sessions]) }))
        activeRef.current = session.id
        resetLive()
        patch({ activeID: session.id, messages: [], live: null, status: "idle" })
        void refreshCopies()
        return session
      } catch (error) {
        setActionError(error instanceof ApiError ? error.message : t("Не удалось открыть чат в копии"))
        return null
      }
    },
    [patch, refreshCopies, resetLive],
  )

  /** Handoff: copies the project and carries the current conversation context into a new chat there. */
  const continueInCopy = useCallback(
    async (sessionID: string) => {
      const source = stateRef.current.sessions.find((session) => session.id === sessionID)
      const directory = source?.location?.directory || stateRef.current.directory
      if (!directory) {
        setActionError(t("Сначала выбери рабочую папку проекта"))
        return null
      }
      try {
        const answer = await local.createWorktree(directory)
        const target = answer?.run?.path
        if (!answer?.ok || !target) {
          setActionError(t("Не удалось создать копию проекта"))
          return null
        }
        const created = await api.createSession(target)
        const fresh = created.data
        setState((current) => ({ ...current, sessions: sortSessions([fresh, ...current.sessions]) }))
        activeRef.current = fresh.id
        resetLive()
        patch({ activeID: fresh.id, messages: [], live: null, status: "busy" })
        void refreshCopies()
        let summary = ""
        try {
          const history = await api.messages(sessionID, { limit: 12, order: "desc" })
          summary = [...(history.data ?? [])]
            .reverse()
            .filter((message) => message.type === "user" || message.type === "assistant")
            .map((message) => {
              const text =
                message.type === "user"
                  ? message.text ?? ""
                  : (message.content ?? [])
                      .filter((part) => part.type === "text" && part.text)
                      .map((part) => part.text ?? "")
                      .join("\n")
              const flat = text.replace(/\s+/g, " ").trim().slice(0, 500)
              return flat ? `${message.type === "user" ? t("Пользователь") : t("Агент")}: ${flat}` : ""
            })
            .filter(Boolean)
            .join("\n")
        } catch {
          /* an empty summary still lets the copy start */
        }
        const prompt = [
          t("Продолжаем работу в отдельной копии проекта."),
          summary ? `\n${t("Краткий контекст предыдущей сессии")}:\n${summary}\n` : "",
          t("Продолжи с того места, где остановились."),
        ].join("\n")
        try {
          await api.prompt(fresh.id, prompt)
          trackActivity(fresh.id, { status: "busy", tool: undefined, summary: undefined, detail: undefined })
        } catch {
          patch({ status: "idle" })
        }
        window.setTimeout(() => void loadMessages(fresh.id), 400)
        return fresh
      } catch (error) {
        setActionError(error instanceof ApiError ? error.message : t("Не удалось продолжить в копии"))
        return null
      }
    },
    [loadMessages, patch, refreshCopies, resetLive, trackActivity],
  )

  /** Plan first: asks the plan agent for a step-by-step plan without touching files. */
  const startPlan = useCallback(
    async (input: string) => {
      const text = input.trim()
      if (!text) return
      let id = activeRef.current
      if (!id) {
        const session = await createSession()
        if (!session) return
        id = session.id
      }
      const planAgent = stateRef.current.agents.find((agent) => agent.id === "plan" || agent.id === "planner")?.id
      if (planAgent) {
        try {
          await api.setAgent(id, planAgent)
        } catch {
          /* the prompt still asks for a plan */
        }
      }
      trackActivity(id, { status: "busy", tool: undefined, summary: undefined, detail: undefined })
      try {
        await api.prompt(
          id,
          `Составь пошаговый план для задачи ниже. Пока ничего не меняй и не выполняй — только верни план шагами (список с пунктами [ ]), рисками и способом проверки результата.\n\nЗадача: ${text}`,
        )
        void refreshSessions()
      } catch (error) {
        trackActivity(id, { status: "idle", tool: undefined, toolStarted: undefined, summary: undefined, detail: undefined, finished: Date.now() })
        setActionError(error instanceof ApiError ? error.message : t("Не удалось запросить план"))
      }
    },
    [createSession, refreshSessions, trackActivity],
  )

  /** Confirms the plan: switches back to the build agent and asks it to execute step by step. */
  const executePlan = useCallback(
    async (planText: string) => {
      const id = activeRef.current
      if (!id) return
      try {
        await api.setAgent(id, "build")
      } catch {
        /* keep the current agent */
      }
      trackActivity(id, { status: "busy", tool: undefined, summary: undefined, detail: undefined })
      try {
        await api.prompt(
          id,
          `Выполни этот план по шагам. Отмечай выполненные шаги и в конце проверь результат.\n\n${planText}`,
        )
        void refreshSessions()
      } catch (error) {
        trackActivity(id, { status: "idle", tool: undefined, toolStarted: undefined, summary: undefined, detail: undefined, finished: Date.now() })
        setActionError(error instanceof ApiError ? error.message : t("Не удалось запустить выполнение плана"))
      }
    },
    [refreshSessions, trackActivity],
  )

  /** "Conductor" chat: a session with tools to start and watch other sessions. */
  const startOrchestrator = useCallback(
    async (input: string) => {
      const goal = input.trim()
      if (!goal) return
      try {
        const created = await api.createSession(stateRef.current.directory || undefined)
        const session = created.data
        setState((current) => ({ ...current, sessions: sortSessions([session, ...current.sessions]) }))
        activeRef.current = session.id
        resetLive()
        patch({ activeID: session.id, messages: [], live: null, status: "busy" })
        const prompt = [
          "Ты — Дирижёр (Conductor) в OpenCode Studio. Твоя задача — выполнить цель пользователя, раздавая работу отдельным сессиям через инструменты studio_orchestrator_start_task, studio_orchestrator_list_sessions, studio_orchestrator_wait_sessions, studio_orchestrator_send_message и studio_orchestrator_interrupt_session.",
          "",
          "Правила:",
          "- Раздели цель на 2–4 независимые задачи и запусти их в отдельных сессиях (для правок в одном проекте используй worktree=true, чтобы копии не мешали друг другу).",
          "- Дождись завершения через wait_sessions, проверь результаты, при необходимости отправь уточнения.",
          "- Сам не правь файлы в основной папке; твоя работа — управлять исполнителями и собрать итог.",
          "- Верни короткий отчёт: что сделано, какие сессии созданы, что осталось сделать.",
          "",
          "Цель пользователя:",
          goal,
        ].join("\n")
        await api.prompt(session.id, prompt)
        trackActivity(session.id, { status: "busy", tool: t("Дирижёр"), summary: undefined, detail: undefined })
        window.setTimeout(() => void loadMessages(session.id), 400)
        void refreshSessions()
      } catch (error) {
        setActionError(error instanceof ApiError ? error.message : t("Не удалось запустить дирижёра"))
      }
    },
    [loadMessages, patch, refreshSessions, resetLive, trackActivity],
  )

  const compactSession = useCallback(
    async (sessionID: string) => {
      try {
        await api.compact(sessionID)
        window.setTimeout(() => void loadMessages(sessionID), 800)
      } catch (error) {
        setActionError(error instanceof ApiError ? error.message : t("Сжатие не запустилось"))
      }
    },
    [loadMessages],
  )

  const archiveSession = useCallback(
    async (sessionID: string) => {
      const title = stateRef.current.sessions.find((session) => session.id === sessionID)?.title?.trim() ?? ""
      try {
        await api.archive(sessionID, true)
        setState((current) => ({ ...current, sessions: current.sessions.filter((session) => session.id !== sessionID) }))
        // The session is gone from the list now; keep its name for the undo toast.
        setArchiveUndo({ sessionID, title })
        void refreshSessions()
      } catch (error) {
        setActionError(error instanceof ApiError ? error.message : t("Не удалось архивировать"))
      }
    },
    [refreshSessions],
  )

  const undoArchive = useCallback(async () => {
    const entry = archiveUndo
    if (!entry) return
    setArchiveUndo(null)
    try {
      await api.archive(entry.sessionID, false)
      void refreshSessions()
    } catch (error) {
      setActionError(error instanceof ApiError ? error.message : t("Не удалось вернуть сессию"))
    }
  }, [archiveUndo, refreshSessions])

  const dismissArchive = useCallback(() => setArchiveUndo(null), [])

  const setAgent = useCallback(async (sessionID: string, agent: string) => {
    setState((current) => ({
      ...current,
      sessions: current.sessions.map((session) => (session.id === sessionID ? { ...session, agent } : session)),
    }))
    try {
      await api.setAgent(sessionID, agent)
    } catch (error) {
      setActionError(error instanceof ApiError ? error.message : t("Не удалось сменить агента"))
    }
  }, [])

  const downloadExport = useCallback(async (sessionID: string, title?: string) => {
    try {
      const result = await api.exportSession(sessionID)
      const blob = new Blob([JSON.stringify(result.data, null, 2)], { type: "application/json" })
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = `${(title?.trim() || sessionID).replace(/[\\/:*?"<>|]/g, "-").slice(0, 60)}.json`
      link.click()
      URL.revokeObjectURL(url)
    } catch (error) {
      setActionError(error instanceof ApiError ? error.message : t("Экспорт не удался"))
    }
  }, [])

  const activeSession = useMemo(
    () => state.sessions.find((session) => session.id === state.activeID) ?? null,
    [state.activeID, state.sessions],
  )

  const activePermissions = useMemo(
    () => state.permissions.filter((request) => !state.activeID || request.sessionID === state.activeID),
    [state.activeID, state.permissions],
  )

  const totals = useMemo(() => {
    return state.sessions.reduce(
      (accumulator, session) => {
        accumulator.sessions += 1
        accumulator.input += session.tokens?.input ?? 0
        accumulator.output += session.tokens?.output ?? 0
        accumulator.reasoning += session.tokens?.reasoning ?? 0
        accumulator.cache += session.tokens?.cache?.read ?? 0
        accumulator.cost += session.cost ?? 0
        return accumulator
      },
      { sessions: 0, input: 0, output: 0, reasoning: 0, cache: 0, cost: 0 },
    )
  }, [state.sessions])

  const working = useMemo(
    () => Object.values(activity).filter((entry) => entry.status === "busy" || entry.status === "retry").length,
    [activity],
  )

  return {
    ...state,
    activeSession,
    activePermissions,
    totals,
    activity,
    background,
    working,
    autoResume,
    cancelAutoResume: () => setAutoResume(null),
    goals,
    onStudioEvent,
    setSessionModel,
    promptSession,
    stopSession,
    startGoal,
    stopGoal,
    pauseGoal,
    resumeGoal,
    clearGoal,
    runs,
    startRun,
    stopRun,
    clearRun,
    keepRun,
    isolation,
    setIsolation,
    staleCopies,
    refreshCopies,
    revealCopy,
    discardCopy,
    sweepCopies,
    dismissCopies,
    caps,
    refreshCaps,
    actionError,
    dismissError,
    bootstrap,
    selectSession,
    createSession,
    send,
    stop,
    sendToBackground,
    dismissBackground,
    switchModel,
    modelSwitch,
    undoModelSwitch,
    dismissModelSwitch,
    archiveUndo,
    undoArchive,
    dismissArchive,
    replyPermission,
    replyForm,
    cancelForm,
    refreshSessions,
    renameSession,
    deleteSession,
    forkSession,
    startCopySession,
    continueInCopy,
    startPlan,
    executePlan,
    startOrchestrator,
    compactSession,
    archiveSession,
    setAgent,
    loadDiff,
    downloadExport,
    diff,
    diffLoading,
    clearDiff: () => setDiff([]),
    setDirectory: (directory: string) => patch({ directory }),
  }
}

export type Studio = ReturnType<typeof useStudio>
