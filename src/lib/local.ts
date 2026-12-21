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

export interface UpdateInfo {  configured: boolean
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

/** A model installed on disk, whether or not it is loaded right now. */
export interface OllamaInstalled {
  name: string
  size: number
  family?: string | null
  parameters?: string | null
  quantization?: string | null
}

export interface MachineReadings {
  gpu: GpuReading[]
  ollama: { online: boolean; models: OllamaModel[]; available?: OllamaInstalled[] }
}

/** Measured speed per model, from the timing every assistant message carries. */
export interface SpeedRow {
  providerID: string
  modelID: string
  tokPerSec: number
  ttftMs: number
  tasks: number
  output: number
  lastAt: number
}

export interface SpeedReport {
  online: boolean
  models: SpeedRow[]
  sessions: number
  samples: number
  checkedAt: number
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

export interface FileEntry {
  name: string
  type: "dir" | "file"
  size: number
  mtime: number
  path: string
}

export interface FileContent {
  ok: boolean
  path?: string
  size?: number
  truncated?: boolean
  binary?: boolean
  text?: string
  error?: string
}

export interface FindHit {
  path: string
  kind: "name" | "content"
  line: number
  preview: string
}

export interface ScheduleJob {
  id: string
  title: string
  prompt: string
  everyMinutes: number
  directory?: string | null
  mode?: "same" | "new" | "worktree"
  onceAt?: number | null
  sessionID?: string | null
  enabled: boolean
  lastRunAt?: number
  nextAt?: number | null
  lastResult?: { at: number; ok: boolean; error?: string; sessionID?: string } | null
  runs?: { at: number; ok: boolean; error?: string; sessionID?: string | null }[]
}

export interface CheckScript {  name: string
  script: string
}

export interface CheckResult {
  ok: boolean
  code?: number
  ms?: number
  output?: string
  error?: string
}

export interface GitFile {
  code: string
  path: string
}

export interface GitChanges {
  ok: boolean
  branch?: string
  upstream?: string | null
  ahead?: number
  clean?: boolean
  files?: GitFile[]
  error?: string
}

export interface GitResult {
  ok: boolean
  output?: string
  error?: string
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

export interface GithubReleaseDownload {
  name: string
  count: number
  size?: number
}

export interface GithubOverview {
  ok: boolean
  error?: string
  repo?: {
    nameWithOwner: string
    url: string
    description?: string | null
    stars: number
    forks: number
    watchers: number
    openIssues: number
    pushedAt?: string | null
  }
  release?: {
    tag: string
    name?: string | null
    url?: string | null
    publishedAt?: string | null
    downloads: GithubReleaseDownload[]
  } | null
  traffic?: {
    views?: { count: number; uniques: number } | null
    clones?: { count: number; uniques: number } | null
  } | null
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
  directory?: string
  messageID: string
  role: "user" | "assistant"
  time: number
  snippet: string
}

/** A copy of the project made for one session of a run. */
export interface WorktreeRun {
  id: string
  root: string
  repoRoot?: string | null
  /** Folder the session works in (a sub-folder when the project is a monorepo). */
  path: string
  mode: "worktree" | "worktree+overlay" | "copy"
  branch?: string | null
  source: string
  createdAt: number
  exists?: boolean
  stale?: boolean
}

/** A file the agent touched inside a copy. */
export interface CopyChange {
  path: string
  status: "A" | "M" | "D"
}

export interface CopyChanges {
  ok: boolean
  root?: string
  project?: string
  mode?: string
  files?: CopyChange[]
  error?: string
}

export interface WorktreeList {
  root: string
  runs: WorktreeRun[]
  stale: WorktreeRun[]
}

/** What the running OpenCode service can actually do, checked once a minute. */
export interface CapsReport {
  online: boolean
  version?: string | null
  tested: string
  ahead: boolean
  features: Record<string, boolean | null>
  missing: string[]
  unknown: string[]
  unprobed: string[]
  required: string[]
  requiredMissing: string[]
  checkedAt?: number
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
  search: (query: string, limit = 20, options?: { role?: "user" | "assistant"; project?: string; sinceDays?: number }) => {
    const params = new URLSearchParams({ q: query, limit: String(limit) })
    if (options?.role) params.set("role", options.role)
    if (options?.project) params.set("project", options.project)
    if (options?.sinceDays) params.set("sinceDays", String(options.sinceDays))
    return call<{ data: SearchHit[]; building: boolean; indexed: number }>(`/local/search?${params.toString()}`)
  },
  worktrees: () => call<WorktreeList>("/local/worktree"),
  /** Which optional endpoints this service still answers. */
  caps: (refresh = false) => call<CapsReport>(`/local/caps${refresh ? "?refresh=1" : ""}`),
  /** One copy of the project for one session of a run. Never deleted implicitly. */
  createWorktree: (directory: string) =>
    call<{ ok: boolean; run?: WorktreeRun; error?: string }>("/local/worktree", jsonPost({ directory })),
  removeWorktree: (id: string) =>
    call<{ ok: boolean; id?: string; error?: string }>("/local/worktree/remove", jsonPost({ id })),  openWorktree: (id: string) =>
    call<{ ok: boolean; path?: string; error?: string }>("/local/worktree/open", jsonPost({ id })),
  /** What the agent changed inside the copy, ready to be taken back. */
  worktreeChanges: (id: string) =>
    call<CopyChanges>(`/local/worktree/changes?id=${encodeURIComponent(id)}`),
  applyWorktree: (id: string, paths: string[]) =>
    call<{ ok: boolean; copied?: string[]; skipped?: string[] }>("/local/worktree/apply", jsonPost({ id, paths })),
  sweepWorktrees: (all = false) =>
    call<{ ok: boolean; removed: string[] }>("/local/worktree/sweep", jsonPost({ all })),
  action: (action: "minimize" | "hide" | "show") =>
    call<{ action: string; windows: LocalWindow[] }>(`/local/windows/${action}`, { method: "POST" }),
  ensureService: () =>
    call<{ started: boolean; reason: string; pid?: number }>("/local/service/ensure", { method: "POST" }),
  remoteStatus: () =>
    call<{ enabled: boolean; port?: number | null; token?: string; urls?: string[]; error?: string }>("/local/remote/status"),
  remoteToggle: (enabled: boolean) =>
    call<{ enabled: boolean; port?: number | null; token?: string; urls?: string[]; error?: string }>(
      "/local/remote/toggle",
      jsonPost({ enabled }),
    ),
  voiceState: () => call<VoiceStatus>("/local/voice/state"),
  update: () => call<UpdateInfo>("/local/update"),
  /** "What changed", read from the release notes shipped next to the app. */
  changelog: () => call<{ versions: { version: string; notes: string }[] }>("/local/changelog"),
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
  /** The server decides what "read only the summary" means, so both engines agree. */
  voicePrepare: (text: string, mode: "full" | "summary") =>
    call<{ text: string; truncated: boolean; mode: string; chars: number }>("/local/voice/prepare", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, mode }),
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
  speed: (refresh = false) => call<SpeedReport>(`/local/speed${refresh ? "?refresh=1" : ""}`),
  unload: (model: string) =>
    call<{ ok: boolean; error?: string }>("/local/machine/unload", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model }),
    }),
  githubStatus: (cwd: string) => call<GithubStatus>(`/local/github/status?cwd=${encodeURIComponent(cwd)}`),
  githubOverview: (cwd: string) => call<GithubOverview>(`/local/github/overview?cwd=${encodeURIComponent(cwd)}`),
  gitChanges: (cwd: string) => call<GitChanges>(`/local/git/changes?cwd=${encodeURIComponent(cwd)}`),
  gitDraft: (cwd: string, kind: "commit" | "pr" = "commit") =>
    call<{ ok: boolean; title?: string; message?: string; body?: string; error?: string }>(
      `/local/git/draft?cwd=${encodeURIComponent(cwd)}&kind=${kind}`,
    ),
  gitRepos: (cwd: string) =>
    call<{ ok: boolean; repos?: string[]; error?: string }>(`/local/git/repos?cwd=${encodeURIComponent(cwd)}`),
  checks: (cwd: string) =>
    call<{ ok: boolean; checks?: CheckScript[]; error?: string }>(`/local/checks?cwd=${encodeURIComponent(cwd)}`),  runCheck: (cwd: string, name: string) =>
    call<CheckResult>("/local/checks/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cwd, name }) }),
  schedule: () => call<{ jobs: ScheduleJob[] }>("/local/schedule"),
  files: (cwd: string, folder = ".") =>
    call<{ ok: boolean; path?: string; entries?: FileEntry[]; error?: string }>(
      `/local/files?cwd=${encodeURIComponent(cwd)}&path=${encodeURIComponent(folder)}`,
    ),
  file: (cwd: string, target: string) =>
    call<FileContent>(`/local/file?cwd=${encodeURIComponent(cwd)}&path=${encodeURIComponent(target)}`),
  fileRaw: async (cwd: string, target: string): Promise<Blob> => {
    const response = await fetch(`/local/file/raw?cwd=${encodeURIComponent(cwd)}&path=${encodeURIComponent(target)}`, {
      headers: studioHeaders(),
    })
    if (!response.ok) throw new Error(`local /local/file/raw: HTTP ${response.status}`)
    return response.blob()
  },
  find: (cwd: string, query: string) =>
    call<{ ok: boolean; results?: FindHit[]; scanned?: number }>(
      `/local/find?cwd=${encodeURIComponent(cwd)}&q=${encodeURIComponent(query)}`,
    ),  saveSchedule: (job: Partial<ScheduleJob>) =>
    call<{ ok: boolean; job?: ScheduleJob; error?: string }>("/local/schedule", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(job) }),
  removeSchedule: (id: string) =>
    call<{ ok: boolean; error?: string }>("/local/schedule/remove", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) }),
  toggleSchedule: (id: string, enabled: boolean) =>
    call<{ ok: boolean; job?: ScheduleJob; error?: string }>("/local/schedule/toggle", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, enabled }) }),
  runSchedule: (id: string) =>
    call<{ ok: boolean; error?: string; sessionID?: string }>("/local/schedule/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) }),  gitCommit: (cwd: string, message: string) =>
    call<GitResult>("/local/git/commit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cwd, message }) }),
  gitPush: (cwd: string) =>
    call<GitResult>("/local/git/push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cwd }) }),
  gitRestore: (cwd: string, target: string) =>
    call<{ ok: boolean; action?: string; error?: string }>("/local/git/restore", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cwd, path: target }),
    }),  githubPulls: (cwd: string) =>
    call<{ ok: boolean; pulls: GithubPull[]; error?: string }>(`/local/github/pulls?cwd=${encodeURIComponent(cwd)}`),
  githubCreate: (input: { cwd: string; title: string; body: string; base?: string }) =>
    call<{ ok: boolean; url?: string | null; error?: string; output?: string }>("/local/github/create", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  githubMerge: (cwd: string, number: number, method: "merge" | "squash" | "rebase" = "merge") =>
    call<{ ok: boolean; output?: string; error?: string }>("/local/github/merge", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cwd, number, method }),
    }),
}

export function windowStatus(windows: LocalWindow[]): "open" | "minimized" | "hidden" | "absent" {
  if (windows.length === 0) return "absent"
  if (windows.some((window) => window.visible && !window.minimized)) return "open"
  if (windows.some((window) => window.visible && window.minimized)) return "minimized"
  return "hidden"
}
