import fs from "node:fs"
import path from "node:path"
import { readService } from "./opencode-proxy.mjs"
import { createIsolated } from "./worktree.mjs"

/**
 * Recurring tasks: "every morning run the checks and tell me what broke".
 *
 * The timer lives in this process and calls the same prompt route the window
 * uses, so nothing new is invented on the OpenCode side. Jobs are plain JSON
 * next to the app settings; a job never runs more often than every 5 minutes.
 */

const DIR = path.join(process.env.APPDATA || path.join(process.env.USERPROFILE || "", "AppData", "Roaming"), "OpenCode Studio")
const FILE = path.join(DIR, "schedule.json")
const MIN_MINUTES = 5
const TICK_MS = 60_000

function readJobs() {
  try {
    const value = JSON.parse(fs.readFileSync(FILE, "utf8"))
    return Array.isArray(value?.jobs) ? value.jobs : []
  } catch {
    return []
  }
}

function writeJobs(jobs) {
  fs.mkdirSync(DIR, { recursive: true })
  fs.writeFileSync(FILE, JSON.stringify({ version: 1, jobs }, null, 2), "utf8")
}

function due(job, now = Date.now()) {
  if (!job.enabled) return false
  if (job.onceAt) return now >= Number(job.onceAt)
  const interval = Math.max(MIN_MINUTES, Number(job.everyMinutes) || 60) * 60_000
  return now - (Number(job.lastRunAt) || 0) >= interval
}

function nextRunAt(job, now = Date.now()) {
  if (!job.enabled) return null
  if (job.onceAt) return Number(job.onceAt)
  const interval = Math.max(MIN_MINUTES, Number(job.everyMinutes) || 60) * 60_000
  return (Number(job.lastRunAt) || 0) + interval
}

export function listJobs() {
  const now = Date.now()
  return readJobs().map((job) => ({
    ...job,
    due: due(job, now),
    nextAt: nextRunAt(job, now),
  }))
}

export function saveJob(input) {
  const prompt = String(input?.prompt || "").trim()
  if (!prompt) return { ok: false, error: "prompt-required" }
  const everyMinutes = Math.max(MIN_MINUTES, Math.round(Number(input?.everyMinutes) || 60))
  const directory = String(input?.directory || "").trim() || null
  const mode = ["same", "new", "worktree"].includes(String(input?.mode)) ? String(input.mode) : "same"
  const onceMinutes = Number(input?.onceMinutes)
  const onceAt = Number.isFinite(onceMinutes) && onceMinutes > 0 ? Date.now() + Math.round(onceMinutes) * 60_000 : null

  const jobs = readJobs()
  const id = String(input?.id || `job_${Date.now().toString(36)}`)
  const existing = jobs.find((job) => job.id === id)
  const next = {
    id,
    title: String(input?.title || prompt.slice(0, 60)).trim(),
    prompt,
    everyMinutes,
    directory,
    mode,
    onceAt,
    sessionID: existing?.sessionID ?? null,
    enabled: input?.enabled === undefined ? true : Boolean(input.enabled),
    lastRunAt: existing?.lastRunAt ?? 0,
    lastResult: existing?.lastResult ?? null,
    runs: Array.isArray(existing?.runs) ? existing.runs.slice(0, 10) : [],
    createdAt: existing?.createdAt ?? Date.now(),
  }
  writeJobs([...jobs.filter((job) => job.id !== id), next])
  return { ok: true, job: next }
}

export function removeJob(id) {
  const jobs = readJobs()
  const next = jobs.filter((job) => job.id !== id)
  if (next.length === jobs.length) return { ok: false, error: "unknown-job" }
  writeJobs(next)
  return { ok: true, id }
}

export function toggleJob(id, enabled) {
  const jobs = readJobs()
  const job = jobs.find((entry) => entry.id === id)
  if (!job) return { ok: false, error: "unknown-job" }
  job.enabled = Boolean(enabled)
  writeJobs(jobs)
  return { ok: true, job }
}

async function call(service, route, body) {
  const response = await fetch(`${service.url}${route}`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`opencode:${service.password}`).toString("base64")}`,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json().catch(() => ({}))
}

/** Runs one job now: creates a session if needed, then prompts it. */
export async function runJob(id, { force = false } = {}) {
  const jobs = readJobs()
  const job = jobs.find((entry) => entry.id === id)
  if (!job) return { ok: false, error: "unknown-job" }
  if (!force && !due(job)) return { ok: false, error: "not-due" }

  const service = readService()
  if (!service) {
    job.lastResult = { at: Date.now(), ok: false, error: "opencode-offline" }
    job.runs = [{ at: Date.now(), ok: false, error: "opencode-offline" }, ...(job.runs ?? [])].slice(0, 10)
    writeJobs(jobs)
    return { ok: false, error: "opencode-offline" }
  }

  const finish = (result, sessionID = null) => {
    job.lastRunAt = Date.now()
    job.lastResult = result
    job.runs = [{ at: job.lastRunAt, ...result, sessionID }, ...(job.runs ?? [])].slice(0, 10)
    if (job.onceAt) job.enabled = false
    writeJobs(jobs)
  }

  try {
    let sessionID = job.sessionID
    const mode = ["same", "new", "worktree"].includes(String(job.mode)) ? job.mode : "same"
    if (mode === "worktree" && job.directory) {
      const copy = await createIsolated({ directory: job.directory })
      const target = copy?.path || job.directory
      const created = await call(service, "/api/session", { location: { directory: target } })
      sessionID = created?.data?.id ?? null
      if (!sessionID) throw new Error("no-session")
    } else if (mode === "new" || !sessionID) {
      const created = await call(service, "/api/session", job.directory ? { location: { directory: job.directory } } : {})
      sessionID = created?.data?.id ?? null
      if (!sessionID) throw new Error("no-session")
      if (mode === "same") job.sessionID = sessionID
    }
    await call(service, `/api/session/${sessionID}/prompt`, { text: job.prompt })
    if (mode === "same") job.sessionID = sessionID
    finish({ ok: true }, sessionID)
    return { ok: true, sessionID }
  } catch (error) {
    const message = String(error?.message || error)
    finish({ ok: false, error: message })
    return { ok: false, error: message }
  }
}

/** One timer for the whole app; started once by the server. */
export function startScheduler() {
  const tick = async () => {
    for (const job of listJobs().filter((entry) => entry.due)) {
      await runJob(job.id, { force: true })
    }
  }
  const timer = setInterval(() => void tick().catch(() => undefined), TICK_MS)
  timer.unref?.()
  return () => clearInterval(timer)
}
