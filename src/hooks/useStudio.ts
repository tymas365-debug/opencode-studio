import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { api, ApiError, subscribeEvents, type ServerInfo } from "../lib/api"
import { local } from "../lib/local"
import type {
  AgentInfo,
  Attachment,
  CommandInfo,
  Connection,
  FileDiff,
  LiveMessage,
  MessageInfo,
  ModelInfo,
  PermissionRequest,
  RunGroup,
  RunItem,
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
  loadingMessages: boolean
  synced: boolean
  notice: string | null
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
  loadingMessages: false,
  synced: false,
  notice: null,
}

function sortSessions(sessions: SessionInfo[]) {
  return [...sessions].sort((a, b) => (b.time?.updated ?? 0) - (a.time?.updated ?? 0))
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

export function useStudio() {
  const [state, setState] = useState<StudioState>(emptyState)
  const [actionError, setActionError] = useState<string | null>(null)
  const [activity, setActivity] = useState<Record<string, SessionActivity>>({})
  const [background, setBackground] = useState<string[]>([])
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
      return Array.isArray(parsed) ? parsed.slice(0, 3) : []
    } catch {
      return []
    }
  })
  const stateRef = useRef(state)
  stateRef.current = state
  const goalSending = useRef(new Set<string>())
  const goalCooldown = useRef(new Map<string, number>())
  const rawListeners = useRef(new Set<(event: { type: string; data: Record<string, unknown> }) => void>())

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
      const result = await api.sessions()
      patch({ sessions: sortSessions(result.data ?? []) })
    } catch {
      /* the connection banner already reports outages */
    }
  }, [patch])

  const bootstrap = useCallback(async () => {
    patch({ connection: "connecting", notice: null })

    const load = async () => {
      const [info, location, models, sessions, fallback, limits, agents, commands, skills] = await Promise.all([
        api.info(),
        api.location().catch(() => null),
        api.models().catch(() => ({ data: [] as ModelInfo[] })),
        api.sessions(),
        api.defaultModel().catch(() => null),
        api.limits().catch(() => ({ data: null })),
        api.agents().catch(() => ({ data: [] as AgentInfo[] })),
        api.commands().catch(() => ({ data: [] as CommandInfo[] })),
        api.skills().catch(() => ({ data: [] as SkillInfo[] })),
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
        sessions: sortSessions(sessions.data ?? []),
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

  // ---- live event stream -------------------------------------------------
  useEffect(() => {
    const mergeLive = (assistantID: string, update: (draft: LiveMessage) => void) => {
      if (activeRef.current == null) return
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
        if (status === "open") patch({ connection: "online", notice: null })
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
              const finishedAt = Date.now()
              trackActivity(sessionID, {
                status: "idle",
                tool: undefined,
                toolStarted: undefined,
                summary: undefined,
                detail: undefined,
                finished: finishedAt,
              })
              void continueGoal(sessionID, finishedAt)
              break
            }
          }
        }

        switch (type) {
          case "server.connected":
            patch({ connection: "online", notice: null })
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
          case "session.execution.succeeded":
          case "session.execution.interrupted":
          case "session.idle": {
            const sessionID = data.sessionID as string
            resetLive()
            patch({ status: "idle", live: null })
            window.setTimeout(() => {
              if (activeRef.current === sessionID) void loadMessages(sessionID)
              void refreshSessions()
            }, 150)
            return
          }
        }
      },
    })

    return () => {
      unsubscribe()
      if (refreshTimer.current) window.clearTimeout(refreshTimer.current)
    }
  }, [continueGoal, flushLive, loadMessages, patch, refreshSessions, trackActivity])

  // ---- actions ------------------------------------------------------------
  const selectSession = useCallback(
    (sessionID: string) => {
      activeRef.current = sessionID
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
      const items: RunItem[] = []
      for (const model of input.models.slice(0, 3)) {
        try {
          const created = await api.createSession(state.directory || undefined)
          const session = created.data
          await api.setModel(session.id, { id: model.id, providerID: model.providerID })
          setState((current) => ({ ...current, sessions: sortSessions([session, ...current.sessions]) }))
          items.push({
            sessionID: session.id,
            label: model.label,
            model: { id: model.id, providerID: model.providerID },
          })
        } catch {
          /* a model that failed to open must not block the rest */
        }
      }
      if (items.length < 2) {
        setActionError(t("Не удалось создать сессии для прогона"))
        return
      }
      const group: RunGroup = { id: `run_${Date.now()}`, prompt: text, startedAt: Date.now(), items }
      setRuns((current) => [group, ...current].slice(0, 3))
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
    [state.directory, trackActivity],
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

  useEffect(() => {
    try {
      window.localStorage.setItem("ocstudio.runs", JSON.stringify(runs))
    } catch {
      /* private mode */
    }
  }, [runs])

  const send = useCallback(
    async (rawText: string, attachments: Attachment[] = []) => {
      const trimmed = rawText.trim()
      if (!trimmed && attachments.length === 0) return
      let sessionID = activeRef.current
      if (!sessionID) {
        const session = await createSession()
        if (!session) return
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
      } catch (error) {
        setState((current) => ({
          ...current,
          messages: current.messages.filter((message) => message.id !== optimistic.id),
          status: "idle",
        }))
        setActionError(error instanceof ApiError ? error.message : t("Сообщение не отправилось"))
      }
    },
    [createSession, refreshSessions, resetLive, state.commands, trackActivity],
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
      } catch (error) {
        setActionError(error instanceof ApiError ? error.message : t("Не удалось сменить модель"))
      }
    },
    [],
  )

  const switchModel = useCallback(
    async (model: { id: string; providerID: string; variant?: string }) => {
      if (!activeRef.current) {
        patch({ models: state.models })
        return
      }
      await setSessionModel(activeRef.current, model)
    },
    [patch, setSessionModel, state.models],
  )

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
    async (sessionID: string) => {
      try {
        const result = await api.fork(sessionID)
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
      try {
        await api.archive(sessionID, true)
        setState((current) => ({ ...current, sessions: current.sessions.filter((session) => session.id !== sessionID) }))
        void refreshSessions()
      } catch (error) {
        setActionError(error instanceof ApiError ? error.message : t("Не удалось архивировать"))
      }
    },
    [refreshSessions],
  )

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
    replyPermission,
    refreshSessions,
    renameSession,
    deleteSession,
    forkSession,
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
