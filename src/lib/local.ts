export interface LocalWindow {
  pid: number
  handle: number
  title: string
  visible: boolean
  minimized: boolean
}

export interface EnvironmentIssue {
  code: string
  level: "warning" | "error"
  message: string
}

export interface LocalState {
  platform: string
  appVersion?: string
  service: { registered: boolean; healthy: boolean; pid?: number; version?: string; url?: string }
  cli: string | null
  cliVersion?: string | null
  cliSource?: "desktop" | "path" | null
  issues?: EnvironmentIssue[]
  windows: LocalWindow[]
}

export interface UpdateInfo {
  configured: boolean
  current: string
  latest?: string
  available?: boolean
  url?: string | null
  notes?: string | null
  feed?: string
  error?: string
}

export interface VoiceStatus {
  speaking: boolean
  engine: "piper" | "gemini-live" | null
  cloud: boolean
  live?: boolean
  tts: boolean
  stt: boolean
  whisper: boolean
}

export interface Transcript {
  text: string
  language?: string
  ms?: number
}

export interface UsageDay {
  date: string
  cost: number
  input: number
  output: number
  cache: number
  sessions: number
}

export interface MotionSnapshot {
  id: string
  cost?: number
  tokens?: { input?: number; output?: number; cache?: { read?: number; write?: number } }
  updated?: number
}

export interface GpuReading {
  name: string
  used: number
  total: number
  utilization: number
  temperature: number
}

export interface OllamaModel {
  name: string
  size: number
  vram: number
  expiresAt?: string | null
}

export interface MachineReadings {
  gpu: GpuReading[]
  ollama: { online: boolean; models: OllamaModel[] }
}

export interface GithubCheck {
  name?: string
  context?: string
  state?: string
  status?: string
  conclusion?: string
  detailsUrl?: string
  targetUrl?: string
}

export interface GithubPull {
  number: number
  title: string
  state: string
  isDraft?: boolean
  headRefName?: string
  url: string
  updatedAt?: string
  statusCheckRollup?: GithubCheck[]
}

export interface GithubStatus {
  installed: boolean
  authenticated: boolean
  login?: string | null
  error?: string | null
  cwd?: string
  repo?: { nameWithOwner: string; url: string; defaultBranchRef?: { name?: string } } | null
  branch?: string | null
  dirty?: number
}

import { studioHeaders } from "./token"

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      ...studioHeaders(),
      ...init?.headers,
    },
  })
  if (!response.ok) {
    let detail = ""
    try {
      const payload = (await response.json()) as { error?: string }
      detail = payload.error ? `: ${payload.error}` : ""
    } catch {
      /* a plain status is enough */
    }
    throw new Error(`local ${path}: HTTP ${response.status}${detail}`)
  }
  return (await response.json()) as T
}

export interface AdminStatus {
  locked: boolean
  retryAfter: number
  attemptsLeft: number
}

export interface UnlockResult {
  ok: boolean
  token?: string
  locked?: boolean
  retryAfter?: number
  attemptsLeft?: number
}

export interface ConsoleChunk {
  mode: "pty" | "lines"
  lines?: { n: number; text: string }[]
  next?: number
  chunk?: string
  offset?: number
  status: string
  tail: string
  cwd: string
}

export interface SearchHit {
  sessionID: string
  title: string
  messageID: string
  role: "user" | "assistant"
  time: number
  snippet: string
}

const jsonPost = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
})

export const local = {
  state: () => call<LocalState>("/local/state"),
  consoleStart: (cwd: string) =>
    call<{ id: string; shell: string; cwd: string; pty: boolean }>("/local/console/start", jsonPost({ cwd })),
  consoleInput: (id: string, text: string, raw = false) =>
    call<{ ok: boolean }>("/local/console/input", jsonPost({ id, text, raw })),
  consoleOutput: (id: string, since: number, raw = false) =>
    call<ConsoleChunk>(`/local/console/output?id=${encodeURIComponent(id)}&since=${since}${raw ? "&raw=1" : ""}`),
  consoleResize: (id: string, cols: number, rows: number) =>
    call<{ ok: boolean }>("/local/console/resize", jsonPost({ id, cols, rows })),
  consoleStop: (id: string) => call<{ ok: boolean }>("/local/console/stop", jsonPost({ id })),
  search: (query: string, limit = 20) =>
    call<{ data: SearchHit[]; building: boolean; indexed: number }>(
      `/local/search?q=${encodeURIComponent(query)}&limit=${limit}`,
    ),
  action: (action: "minimize" | "hide" | "show") =>
    call<{ action: string; windows: LocalWindow[] }>(`/local/windows/${action}`, { method: "POST" }),
  ensureService: () =>
    call<{ started: boolean; reason: string; pid?: number }>("/local/service/ensure", { method: "POST" }),
  voiceState: () => call<VoiceStatus>("/local/voice/state"),
  update: () => call<UpdateInfo>("/local/update"),
  updateFeed: (url: string, adminToken: string) =>
    call<{ ok: boolean; feed: string }>("/local/update/feed", {
      method: "POST",
      headers: { "content-type": "application/json", "x-studio-admin": adminToken },
      body: JSON.stringify({ url }),
    }),
  adminStatus: () => call<AdminStatus>("/local/admin/status"),
  /** Returns the lock state instead of throwing: a lockout is a normal answer. */
  adminUnlock: async (pin: string): Promise<UnlockResult> => {
    const response = await fetch("/local/admin/unlock", {
      method: "POST",
      headers: { ...studioHeaders(), "content-type": "application/json" },
      body: JSON.stringify({ pin }),
    })
    let payload: Partial<AdminStatus & { token?: string }> = {}
    try {
      payload = (await response.json()) as typeof payload
    } catch {
      payload = {}
    }
    if (response.ok && payload.token) return { ok: true, token: payload.token }
    return {
      ok: false,
      locked: response.status === 429,
      retryAfter: payload.retryAfter ?? 0,
      attemptsLeft: payload.attemptsLeft ?? 0,
    }
  },
  voiceSpeak: (text: string) =>
    call<{ url: string; ms?: number }>("/local/voice/speak", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
    }),
  /** Gemini Live narrator; resolves when the spoken audio has finished. */
  voiceLive: (text: string) =>
    call<{ ok: boolean }>("/local/voice/live", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
    }),
  voiceStop: () => call<{ ok: boolean }>("/local/voice/stop", { method: "POST" }),
  voiceTranscribe: (audio: Blob) =>
    call<Transcript>("/local/voice/transcribe", {
      method: "POST",
      headers: { "content-type": audio.type || "audio/wav" },
      body: audio,
    }),
  usage: () => call<{ days: UsageDay[] }>("/local/usage"),
  recordUsage: (sessions: MotionSnapshot[]) =>
    call<{ ok: boolean; days: UsageDay[] }>("/local/usage", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessions }),
    }),
  machine: () => call<MachineReadings>("/local/machine"),
  unload: (model: string) =>
    call<{ ok: boolean; error?: string }>("/local/machine/unload", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model }),
    }),
  githubStatus: (cwd: string) => call<GithubStatus>(`/local/github/status?cwd=${encodeURIComponent(cwd)}`),
  githubPulls: (cwd: string) =>
    call<{ ok: boolean; pulls: GithubPull[]; error?: string }>(`/local/github/pulls?cwd=${encodeURIComponent(cwd)}`),
  githubCreate: (input: { cwd: string; title: string; body: string; base?: string }) =>
    call<{ ok: boolean; url?: string | null; error?: string; output?: string }>("/local/github/create", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
}

export function windowStatus(windows: LocalWindow[]): "open" | "minimized" | "hidden" | "absent" {
  if (windows.length === 0) return "absent"
  if (windows.some((window) => window.visible && !window.minimized)) return "open"
  if (windows.some((window) => window.visible && window.minimized)) return "minimized"
  return "hidden"
}
