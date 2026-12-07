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
  SessionInfo,
  SessionActivity,
  SessionStatus,
  SkillInfo,
  ToolContent,
  UsageLimits,
} from "../lib/types"
import { t } from "../lib/i18n"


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

  const patch = useCallback((next: Partial<StudioState> | ((current: StudioState) => Partial<StudioState>)) => {
    setState((current) => ({ ...current, ...(typeof next === "function" ? next(current) : next) }))
  }, [])

  // Every session reports what it is doing, so work can continue in the background.
  const trackActivity = useCallback((sessionID: string, entry: Partial<SessionActivity>) => {
    setActivity((current) => {
      const previous = current[sessionID]
      const status = (entry.status ?? previous?.status ?? "unknown") as SessionStatus
      const busy = status === "busy" || status === "retry"
      const next: SessionActivity = {
        status,
        tool: "tool" in entry ? entry.tool : previous?.tool,
        summary: "summary" in entry ? entry.summary : previous?.summary,
        detail: "detail" in entry ? entry.detail : previous?.detail,
        started: entry.started ?? (busy && previous?.status !== "busy" && previous?.status !== "retry" ? Date.now() : previous?.started) ?? Date.now(),
        toolStarted: "toolStarted" in entry ? entry.toolStarted : previous?.toolStarted,
        finished: busy ? undefined : entry.finished ?? previous?.finished,
        updated: Date.now(),
      }
      return { ...current, [sessionID]: next }
    })
  }, [])

  // Tokens arrive dozens of times per second: repaint the live turn once per frame.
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
      const result = await api.messages(sessionID)
      if (activeRef.current !== sessionID) return
      patch({ messages: [...(result.data ?? [])].reverse(), loadingMessages: false })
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
            case "session.idle":
              trackActivity(sessionID, {
                status: "idle",
                tool: undefined,
                toolStarted: undefined,
                summary: undefined,
                detail: undefined,
                finished: Date.now(),
              })
              break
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
            const request = data as unknown as PermissionRequest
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
  }, [flushLive, loadMessages, patch, refreshSessions, trackActivity])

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

  const switchModel = useCallback(
    async (model: { id: string; providerID: string; variant?: string }) => {
      if (!activeRef.current) {
        patch({ models: state.models })
        return
      }
      try {
        await api.setModel(activeRef.current, model)
        setState((current) => ({
          ...current,
          sessions: current.sessions.map((session) =>
            session.id === current.activeID ? { ...session, model } : session,
          ),
        }))
      } catch (error) {
        setActionError(error instanceof ApiError ? error.message : t("Не удалось сменить модель"))
      }
    },
    [patch, state.models],
  )

  const replyPermission = useCallback(
    async (request: PermissionRequest, decision: "once" | "always" | "reject") => {
      try {
        await api.replyPermission(request.sessionID, request.id, decision)
        setState((current) => ({
          ...current,
          permissions: current.permissions.filter((item) => item.id !== request.id),
        }))
      } catch (error) {
        setActionError(error instanceof ApiError ? error.message : t("Ответ не отправлен"))
      }
    },
    [],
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
        void refreshSessions()
      } catch (error) {
        setActionError(error instanceof ApiError ? error.message : t("Не удалось удалить сессию"))
      }
    },
    [loadMessages, refreshSessions, state.sessions],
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
