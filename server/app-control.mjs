import { execFile, spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { readService } from "./opencode-proxy.mjs"
import { readShell, resizeShell, startShell, stopShell, writeShell } from "./console.mjs"
import { searchMessages } from "./search.mjs"

/** Local, machine-only controls for the app shell: find/minimize/hide the
 * OpenCode desktop window and start the background service when nothing is
 * running. These routes never touch the OpenCode API itself.
 */

const here = path.dirname(fileURLToPath(import.meta.url))
// Resolved lazily: Electron sets STUDIO_WIN_SCRIPT after this module is imported.
const scriptPath = () => process.env.STUDIO_WIN_SCRIPT || path.join(here, "win-window.ps1")
const POWERSHELL = fs.existsSync("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe")
  ? "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"
  : "powershell.exe"
const SERVICE_FILE = path.join(os.homedir(), ".local", "state", "opencode", "service.json")
const SETTINGS_FILE = path.join(process.env.APPDATA || os.homedir(), "OpenCode Studio", "settings.json")
const isWindows = process.platform === "win32"
// Overridable so tests and support runs can shorten the lock without waiting ten minutes.
const PIN_MAX_FAILURES = Number(process.env.STUDIO_ADMIN_ATTEMPTS || "") || 3
const PIN_LOCK_MS = Number(process.env.STUDIO_ADMIN_LOCK_MS || "") || 10 * 60 * 1000

function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8"))
  } catch {
    return {}
  }
}

function writeSettings(next) {
  fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true })
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2), "utf8")
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on("data", (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error("payload too large"))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")))
    req.on("error", reject)
  })
}

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" })
  res.end(JSON.stringify(body))
}

/** Runs the window helper; returns one entry per OpenCode top-level window. */
export function windowAction(action = "status") {
  const script = scriptPath()
  if (!isWindows || !fs.existsSync(script)) return Promise.resolve([])
  const outFile = path.join(os.tmpdir(), `ocstudio-windows-${process.pid}-${Date.now()}.json`)
  return new Promise((resolve) => {
    execFile(
      POWERSHELL,
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        script,
        "-Action",
        action,
        "-OutFile",
        outFile,
      ],
      { windowsHide: true, timeout: 15000 },
      () => {
        try {
          const raw = fs.readFileSync(outFile, "utf8")
          fs.rmSync(outFile, { force: true })
          const parsed = JSON.parse(raw.trim() || "[]")
          resolve(Array.isArray(parsed) ? parsed : [parsed])
        } catch {
          resolve([])
        }
      },
    )
  })
}

/** `2.4.4-x64` → `2.4.4`; anything unexpected stays null. */
function versionFromDirectory(name) {
  const match = /^v?(\d+\.\d+\.\d+)/.exec(name || "")
  return match ? match[1] : null
}

let cliCache = { at: 0, value: null }
const CLI_CACHE_MS = 30_000

/**
 * Looks for the desktop CLI and, unlike a bare path, remembers where the version
 * came from. OpenCode installs the CLI into a versioned folder, so a desktop
 * update moves the binary and can leave Studio with a stale assumption.
 */
export function cliDetails() {
  if (!isWindows) return { path: null, version: null, source: null }
  if (Date.now() - cliCache.at < CLI_CACHE_MS) return cliCache.value

  const roots = [
    path.join(process.env.APPDATA || "", "ai.opencode.desktop", "cli"),
    path.join(process.env.LOCALAPPDATA || "", "Programs", "ai.opencode.desktop", "cli"),
  ]
  let found = null
  for (const root of roots) {
    if (found || !root || !fs.existsSync(root)) continue
    let versions = []
    try {
      versions = fs
        .readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
    } catch {
      continue
    }
    for (const version of versions) {
      const candidate = path.join(root, version, "opencode-cli.exe")
      if (fs.existsSync(candidate)) {
        found = { path: candidate, version: versionFromDirectory(version), source: "desktop" }
        break
      }
    }
  }

  if (!found) {
    // CLI-only installs put the binary on PATH; the version is unknown there.
    for (const directory of (process.env.PATH || "").split(path.delimiter)) {
      if (!directory) continue
      for (const name of ["opencode-cli.exe", "opencode.exe"]) {
        const candidate = path.join(directory, name)
        if (fs.existsSync(candidate)) {
          found = { path: candidate, version: null, source: "path" }
          break
        }
      }
      if (found) break
    }
  }

  const value = found || { path: null, version: null, source: null }
  cliCache = { at: Date.now(), value }
  return value
}

export function findCli() {
  return cliDetails().path
}

const sameMajor = (a, b) => Boolean(a && b) && a.split(".")[0] === b.split(".")[0]

/**
 * Turns the raw machine state into things a person can act on. The studio leans
 * on an external app (OpenCode) and its CLI, so a silent mismatch must surface
 * as a readable warning instead of an empty list.
 */
export function environmentIssues({ cli, service, healthy }) {
  const issues = []
  if (!cli.path) {
    issues.push({
      code: "cli-not-found",
      level: "error",
      message:
        "OpenCode CLI не найден. Установи OpenCode для Windows — Studio запускает через него сервис.",
    })
  } else if (cli.version && service.version && cli.version !== service.version) {
    issues.push({
      code: "cli-version-mismatch",
      level: sameMajor(cli.version, service.version) ? "warning" : "error",
      message: `CLI ${cli.version} не совпадает с сервисом ${service.version}. Обнови OpenCode, если чаты не отвечают.`,
    })
  }
  if (!service.registered) {
    issues.push({
      code: "service-not-registered",
      level: "warning",
      message: "Сервис OpenCode не зарегистрирован. Запусти OpenCode один раз, чтобы он создал сервис.",
    })
  } else if (!healthy) {
    issues.push({
      code: "service-down",
      level: "error",
      message: `Сервис ${service.url || ""} не отвечает. Кнопка «Запустить сервис» ниже поднимет его через CLI.`,
    })
  }
  return issues
}

export function serviceStatus() {
  const service = readService(true)
  if (!service) return { registered: false }
  // Never hand the service password to the browser.
  return {
    registered: true,
    url: service.url,
    version: service.version,
    pid: service.pid,
  }
}

export function probeService(timeout = 2500) {
  const service = readService(true)
  if (!service) return Promise.resolve(false)
  return new Promise((resolve) => {
    const target = new URL(service.url)
    const request = http.request(
      {
        hostname: target.hostname,
        port: target.port || 80,
        path: "/api/info",
        method: "GET",
        timeout,
        headers: {
          authorization: `Basic ${Buffer.from(`opencode:${service.password}`).toString("base64")}`,
        },
      },
      (response) => {
        response.resume()
        resolve(response.statusCode === 200)
      },
    )
    request.on("timeout", () => {
      request.destroy()
      resolve(false)
    })
    request.on("error", () => resolve(false))
    request.end()
  })
}

export async function ensureService() {
  if (await probeService()) return { started: false, reason: "already-running" }

  const cli = findCli()
  if (!cli) {
    return {
      started: false,
      reason: "cli-not-found",
      hint: "Установи OpenCode для Windows: Studio поднимает сервис его CLI.",
    }
  }

  const child = spawn(cli, ["serve", "--service"], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    cwd: os.homedir(),
  })
  child.unref()

  const deadline = Date.now() + 15000
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 400))
    if (await probeService(1200)) return { started: true, reason: "spawned", pid: child.pid }
  }
  return { started: false, reason: "timeout", pid: child.pid }
}

// ---- usage history -------------------------------------------------------
// Session totals are cumulative, so the server keeps the last value it saw per
// session and books only the difference into today's bucket. Restarts, deleted
// sessions and a wiped cache therefore never double-count or lose a day.

const dataDir = () =>
  process.env.STUDIO_DATA_DIR || path.join(process.env.APPDATA || os.homedir(), "OpenCode Studio")

const usageFile = () => path.join(dataDir(), "usage.json")

function dayKey(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function emptyUsage() {
  return { version: 1, days: {}, seen: {} }
}

function readUsage() {
  try {
    const parsed = JSON.parse(fs.readFileSync(usageFile(), "utf8"))
    if (!parsed || typeof parsed !== "object") return emptyUsage()
    return {
      version: 1,
      days: parsed.days && typeof parsed.days === "object" ? parsed.days : {},
      seen: parsed.seen && typeof parsed.seen === "object" ? parsed.seen : {},
    }
  } catch {
    return emptyUsage()
  }
}

function writeUsage(value) {
  const target = usageFile()
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const temporary = `${target}.${process.pid}.tmp`
  fs.writeFileSync(temporary, JSON.stringify(value), "utf8")
  fs.renameSync(temporary, target)
}

const numeric = (value) => (Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0)

function recordUsage(entries) {
  const usage = readUsage()
  let changed = false
  for (const entry of entries) {
    const id = String(entry?.id || "")
    if (!id) continue
    const current = {
      cost: numeric(entry.cost),
      input: numeric(entry.input),
      output: numeric(entry.output),
      cache: numeric(entry.cache),
      updated: numeric(entry.updated) || Date.now(),
    }
    const previous = usage.seen[id]
    // A lower total means the session was wiped or replaced: start a new baseline.
    const baseline =
      previous && current.cost + 1e-9 >= previous.cost && current.input + current.cache >= (previous.input + previous.cache)
        ? previous
        : { cost: 0, input: 0, output: 0, cache: 0 }
    const delta = {
      cost: Math.max(0, current.cost - baseline.cost),
      input: Math.max(0, current.input - baseline.input),
      output: Math.max(0, current.output - baseline.output),
      cache: Math.max(0, current.cache - baseline.cache),
    }
    if (delta.cost || delta.input || delta.output || delta.cache) {
      const key = dayKey(new Date(current.updated))
      const day = usage.days[key] || { cost: 0, input: 0, output: 0, cache: 0, sessions: 0 }
      day.cost += delta.cost
      day.input += delta.input
      day.output += delta.output
      day.cache += delta.cache
      day.sessions += 1
      usage.days[key] = day
      changed = true
    }
    usage.seen[id] = current
    changed = true
  }
  if (changed) {
    const ids = Object.keys(usage.seen)
    if (ids.length > 4000) {
      ids
        .sort((a, b) => (usage.seen[a].updated ?? 0) - (usage.seen[b].updated ?? 0))
        .slice(0, ids.length - 4000)
        .forEach((id) => delete usage.seen[id])
    }
    writeUsage(usage)
  }
  return usage
}

function usageHistory(days = 30) {
  const usage = readUsage()
  const out = []
  const today = new Date()
  for (let index = days - 1; index >= 0; index -= 1) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - index)
    const key = dayKey(date)
    const day = usage.days[key] || { cost: 0, input: 0, output: 0, cache: 0, sessions: 0 }
    out.push({ date: key, ...day })
  }
  return out
}

// ---- machine readings ----------------------------------------------------

function run(file, args, timeout = 2500) {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout }, (error, stdout) => {
      resolve(error ? null : String(stdout || ""))
    })
  })
}

async function gpuReadings() {
  const output = await run("nvidia-smi", [
    "--query-gpu=name,memory.used,memory.total,utilization.gpu,temperature.gpu",
    "--format=csv,noheader,nounits",
  ])
  if (!output) return []
  return output
    .split(/\r?\n/)
    .map((line) => line.split(",").map((part) => part.trim()))
    .filter((parts) => parts.length >= 5 && parts[0])
    .map(([name, used, total, utilization, temperature]) => ({
      name,
      used: numeric(used),
      total: numeric(total),
      utilization: numeric(utilization),
      temperature: numeric(temperature),
    }))
}

async function ollamaReadings() {
  try {
    const response = await fetch("http://127.0.0.1:11434/api/ps", { signal: AbortSignal.timeout(1500) })
    if (!response.ok) return { online: true, models: [] }
    const payload = await response.json()
    const models = Array.isArray(payload?.models)
      ? payload.models.map((model) => ({
          name: String(model.name || model.model || ""),
          size: numeric(model.size),
          vram: numeric(model.size_vram),
          expiresAt: model.expires_at || null,
        }))
      : []
    return { online: true, models }
  } catch {
    return { online: false, models: [] }
  }
}

async function unloadModel(model) {
  if (!model) return { ok: false, error: "model-required" }
  try {
    const response = await fetch("http://127.0.0.1:11434/api/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, keep_alive: 0 }),
      signal: AbortSignal.timeout(4000),
    })
    return { ok: response.ok, status: response.status }
  } catch (error) {
    return { ok: false, error: String(error?.message || error) }
  }
}

// ---- GitHub through the gh CLI -------------------------------------------
// No shell: every argument is passed as an array, so a branch name cannot
// become a command. The token never leaves gh's own storage.

function runCli(file, args, cwd, timeout = 15000) {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      { cwd, windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        resolve({
          ok: !error,
          stdout: String(stdout || ""),
          stderr: String(stderr || ""),
          code: error?.code ?? 0,
        })
      },
    )
  })
}

function safeDirectory(value) {
  try {
    const directory = String(value || "")
    if (!directory || !fs.existsSync(directory) || !fs.statSync(directory).isDirectory()) return null
    return directory
  } catch {
    return null
  }
}

function parseJson(text, fallback) {
  try {
    return JSON.parse(text)
  } catch {
    return fallback
  }
}

async function githubStatus(cwd) {
  const version = await runCli("gh", ["--version"], cwd, 5000)
  if (!version.ok) return { installed: false, authenticated: false, cwd }

  const auth = await runCli("gh", ["auth", "status"], cwd, 10000)
  const login = auth.ok ? (await runCli("gh", ["api", "user", "--jq", ".login"], cwd, 10000)).stdout.trim() : ""

  const repoResult = await runCli(
    "gh",
    ["repo", "view", "--json", "nameWithOwner,defaultBranchRef,url"],
    cwd,
    12000,
  )
  const repo = repoResult.ok ? parseJson(repoResult.stdout, null) : null
  const branch = (await runCli("git", ["rev-parse", "--abbrev-ref", "HEAD"], cwd, 6000)).stdout.trim()
  const dirty = (await runCli("git", ["status", "--porcelain"], cwd, 8000)).stdout
    .split(/\r?\n/)
    .filter(Boolean).length

  return {
    installed: true,
    authenticated: auth.ok,
    login: login || null,
    error: auth.ok ? null : auth.stderr.trim().slice(0, 500) || null,
    cwd,
    repo,
    branch: branch || null,
    dirty,
  }
}

async function githubPulls(cwd) {
  const result = await runCli(
    "gh",
    [
      "pr",
      "list",
      "--json",
      "number,title,state,isDraft,headRefName,url,updatedAt,statusCheckRollup",
      "--limit",
      "20",
    ],
    cwd,
    20000,
  )
  if (!result.ok) return { ok: false, error: result.stderr.trim().slice(0, 600), pulls: [] }
  return { ok: true, pulls: parseJson(result.stdout, []) }
}

async function githubCreate(cwd, payload) {
  const title = String(payload?.title || "").trim()
  const body = String(payload?.body || "")
  if (!title) return { ok: false, error: "нужен заголовок PR" }
  const args = ["pr", "create", "--title", title, "--body", body]
  if (payload?.base) args.push("--base", String(payload.base))
  const result = await runCli("gh", args, cwd, 30000)
  const url = (result.stdout.match(/https?:\/\/\S+/) || [])[0] || null
  return result.ok
    ? { ok: true, url, output: result.stdout.trim() }
    : { ok: false, error: (result.stderr || result.stdout).trim().slice(0, 800) }
}

export function localApi() {
  let adminToken = null
  let adminExpires = 0
  // The PIN gate is enforced here, not in the browser: a lock kept only in
  // localStorage disappears with one click, so the server remembers failures.
  let pinFailures = 0
  let pinLockedUntil = 0

  const pinState = () => {
    const left = Math.max(0, pinLockedUntil - Date.now())
    return {
      locked: left > 0,
      retryAfter: Math.ceil(left / 1000),
      attemptsLeft: Math.max(0, PIN_MAX_FAILURES - pinFailures),
    }
  }

  return async function handle(req, res, next) {
    const url = (req.url || "").split("?")[0]
    if (!url.startsWith("/local/")) return next()

    try {
      if (url === "/local/state") {
        const [windows, healthy] = await Promise.all([windowAction("status"), probeService(1200)])
        const cli = cliDetails()
        const service = { ...serviceStatus(), healthy }
        return json(res, 200, {
          platform: process.platform,
          appVersion: process.env.STUDIO_VERSION || "dev",
          service,
          cli: cli.path,
          cliVersion: cli.version,
          cliSource: cli.source,
          issues: environmentIssues({ cli, service, healthy }),
          windows,
        })
      }

      if (url === "/local/console/start" && req.method === "POST") {
        let cwd = process.cwd()
        try {
          const body = JSON.parse(await readBody(req))
          cwd = safeDirectory(body?.cwd) || cwd
        } catch {
          /* default directory */
        }
        return json(res, 200, startShell({ cwd }))
      }

      if (url === "/local/console/input" && req.method === "POST") {
        try {
          const body = JSON.parse(await readBody(req))
          return json(res, 200, writeShell(String(body?.id || ""), String(body?.text ?? ""), Boolean(body?.raw)))
        } catch {
          return json(res, 400, { ok: false, error: "bad request" })
        }
      }

      if (url === "/local/console/resize" && req.method === "POST") {
        try {
          const body = JSON.parse(await readBody(req))
          return json(res, 200, resizeShell(String(body?.id || ""), Number(body?.cols || 120), Number(body?.rows || 32)))
        } catch {
          return json(res, 400, { ok: false, error: "bad request" })
        }
      }

      if (url === "/local/console/output" && req.method === "GET") {
        const query = new URL(req.url || "/", "http://local").searchParams
        const payload = readShell(
          String(query.get("id") || ""),
          Number(query.get("since") || 0) || 0,
          query.get("raw") === "1",
        )
        if (!payload) return json(res, 404, { error: "unknown console" })
        return json(res, 200, payload)
      }

      if (url === "/local/console/stop" && req.method === "POST") {
        try {
          const body = JSON.parse(await readBody(req))
          return json(res, 200, stopShell(String(body?.id || "")))
        } catch {
          return json(res, 400, { ok: false, error: "bad request" })
        }
      }

      if (url === "/local/search" && req.method === "GET") {
        const query = new URL(req.url || "/", "http://local").searchParams
        const limit = Math.min(40, Number(query.get("limit") || 20) || 20)
        return json(res, 200, searchMessages(String(query.get("q") || ""), limit))
      }

      if (url === "/local/update" && req.method === "GET") {
        const current = process.env.STUDIO_VERSION || "dev"
        const feed = process.env.STUDIO_UPDATE_FEED || readSettings().updateFeed || ""
        if (!feed) {
          return json(res, 200, { configured: false, current, feed: "" })
        }
        try {
          const response = await fetch(feed, { signal: AbortSignal.timeout(8000) })
          if (!response.ok) throw new Error(`feed HTTP ${response.status}`)
          const manifest = await response.json()
          const latest = String(manifest.version || "").replace(/^v/, "")
          const value = (text) => String(text).split(".").map((part) => Number.parseInt(part, 10) || 0)
          const [a, b] = [value(latest), value(current)]
          let available = false
          for (let index = 0; index < 3; index += 1) {
            if ((a[index] ?? 0) !== (b[index] ?? 0)) {
              available = (a[index] ?? 0) > (b[index] ?? 0)
              break
            }
          }
          return json(res, 200, {
            configured: true,
            current,
            latest,
            available,
            url: manifest.url || null,
            notes: manifest.notes || null,
            feed,
          })
        } catch (error) {
          return json(res, 200, { configured: true, current, feed, error: String(error?.message || error) })
        }
      }

      if (url === "/local/admin/status" && req.method === "GET") {
        return json(res, 200, pinState())
      }

      if (url === "/local/admin/unlock" && req.method === "POST") {
        const state = pinState()
        if (state.locked) {
          return json(res, 429, { error: "locked", ...state })
        }
        let pin = ""
        try {
          pin = String(JSON.parse(await readBody(req)).pin || "")
        } catch {
          pin = ""
        }
        const expected = process.env.STUDIO_ADMIN_PIN || "7889"
        if (pin !== expected) {
          pinFailures += 1
          if (pinFailures >= PIN_MAX_FAILURES) {
            pinLockedUntil = Date.now() + PIN_LOCK_MS
            pinFailures = 0
            return json(res, 429, { error: "locked", ...pinState() })
          }
          // A fixed pause keeps a scripted brute force slow even inside one process.
          await new Promise((resolve) => setTimeout(resolve, 350))
          return json(res, 401, { error: "invalid-pin", ...pinState() })
        }
        pinFailures = 0
        pinLockedUntil = 0
        adminToken = randomBytes(18).toString("hex")
        adminExpires = Date.now() + 60 * 60 * 1000
        return json(res, 200, { token: adminToken })
      }

      if (url === "/local/update/feed" && req.method === "POST") {
        const admin = String(req.headers["x-studio-admin"] || "")
        if (!adminToken || admin !== adminToken || Date.now() > adminExpires) {
          return json(res, 403, { error: "admin-required" })
        }
        const body = await readBody(req)
        let value = ""
        try {
          value = String(JSON.parse(body).url || "")
        } catch {
          value = ""
        }
        value = value.trim()
        if (value && !/^https?:\/\//i.test(value)) {
          return json(res, 400, { error: "нужен адрес http(s)://…/update.json" })
        }
        const settings = readSettings()
        settings.updateFeed = value
        writeSettings(settings)
        return json(res, 200, { ok: true, feed: value })
      }

      if (url === "/local/usage" && req.method === "GET") {
        return json(res, 200, { days: usageHistory(30) })
      }

      if (url === "/local/usage" && req.method === "POST") {
        let payload = null
        try {
          payload = JSON.parse(await readBody(req, 512 * 1024))
        } catch {
          payload = null
        }
        const sessions = Array.isArray(payload?.sessions) ? payload.sessions : []
        if (sessions.length > 2000) sessions.length = 2000
        recordUsage(sessions)
        return json(res, 200, { ok: true, days: usageHistory(30) })
      }

      if (url === "/local/machine" && req.method === "GET") {
        const [gpu, ollama] = await Promise.all([gpuReadings(), ollamaReadings()])
        return json(res, 200, { gpu, ollama })
      }

      if (url === "/local/machine/unload" && req.method === "POST") {
        let model = ""
        try {
          model = String(JSON.parse(await readBody(req)).model || "")
        } catch {
          model = ""
        }
        return json(res, 200, await unloadModel(model))
      }

      if (url === "/local/github/status" && req.method === "GET") {
        const cwd = safeDirectory(new URL(req.url, "http://local").searchParams.get("cwd"))
        if (!cwd) return json(res, 400, { error: "bad-cwd" })
        return json(res, 200, await githubStatus(cwd))
      }

      if (url === "/local/github/pulls" && req.method === "GET") {
        const cwd = safeDirectory(new URL(req.url, "http://local").searchParams.get("cwd"))
        if (!cwd) return json(res, 400, { error: "bad-cwd" })
        return json(res, 200, await githubPulls(cwd))
      }

      if (url === "/local/github/create" && req.method === "POST") {
        let payload = {}
        try {
          payload = JSON.parse(await readBody(req))
        } catch {
          payload = {}
        }
        const cwd = safeDirectory(payload.cwd)
        if (!cwd) return json(res, 400, { error: "bad-cwd" })
        return json(res, 200, await githubCreate(cwd, payload))
      }

      if (url === "/local/service/ensure" && req.method === "POST") {
        return json(res, 200, await ensureService())
      }

      const match = /^\/local\/windows\/(minimize|hide|show)$/.exec(url)
      if (match && req.method === "POST") {
        const windows = await windowAction(match[1])
        return json(res, 200, { action: match[1], windows })
      }

      return json(res, 404, { error: "unknown-local-route" })
    } catch (error) {
      return json(res, 500, { error: String(error?.message || error) })
    }
  }
}

export { SERVICE_FILE }
