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
  engine: "piper" | null
  cloud: boolean
  tts: boolean
  stt: boolean
  whisper: boolean
}

export interface Transcript {
  text: string
  language?: string
  ms?: number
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

export const local = {
  state: () => call<LocalState>("/local/state"),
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
  voiceStop: () => call<{ ok: boolean }>("/local/voice/stop", { method: "POST" }),
  voiceTranscribe: (audio: Blob) =>
    call<Transcript>("/local/voice/transcribe", {
      method: "POST",
      headers: { "content-type": audio.type || "audio/wav" },
      body: audio,
    }),
}

export function windowStatus(windows: LocalWindow[]): "open" | "minimized" | "hidden" | "absent" {
  if (windows.length === 0) return "absent"
  if (windows.some((window) => window.visible && !window.minimized)) return "open"
  if (windows.some((window) => window.visible && window.minimized)) return "minimized"
  return "hidden"
}
