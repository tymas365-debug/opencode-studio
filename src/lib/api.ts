import type {
  AgentInfo,
  Attachment,
  CommandInfo,
  FileDiff,
  FormAnswer,
  FormInfo,
  ModelInfo,
  ModelRef,
  SessionInfo,
  SkillInfo,
  UsageLimits,
} from "./types"
import { studioHeaders, studioToken } from "./token"

const BASE = "/oc"

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** The last failures, kept so the diagnostics screen can show what the service refused. */
export interface ApiFailure {
  path: string
  status: number
  message: string
  at: number
}

const FAILURE_LIMIT = 20
let failures: ApiFailure[] = []
const failureListeners = new Set<() => void>()

export function apiFailures(): ApiFailure[] {
  return failures
}

export function clearApiFailures(): void {
  failures = []
  for (const listener of failureListeners) listener()
}

export function subscribeApiFailures(listener: () => void): () => void {
  failureListeners.add(listener)
  return () => {
    failureListeners.delete(listener)
  }
}

function recordFailure(path: string, status: number, message: string): void {
  const entry: ApiFailure = { path, status, message: String(message || "").slice(0, 300), at: Date.now() }
  // The same route failing on every poll must not push out everything else.
  const rest = failures.filter((item) => !(item.path === entry.path && item.status === entry.status))
  failures = [entry, ...rest].slice(0, FAILURE_LIMIT)
  for (const listener of failureListeners) listener()
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${BASE}${path}`, {
      ...init,
      headers: {
        ...studioHeaders(),
        ...(init?.body ? { "content-type": "application/json" } : {}),
        ...init?.headers,
      },
    })
  } catch (error) {
    recordFailure(path, 0, error instanceof Error ? error.message : String(error))
    throw error
  }
  const text = await response.text()
  if (!response.ok) {
    let message = text
    try {
      const parsed = JSON.parse(text)
      message = parsed.message || parsed._tag || text
    } catch {
      /* keep raw */
    }
    recordFailure(path, response.status, message || `HTTP ${response.status}`)
    throw new ApiError(response.status, message || `HTTP ${response.status}`)
  }
  if (!text) return undefined as T
  try {
    return JSON.parse(text) as T
  } catch {
    return text as unknown as T
  }
}

export interface ServerInfo {
  version: string
  pid: number
  hostname?: string
  urls?: string[]
}

export interface LocationResponse {
  directory: string
  project?: { id: string; directory: string }
}

export const api = {
  info: () => request<ServerInfo>("/api/info"),
  location: () => request<LocationResponse>("/api/location"),
  sessions: (options?: { limit?: number; order?: "asc" | "desc"; cursor?: string }) => {
    const params = new URLSearchParams()
    if (options?.limit) params.set("limit", String(options.limit))
    if (options?.order) params.set("order", options.order)
    if (options?.cursor) params.set("cursor", options.cursor)
    const query = params.toString()
    return request<{ data: SessionInfo[]; cursor?: { previous?: string | null; next?: string | null } }>(
      `/api/session${query ? `?${query}` : ""}`,
    )
  },
  createSession: (directory?: string) =>
    request<{ data: SessionInfo }>("/api/session", {
      method: "POST",
      body: JSON.stringify(directory ? { location: { directory } } : {}),
    }),
  messages: (
    sessionID: string,
    options?: { limit?: number; order?: "asc" | "desc"; cursor?: string },
  ) => {
    const params = new URLSearchParams()
    if (options?.limit) params.set("limit", String(options.limit))
    // The API rejects an explicit order together with a cursor; the cursor carries it.
    if (options?.order && !options?.cursor) params.set("order", options.order)
    if (options?.cursor) params.set("cursor", options.cursor)
    const query = params.toString()
    return request<{ data: import("./types").MessageInfo[]; cursor?: { previous?: string; next?: string } }>(
      `/api/session/${sessionID}/message${query ? `?${query}` : ""}`,
    )
  },
  prompt: (sessionID: string, text: string, attachments: Attachment[] = []) =>
    request<unknown>(`/api/session/${sessionID}/prompt`, {
      method: "POST",
      body: JSON.stringify({
        text,
        ...(attachments.length
          ? {
              files: attachments
                .filter((item) => item.kind !== "skill")
                .map((item) => ({ uri: item.uri, name: item.name })),
              skills: attachments
                .filter((item) => item.kind === "skill" && item.skill)
                .map((item) => ({ id: item.skill!.id, name: item.skill!.name })),
            }
          : {}),
      }),
    }),
  runCommand: (sessionID: string, name: string, text: string, attachments: Attachment[] = []) =>
    request<unknown>(`/api/session/${sessionID}/command`, {
      method: "POST",
      body: JSON.stringify({
        name,
        text,
        ...(attachments.length
          ? {
              files: attachments
                .filter((item) => item.kind !== "skill")
                .map((item) => ({ uri: item.uri, name: item.name })),
              skills: attachments
                .filter((item) => item.kind === "skill" && item.skill)
                .map((item) => ({ id: item.skill!.id, name: item.skill!.name })),
            }
          : {}),
      }),
    }),
  interrupt: (sessionID: string) =>
    request<unknown>(`/api/session/${sessionID}/interrupt`, { method: "POST" }),
  setModel: (sessionID: string, model: ModelRef) =>
    request<unknown>(`/api/session/${sessionID}/model`, {
      method: "POST",
      body: JSON.stringify({ model }),
    }),
  models: () => request<{ data: ModelInfo[] }>("/api/model"),
  defaultModel: () => request<{ data: ModelInfo }>("/api/model/default"),
  limits: () => request<{ data: UsageLimits | null }>("/api/experimental/usage/limits"),
  agents: () => request<{ data: AgentInfo[] }>("/api/agent"),
  commands: () => request<{ data: CommandInfo[] }>("/api/command"),
  skills: () => request<{ data: SkillInfo[] }>("/api/skill"),
  rename: (sessionID: string, title: string) =>
    request<unknown>(`/api/session/${sessionID}`, { method: "PATCH", body: JSON.stringify({ title }) }),
  archive: (sessionID: string, archived: boolean) =>
    request<unknown>(`/api/session/${sessionID}`, { method: "PATCH", body: JSON.stringify({ archived }) }),
  remove: (sessionID: string) => request<unknown>(`/api/session/${sessionID}`, { method: "DELETE" }),
  fork: (sessionID: string, before?: string) =>
    request<{ data: SessionInfo }>(`/api/session/${sessionID}/fork`, {
      method: "POST",
      body: JSON.stringify(before ? { before } : {}),
    }),
  compact: (sessionID: string) =>
    request<unknown>(`/api/session/${sessionID}/compact`, { method: "POST", body: "{}" }),
  setAgent: (sessionID: string, agent: string) =>
    request<unknown>(`/api/session/${sessionID}/agent`, { method: "POST", body: JSON.stringify({ agent }) }),
  diff: (sessionID: string) => request<{ data: FileDiff[] }>(`/api/session/${sessionID}/diff`),
  exportSession: (sessionID: string) =>
    request<{ data: unknown }>(`/api/experimental/session/${sessionID}/export?sanitize=true`),
  fsList: (path: string) =>
    request<{ data: { path: string; type: string }[] }>(`/api/fs/list?path=${encodeURIComponent(path)}`),
  replyPermission: (sessionID: string, requestID: string, decision: "once" | "always" | "reject", message?: string) =>
    request<unknown>(`/api/session/${sessionID}/permission/${requestID}/reply`, {
      method: "POST",
      body: JSON.stringify(message?.trim() ? { decision, message: message.trim() } : { decision }),
    }),
  pendingPermissions: () => request<PermissionRequestList>("/api/permission/request"),
  forms: () => request<{ data: FormInfo[] }>("/api/form"),  replyForm: (sessionID: string, formID: string, answer: FormAnswer) =>
    request<unknown>(`/api/session/${sessionID}/form/${formID}/reply`, {
      method: "POST",
      body: JSON.stringify({ answer }),
    }),
  cancelForm: (sessionID: string, formID: string) =>
    request<unknown>(`/api/session/${sessionID}/form/${formID}`, { method: "DELETE" }),
  /** MCP servers the agent can call, with the service's own connection status. */
  mcp: () =>
    request<{ data: { name: string; status?: { status?: string }; title?: string }[] }>("/api/mcp"),
  plugins: () => request<{ data: { id: string; source?: { type?: string } }[] }>("/api/plugin"),
  synthetic: (sessionID: string, text: string, metadata?: Record<string, unknown>) =>
    request<unknown>(`/api/session/${sessionID}/synthetic`, {
      method: "POST",
      body: JSON.stringify(metadata ? { text, metadata } : { text }),
    }),
}

export type PermissionRequestList = { data?: unknown[] } | unknown[]

export interface EventHandlers {
  onEvent: (event: { type: string; data: Record<string, unknown>; created?: number }) => void
  onStatus: (status: "open" | "retry" | "closed") => void
}

/** One shared SSE stream with its own reconnection.
 *
 * A browser EventSource gives up for good when the first answer is not 200
 * (for example 503 while Studio has only just started the OpenCode service).
 * The stream would stay dead and the UI would never hear a finished turn, so
 * every error closes the old connection and opens a new one with a short
 * backoff until the service answers.
 */
export function subscribeEvents({ onEvent, onStatus }: EventHandlers) {
  let source: EventSource | null = null
  let retryTimer: ReturnType<typeof setTimeout> | null = null
  let closed = false
  let attempt = 0

  const scheduleRetry = () => {
    if (closed || retryTimer !== null) return
    onStatus("retry")
    attempt += 1
    const delay = Math.min(5000, 400 * 2 ** Math.min(attempt - 1, 4))
    retryTimer = setTimeout(() => {
      retryTimer = null
      connect()
    }, delay)
  }

  const connect = () => {
    if (closed) return
    const token = studioToken()
    const current = new EventSource(`${BASE}/api/event${token ? `?token=${encodeURIComponent(token)}` : ""}`)
    source = current
    current.onopen = () => {
      if (closed || source !== current) return
      attempt = 0
      onStatus("open")
    }
    current.onerror = () => {
      if (closed || source !== current) return
      // Close explicitly: otherwise the browser's own retry and ours race.
      current.close()
      source = null
      scheduleRetry()
    }
    current.onmessage = (message) => {
      if (closed || source !== current || !message.data) return
      try {
        const parsed = JSON.parse(message.data)
        if (parsed?.type) onEvent({ type: parsed.type, data: parsed.data ?? {}, created: parsed.created })
      } catch {
        /* ignore malformed frame */
      }
    }
  }

  connect()

  return () => {
    closed = true
    if (retryTimer !== null) clearTimeout(retryTimer)
    retryTimer = null
    source?.close()
    source = null
  }
}
