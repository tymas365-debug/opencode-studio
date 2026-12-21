import { execFile, spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { readService } from "./opencode-proxy.mjs"
import { capabilityReport } from "./capabilities.mjs"
import { speedReport } from "./speed.mjs"
import { releaseNotes } from "./changelog.mjs"
import { readSettings, writeSettings } from "./settings.mjs"
import { effectiveFeed, isGithubFeed, isNewer, parseManifest } from "./update.mjs"
import { detectChecks, runCheck } from "./checks.mjs"
import { listJobs, removeJob, runJob, saveJob, toggleJob } from "./schedule.mjs"
import { findInProject, listDirectory, readFile, readFileRaw } from "./files.mjs"
import { readShell, resizeShell, startShell, stopShell, writeShell } from "./console.mjs"
import { searchMessages } from "./search.mjs"
import { applyChanges, copyChanges, createIsolated, listIsolated, openIsolated, removeIsolated, sweepIsolated } from "./worktree.mjs"
import { autonomyApi, startAutonomyEngine } from "./autonomy.mjs"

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
const isWindows = process.platform === "win32"
// Overridable so tests and support runs can shorten the lock without waiting ten minutes.
const PIN_MAX_FAILURES = Number(process.env.STUDIO_ADMIN_ATTEMPTS || "") || 3
const PIN_LOCK_MS = Number(process.env.STUDIO_ADMIN_LOCK_MS || "") || 10 * 60 * 1000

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

function versionFromFile(directory) {
  try {
    const raw = fs.readFileSync(path.join(directory, "opencode-cli.version"), "utf8").trim()
    const match = /^v?(\d+\.\d+\.\d+)/.exec(raw)
    return match ? match[1] : null
  } catch {
    return null
  }
}

function compareVersions(a, b) {
  if (!a && !b) return 0
  if (!a) return -1
  if (!b) return 1
  const left = String(a).split(".").map((part) => Number.parseInt(part, 10) || 0)
  const right = String(b).split(".").map((part) => Number.parseInt(part, 10) || 0)
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

let cliCache = { at: 0, value: null }
const CLI_CACHE_MS = 30_000

/**
 * Looks for the desktop CLI and, unlike a bare path, remembers where the version
 * came from. OpenCode installs the CLI into a versioned folder, and newer desktop
 * releases moved that folder from `ai.opencode.desktop` to `rune-opencode.*`;
 * every known location is scanned and the newest version wins, so Studio never
 * launches an outdated CLI against a newer service database.
 */
export function cliDetails() {
  if (!isWindows) return { path: null, version: null, source: null }
  if (Date.now() - cliCache.at < CLI_CACHE_MS) return cliCache.value

  const candidates = []
  const seen = new Set()
  const add = (file, version, source) => {
    if (!file) return
    let key
    try {
      key = path.resolve(file).toLowerCase()
      if (seen.has(key)) return
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return
    } catch {
      return
    }
    seen.add(key)
    candidates.push({ path: file, version: version || null, source })
  }

  // The repository ships its own OpenCode engine next to the app when packaged
  // (vendor/opencode during development). It is preferred over any installed copy.
  for (const engineDir of [
    process.env.STUDIO_ENGINE_DIR,
    process.resourcesPath ? path.join(process.resourcesPath, "opencode") : null,
    path.join(here, "..", "vendor", "opencode"),
  ]) {
    if (!engineDir) continue
    add(
      path.join(engineDir, "opencode-cli.exe"),
      versionFromFile(engineDir) || versionFromDirectory(path.basename(engineDir)),
      "bundled",
    )
  }

  const appData = process.env.APPDATA || ""
  const localAppData = process.env.LOCALAPPDATA || ""
  const roots = []
  const addRoot = (root) => {
    if (root && !roots.includes(root)) roots.push(root)
  }
  addRoot(path.join(appData, "rune-opencode.stable", "cli"))
  addRoot(path.join(appData, "ai.opencode.desktop", "cli"))
  addRoot(path.join(localAppData, "Programs", "ai.opencode.desktop", "cli"))
  for (const base of [appData, localAppData]) {
    try {
      for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
        if (!entry.isDirectory() || !/^(rune-opencode|ai\.opencode)/i.test(entry.name)) continue
        addRoot(path.join(base, entry.name, "cli"))
      }
    } catch {
      /* unreadable profile folder */
    }
  }

  for (const root of roots) {
    let versions = []
    try {
      versions = fs
        .readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
    } catch {
      /* not installed here */
    }
    for (const version of versions) {
      add(path.join(root, version, "opencode-cli.exe"), versionFromDirectory(version), "desktop")
    }
    add(path.join(root, "opencode-cli.exe"), versionFromFile(root), "desktop")
    add(path.join(root, "opencode.exe"), versionFromFile(root), "desktop")
  }

  // The installer also keeps a loose copy next to the desktop executable.
  for (const directory of [
    path.join(localAppData, "Programs", "ai.opencode.desktop"),
    path.join(localAppData, "Programs", "OpenCode"),
  ]) {
    add(path.join(directory, "opencode-cli.exe"), versionFromFile(directory), "desktop")
    add(path.join(directory, "opencode.exe"), versionFromFile(directory), "desktop")
  }

  // CLI-only installs put the binary on PATH; the version is unknown there.
  for (const directory of (process.env.PATH || "").split(path.delimiter)) {
    if (!directory) continue
    for (const name of ["opencode-cli.exe", "opencode.exe"]) {
      add(path.join(directory, name), null, "path")
    }
  }

  candidates.sort((left, right) => {
    const leftBundled = left.source === "bundled"
    const rightBundled = right.source === "bundled"
    if (leftBundled !== rightBundled) return leftBundled ? -1 : 1
    return compareVersions(right.version, left.version)
  })
  const value = candidates[0] || { path: null, version: null, source: null }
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
        "OpenCode CLI не найден. Установи OpenCode для Windows — Studio запускает его фоновый сервис без окна.",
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
      message: "Сервис OpenCode ещё не запущен — Studio поднимет его сама при старте.",
    })
  } else if (!healthy) {
    issues.push({
      code: "service-down",
      level: "error",
      message: `Сервис ${service.url || ""} не отвечает. Studio поднимет его заново; кнопка «Запустить сервис» ниже делает это сразу.`,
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

function processImageName(pid) {
  if (!isWindows) return Promise.resolve(null)
  return new Promise((resolve) => {
    execFile(
      "tasklist",
      ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"],
      { windowsHide: true, timeout: 4000 },
      (error, stdout) => {
        if (error) return resolve(null)
        const match = /^"([^"]+)"/.exec(String(stdout || "").trim())
        resolve(match ? match[1] : null)
      },
    )
  })
}

function portListenerPids(port) {
  if (!isWindows || !port) return Promise.resolve([])
  return new Promise((resolve) => {
    execFile("netstat", ["-ano", "-p", "tcp"], { windowsHide: true, timeout: 5000 }, (error, stdout) => {
      if (error) return resolve([])
      const pids = new Set()
      for (const line of String(stdout || "").split(/\r?\n/)) {
        const parts = line.trim().split(/\s+/)
        if (parts.length < 5) continue
        if (!parts[1].endsWith(`:${port}`) || !/LISTEN/i.test(parts[3])) continue
        if (/^\d+$/.test(parts[4]) && parts[4] !== "0") pids.add(Number(parts[4]))
      }
      resolve([...pids])
    })
  })
}

function killProcess(pid) {
  return new Promise((resolve) => {
    execFile("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true, timeout: 5000 }, () => resolve())
  })
}

/** Stops an OpenCode service that is registered but no longer answers, so its
 *  port is free for a fresh headless start. Never touches unrelated processes. */
async function stopStaleService() {
  if (!isWindows) return false
  const service = readService(true)
  const pids = new Set()
  if (service?.pid) pids.add(service.pid)
  try {
    const port = new URL(service.url).port
    for (const pid of await portListenerPids(port)) pids.add(pid)
  } catch {
    /* no usable registration */
  }
  let stopped = false
  for (const pid of pids) {
    if (!pid || pid === process.pid) continue
    const name = await processImageName(pid)
    if (!name || !/^opencode(-cli)?\.exe$/i.test(name)) continue
    await killProcess(pid)
    stopped = true
  }
  if (stopped) await new Promise((resolve) => setTimeout(resolve, 600))
  return stopped
}

function spawnService(cli) {
  const child = spawn(cli, ["serve", "--service"], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    cwd: os.homedir(),
  })
  let exited = false
  child.once("exit", () => {
    exited = true
  })
  child.once("error", () => {
    exited = true
  })
  child.unref()

  return new Promise((resolve) => {
    const deadline = Date.now() + 20000
    const tick = async () => {
      if (await probeService(1200)) return resolve({ ok: true, pid: child.pid })
      if (exited) return resolve({ ok: false, pid: child.pid, reason: "exited" })
      if (Date.now() >= deadline) return resolve({ ok: false, pid: child.pid, reason: "timeout" })
      setTimeout(tick, 400)
    }
    void tick()
  })
}

let ensureInFlight = null

/**
 * Makes sure the OpenCode background service is reachable, starting it from the
 * newest installed CLI without any window when it is not. Concurrent callers
 * (the app shell, the first UI bootstrap, the Settings button) share one run.
 */
export function ensureService() {
  if (ensureInFlight) return ensureInFlight
  ensureInFlight = doEnsureService().finally(() => {
    ensureInFlight = null
  })
  return ensureInFlight
}

async function doEnsureService() {
  if (await probeService()) {
    const status = serviceStatus()
    return { started: false, reason: "already-running", pid: status.pid, version: status.version }
  }

  const cli = cliDetails()
  if (!cli.path) {
    return {
      started: false,
      reason: "cli-not-found",
      hint: "Установи OpenCode для Windows: Studio поднимает его фоновый сервис без окна.",
    }
  }

  let attempt = await spawnService(cli.path)
  if (attempt.ok) {
    return { started: true, reason: "spawned", pid: attempt.pid, cli: cli.path, version: cli.version }
  }

  // A service from an older run may still hold its port without answering.
  if (await stopStaleService()) {
    attempt = await spawnService(cli.path)
    if (attempt.ok) {
      return { started: true, reason: "spawned-after-cleanup", pid: attempt.pid, cli: cli.path, version: cli.version }
    }
  }
  return {
    started: false,
    reason: attempt.reason || "timeout",
    pid: attempt.pid,
    cli: cli.path,
    version: cli.version,
  }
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

async function ollamaCatalogue() {
  // What is installed on disk, as opposed to what is loaded right now: the
  // difference is what the user can start without a download.
  try {
    const response = await fetch("http://127.0.0.1:11434/api/tags", { signal: AbortSignal.timeout(2000) })
    if (!response.ok) return []
    const payload = await response.json()
    return Array.isArray(payload?.models)
      ? payload.models.map((model) => ({
          name: String(model.name || model.model || ""),
          size: numeric(model.size),
          family: model?.details?.family ? String(model.details.family) : null,
          parameters: model?.details?.parameter_size ? String(model.details.parameter_size) : null,
          quantization: model?.details?.quantization_level ? String(model.details.quantization_level) : null,
        }))
      : []
  } catch {
    return []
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

/** Looks for git repositories near a folder: the folder itself or children up to two levels deep. */
function findGitRepos(root, limit = 12) {
  const found = []
  const skip = new Set([
    "node_modules", ".git", "dist", "build", "release", "AppData", "Application Data",
    "OneDrive", "$Recycle.Bin", "System Volume Information", "Windows", "Program Files",
    "Program Files (x86)", "ProgramData", "Local Settings", "My Documents", "NetHood",
    "PrintHood", "Recent", "SendTo", "Templates", "Start Menu", "Cookies",
  ])
  const walk = (dir, level) => {
    if (found.length >= limit || level > 2) return
    try {
      if (fs.existsSync(path.join(dir, ".git"))) {
        found.push(dir)
        return
      }
    } catch {
      return
    }
    if (level === 2) return
    let entries = []
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith(".") || skip.has(entry.name)) continue
      walk(path.join(dir, entry.name), level + 1)
    }
  }
  walk(root, 0)
  return found
}

/** A ready-to-edit commit message or PR description built from the current diff. */
async function gitDraft(cwd, kind = "commit") {
  const inside = (await runCli("git", ["rev-parse", "--is-inside-work-tree"], cwd, 8000)).stdout.trim()
  if (inside !== "true") return { ok: false, error: "not-a-repository" }
  const status = await runCli("git", ["status", "--porcelain"], cwd, 12000)
  const files = status.stdout
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 3)
    .map((line) => ({ code: line.slice(0, 2).trim() || "?", path: line.slice(3).trim() }))
  const label = (code) => {
    if (code.includes("A") || code === "??") return "добавлен"
    if (code.includes("D")) return "удалён"
    if (code.includes("R")) return "переименован"
    return "изменён"
  }
  const names = files.map((file) => file.path)
  const shown = names.slice(0, 5)
  const rest = names.length - shown.length
  const tail = rest > 0 ? ` и ещё ${rest}` : ""
  let title
  if (files.length === 0) {
    title = "Обновление проекта"
  } else if (files.every((file) => label(file.code) === "добавлен")) {
    title = `Добавлены: ${shown.join(", ")}${tail}`
  } else if (files.every((file) => label(file.code) === "удалён")) {
    title = `Удалены: ${shown.join(", ")}${tail}`
  } else {
    title = `Обновлены: ${shown.join(", ")}${tail}`
  }
  const bullets = files.slice(0, 20).map((file) => `- ${label(file.code)}: ${file.path}`)
  const stat = (await runCli("git", ["diff", "--stat", "HEAD"], cwd, 15000)).stdout.trim().split(/\r?\n/).filter(Boolean)
  const summary = stat.length ? stat[stat.length - 1].trim() : ""
  const message = files.length ? `${title}\n\n${bullets.join("\n")}` : `${title}\n\nНебольшие правки в проекте.`
  const body = files.length
    ? `## Что изменилось\n\n${bullets.join("\n")}\n\n## Проверка\n\n- [ ] локальные проверки прошли\n${summary ? `\n_${summary}_\n` : ""}`
    : "## Что изменилось\n\nНебольшие правки в проекте."
  return { ok: true, title, message, body, files: files.length }
}

async function gitChanges(cwd) {
  const failed = (await runCli("git", ["rev-parse", "--is-inside-work-tree"], cwd, 8000)).stdout.trim()
  if (failed !== "true") return { ok: false, error: "not-a-repository" }

  const branch = (await runCli("git", ["rev-parse", "--abbrev-ref", "HEAD"], cwd, 8000)).stdout.trim()
  const upstream = await runCli("git", ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], cwd, 8000)
  const status = await runCli("git", ["status", "--porcelain"], cwd, 15000)
  const files = status.stdout
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 3)
    .map((line) => ({ code: line.slice(0, 2).trim(), path: line.slice(3) }))

  let ahead = 0
  if (upstream.ok) {
    const count = await runCli("git", ["rev-list", "--count", "@{u}..HEAD"], cwd, 8000)
    ahead = Number.parseInt(count.stdout.trim(), 10) || 0
  }

  return {
    ok: true,
    branch,
    upstream: upstream.ok ? upstream.stdout.trim() : null,
    ahead,
    clean: files.length === 0,
    files,
  }
}

/** Reverts one file from the session diff: tracked files go back to HEAD, new files are removed. */
async function gitRestoreFile(cwd, target) {
  const file = String(target || "").replace(/\\/g, "/").replace(/^\.\//, "")
  if (!file || file.includes("..") || path.isAbsolute(file)) return { ok: false, error: "bad-path" }
  const tracked = await runCli("git", ["ls-files", "--error-unmatch", "--", file], cwd, 8000)
  if (tracked.ok) {
    const result = await runCli("git", ["checkout", "--", file], cwd, 15000)
    return result.ok
      ? { ok: true, action: "restored" }
      : { ok: false, error: (result.stderr || result.stdout).trim().slice(-500) }
  }
  const root = path.resolve(cwd)
  const full = path.resolve(root, file)
  if (!full.startsWith(root + path.sep)) return { ok: false, error: "outside-workspace" }
  try {
    fs.rmSync(full, { force: true })
    return { ok: true, action: "removed" }
  } catch (error) {
    return { ok: false, error: String(error?.message || error) }
  }
}

/** The human side of git: stage everything, commit with a message, push. */
async function gitCommit(cwd, message) {
  const text = String(message || "").trim()
  if (!text) return { ok: false, error: "message-required" }
  const added = await runCli("git", ["add", "-A"], cwd, 60_000)
  if (!added.ok) return { ok: false, error: "add-failed", output: (added.stdout + added.stderr).slice(-1000) }
  const commit = await runCli("git", ["commit", "-m", text], cwd, 120_000)
  return {
    ok: commit.ok,
    output: `${commit.stdout}${commit.stderr}`.trim().slice(-2000),
    error: commit.ok ? undefined : "commit-failed",
  }
}

async function gitPush(cwd) {
  const branch = (await runCli("git", ["rev-parse", "--abbrev-ref", "HEAD"], cwd, 8000)).stdout.trim()
  // A branch name starting with "-" could be read by git as an option; refuse it.
  if (!branch || branch.startsWith("-") || /[\s~^:?*[\\]/.test(branch)) {
    return { ok: false, error: "bad-branch", output: `invalid branch name: ${branch}` }
  }
  const upstream = await runCli("git", ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], cwd, 8000)
  const args = upstream.ok ? ["push"] : ["push", "-u", "origin", branch]
  const push = await runCli("git", args, cwd, 180_000)
  return {
    ok: push.ok,
    output: `${push.stdout}${push.stderr}`.trim().slice(-2000),
    error: push.ok ? undefined : "push-failed",
  }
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

/** Project overview for the "My project" block: stars, forks, latest release downloads and traffic. */
async function githubOverview(cwd) {
  const version = await runCli("gh", ["--version"], cwd, 5000)
  if (!version.ok) return { ok: false, error: "gh-not-installed" }
  const auth = await runCli("gh", ["auth", "status"], cwd, 10000)
  if (!auth.ok) return { ok: false, error: "not-authenticated" }
  const repoResult = await runCli("gh", ["api", "repos/{owner}/{repo}"], cwd, 15000)
  if (!repoResult.ok) {
    return { ok: false, error: (repoResult.stderr || "repo-not-found").trim().slice(0, 300) }
  }
  const repo = parseJson(repoResult.stdout, null)
  if (!repo) return { ok: false, error: "bad-response" }
  const [releaseResult, viewsResult, clonesResult] = await Promise.all([
    runCli("gh", ["api", "repos/{owner}/{repo}/releases/latest"], cwd, 15000),
    runCli("gh", ["api", "repos/{owner}/{repo}/traffic/views"], cwd, 15000),
    runCli("gh", ["api", "repos/{owner}/{repo}/traffic/clones"], cwd, 15000),
  ])
  const release = releaseResult.ok ? parseJson(releaseResult.stdout, null) : null
  const views = viewsResult.ok ? parseJson(viewsResult.stdout, null) : null
  const clones = clonesResult.ok ? parseJson(clonesResult.stdout, null) : null
  return {
    ok: true,
    repo: {
      nameWithOwner: repo.full_name,
      url: repo.html_url,
      description: repo.description || null,
      stars: Number(repo.stargazers_count) || 0,
      forks: Number(repo.forks_count) || 0,
      watchers: Number(repo.subscribers_count) || 0,
      openIssues: Number(repo.open_issues_count) || 0,
      pushedAt: repo.pushed_at || null,
    },
    release: release
      ? {
          tag: release.tag_name,
          name: release.name || null,
          url: release.html_url || null,
          publishedAt: release.published_at || null,
          downloads: (release.assets || []).map((asset) => ({
            name: asset.name,
            count: Number(asset.download_count) || 0,
            size: Number(asset.size) || 0,
          })),
        }
      : null,
    traffic:
      views || clones
        ? {
            views: views ? { count: Number(views.count) || 0, uniques: Number(views.uniques) || 0 } : null,
            clones: clones ? { count: Number(clones.count) || 0, uniques: Number(clones.uniques) || 0 } : null,
          }
        : null,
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

async function githubMerge(cwd, number, method = "merge") {
  const pr = Number(number)
  if (!Number.isInteger(pr) || pr <= 0) return { ok: false, error: "bad-pr-number" }
  const flag = method === "squash" ? "--squash" : method === "rebase" ? "--rebase" : "--merge"
  const result = await runCli("gh", ["pr", "merge", String(pr), flag], cwd, 60000)
  return result.ok
    ? { ok: true, output: `${result.stdout}${result.stderr}`.trim().slice(-1000) }
    : { ok: false, error: (result.stderr || result.stdout).trim().slice(0, 800) }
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

async function serviceRequest(service, route, method = "GET", body) {
  const response = await fetch(`${service.url}${route}`, {
    method,
    headers: {
      authorization: `Basic ${Buffer.from(`opencode:${service.password}`).toString("base64")}`,
      ...(body ? { "content-type": "application/json" } : {}),
      accept: "application/json",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json().catch(() => ({}))
}

/** Tools for the "Conductor" session: start, watch, message and stop other sessions. */
async function orchestratorCommand(action, args = {}) {
  const service = readService(true)
  if (!service) return { ok: false, error: "opencode-offline" }
  const serviceUrl = service.url
  if (action === "status") {
    const payload = await serviceRequest({ ...service, url: serviceUrl }, "/api/session?limit=100&order=desc")
    const sessions = (Array.isArray(payload?.data) ? payload.data : []).map((session) => {
      const busy = Number(session.time?.busy) || 0
      const idle = Number(session.time?.idle) || 0
      return {
        id: session.id,
        title: session.title || "",
        parentID: session.parentID || null,
        directory: session.location?.directory || null,
        outcome: session.outcome || null,
        working: busy > 0 && busy > idle,
        updated: session.time?.updated || null,
      }
    })
    return { ok: true, sessions }
  }
  if (action === "start") {
    const prompt = String(args.prompt || "").trim()
    if (!prompt) return { ok: false, error: "prompt-required" }
    let directory = safeDirectory(args.directory) || os.homedir()
    if (args.worktree) {
      try {
        const copy = await createIsolated({ directory })
        if (copy?.path) directory = copy.path
      } catch {
        /* worktree failed: fall back to the original folder */
      }
    }
    const created = await serviceRequest(service, "/api/session", "POST", { location: { directory } })
    const sessionID = created?.data?.id
    if (!sessionID) return { ok: false, error: "no-session" }
    await serviceRequest(service, `/api/session/${sessionID}/prompt`, "POST", { text: prompt })
    return { ok: true, sessionID, directory }
  }
  if (action === "send") {
    const sessionID = String(args.sessionID || "").trim()
    const text = String(args.text || "").trim()
    if (!sessionID || !text) return { ok: false, error: "sessionID-and-text-required" }
    await serviceRequest(service, `/api/session/${sessionID}/prompt`, "POST", { text })
    return { ok: true, sessionID }
  }
  if (action === "interrupt") {
    const sessionID = String(args.sessionID || "").trim()
    if (!sessionID) return { ok: false, error: "sessionID-required" }
    await serviceRequest(service, `/api/session/${sessionID}/interrupt`, "POST", {})
    return { ok: true, sessionID }
  }
  if (action === "wait") {
    const ids = Array.isArray(args.sessionIDs) ? args.sessionIDs.map(String).filter(Boolean) : []
    if (!ids.length) return { ok: false, error: "sessionIDs-required" }
    const timeoutMs = Math.min(120_000, Math.max(2_000, (Number(args.timeoutSeconds) || 30) * 1000))
    const deadline = Date.now() + timeoutMs
    let pending = new Set(ids)
    const statuses = {}
    while (Date.now() < deadline) {
      const payload = await serviceRequest(service, "/api/session?limit=100&order=desc")
      const list = Array.isArray(payload?.data) ? payload.data : []
      for (const id of [...pending]) {
        const session = list.find((item) => item.id === id)
        if (!session) {
          statuses[id] = { status: "missing" }
          pending.delete(id)
          continue
        }
        const busy = Number(session.time?.busy) || 0
        const idle = Number(session.time?.idle) || 0
        const working = busy > 0 && busy > idle
        if (!working) {
          statuses[id] = { status: "done", outcome: session.outcome || "succeeded", title: session.title || "" }
          pending.delete(id)
        } else {
          statuses[id] = { status: "working", title: session.title || "" }
        }
      }
      if (pending.size === 0) break
      await new Promise((resolve) => setTimeout(resolve, 2000))
    }
    for (const id of pending) statuses[id] = { status: "timeout" }
    const results = []
    for (const id of ids) {
      let lastText = ""
      try {
        const messages = await serviceRequest(service, `/api/session/${id}/message?limit=4&order=desc`)
        const list = Array.isArray(messages?.data) ? messages.data : []
        const assistant = list.find((message) => message.type === "assistant")
        if (assistant) {
          lastText = (assistant.content ?? [])
            .filter((part) => part.type === "text" && part.text)
            .map((part) => part.text)
            .join("\n")
            .slice(0, 1200)
        }
      } catch {
        /* no summary */
      }
      results.push({ sessionID: id, ...statuses[id], lastText })
    }
    return { ok: true, results }
  }
  return { ok: false, error: "unknown-action" }
}

export function localApi() {
  const autonomy = autonomyApi({ cliDetails, probeService, ensureService, serviceStatus })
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

      if (url === "/local/caps" && req.method === "GET") {
        const query = new URL(req.url || "/", "http://local").searchParams
        return json(res, 200, await capabilityReport({ force: query.get("refresh") === "1" }))
      }

      // Autonomy routes (memory, queue, artifacts, projects, doctor, Go direct, ACP...).
      const autonomyHandled = await autonomy(req, res, url)
      if (autonomyHandled !== false) return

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
        return json(
          res,
          200,
          searchMessages(String(query.get("q") || ""), limit, {
            role: query.get("role") || undefined,
            project: query.get("project") || undefined,
            sinceDays: query.get("sinceDays") || undefined,
          }),
        )
      }

      // ---- isolated copies for a run -----------------------------------
      // Two or three models working in one folder overwrite each other, so a
      // run gets one copy per session. The copy is never deleted implicitly.
      if (url === "/local/worktree" && req.method === "GET") {
        return json(res, 200, listIsolated())
      }

      if (url === "/local/worktree" && req.method === "POST") {
        try {
          const body = JSON.parse(await readBody(req))
          const directory = safeDirectory(body?.directory)
          if (!directory) return json(res, 400, { ok: false, error: "папка проекта не найдена" })
          return json(res, 200, { ok: true, run: await createIsolated({ directory }) })
        } catch (error) {
          return json(res, 500, { ok: false, error: String(error?.message || error) })
        }
      }

      if (url === "/local/worktree/changes" && req.method === "GET") {
        const query = new URL(req.url || "/", "http://local").searchParams
        return json(res, 200, await copyChanges(String(query.get("id") || "")))
      }

      if (url === "/local/worktree/apply" && req.method === "POST") {
        try {
          const body = JSON.parse(await readBody(req, 512 * 1024))
          return json(res, 200, await applyChanges(String(body?.id || ""), body?.paths))
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message || error) })
        }
      }

      if (url === "/local/worktree/remove" && req.method === "POST") {
        try {
          const body = JSON.parse(await readBody(req))
          return json(res, 200, await removeIsolated(String(body?.id || "")))
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message || error) })
        }
      }

      if (url === "/local/worktree/open" && req.method === "POST") {
        try {
          const body = JSON.parse(await readBody(req))
          return json(res, 200, await openIsolated(String(body?.id || "")))
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message || error) })
        }
      }

      if (url === "/local/worktree/sweep" && req.method === "POST") {
        let all = false
        try {
          all = Boolean(JSON.parse(await readBody(req))?.all)
        } catch {
          all = false
        }
        return json(res, 200, await sweepIsolated({ all }))
      }

      if (url === "/local/changelog" && req.method === "GET") {
        return json(res, 200, { versions: releaseNotes() })
      }

      if (url === "/local/update" && req.method === "GET") {
        const current = process.env.STUDIO_VERSION || "dev"
        // The environment wins (tests, power users), then the saved setting,
        // then the project's own GitHub releases — so the channel works out of
        // the box and publishing a release is the only step needed.
        const feed = effectiveFeed()
        if (!feed) {
          return json(res, 200, { configured: false, current, feed: "" })
        }
        try {
          const response = await fetch(feed, {
            headers: isGithubFeed(feed)
              ? { accept: "application/vnd.github+json", "user-agent": "opencode-studio" }
              : { accept: "application/json" },
            signal: AbortSignal.timeout(8000),
          })
          if (!response.ok) throw new Error(`feed HTTP ${response.status}`)
          const manifest = parseManifest(await response.json())
          return json(res, 200, {
            configured: true,
            current,
            latest: manifest.latest,
            available: isNewer(manifest.latest, current),
            url: manifest.url,
            notes: manifest.notes,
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
        const [gpu, ollama, available] = await Promise.all([gpuReadings(), ollamaReadings(), ollamaCatalogue()])
        return json(res, 200, { gpu, ollama: { ...ollama, available } })
      }

      if (url === "/local/speed" && req.method === "GET") {
        const query = new URL(req.url || "/", "http://local").searchParams
        return json(res, 200, await speedReport({ force: query.get("refresh") === "1" }))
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

      if (url === "/local/files" && req.method === "GET") {
        const query = new URL(req.url, "http://local").searchParams
        const cwd = safeDirectory(query.get("cwd"))
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        return json(res, 200, await listDirectory(cwd, query.get("path") || "."))
      }

      if (url === "/local/file" && req.method === "GET") {
        const query = new URL(req.url, "http://local").searchParams
        const cwd = safeDirectory(query.get("cwd"))
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        return json(res, 200, await readFile(cwd, query.get("path") || ""))
      }

      if (url === "/local/file/raw" && req.method === "GET") {
        const query = new URL(req.url, "http://local").searchParams
        const cwd = safeDirectory(query.get("cwd"))
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        const target = String(query.get("path") || "")
        const raw = await readFileRaw(cwd, target)
        if (!raw.ok) return json(res, 404, { ok: false, error: raw.error })
        const types = {
          ".pdf": "application/pdf",
          ".png": "image/png",
          ".jpg": "image/jpeg",
          ".jpeg": "image/jpeg",
          ".gif": "image/gif",
          ".webp": "image/webp",
          ".svg": "image/svg+xml",
          ".mp4": "video/mp4",
          ".webm": "video/webm",
          ".mp3": "audio/mpeg",
          ".wav": "audio/wav",
        }
        const type = types[path.extname(target).toLowerCase()] || "application/octet-stream"
        res.writeHead(200, {
          "content-type": type,
          "content-length": raw.buffer.length,
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        })
        res.end(raw.buffer)
        return
      }

      if (url === "/local/find" && req.method === "GET") {
        const query = new URL(req.url, "http://local").searchParams
        const cwd = safeDirectory(query.get("cwd"))
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        return json(res, 200, await findInProject(cwd, query.get("q") || ""))
      }

      if (url === "/local/schedule" && req.method === "GET") {
        return json(res, 200, { jobs: listJobs() })
      }

      if (url === "/local/schedule" && req.method === "POST") {
        try {
          const body = JSON.parse(await readBody(req))
          return json(res, 200, saveJob(body))
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message || error) })
        }
      }

      if (url === "/local/schedule/remove" && req.method === "POST") {
        try {
          const body = JSON.parse(await readBody(req))
          return json(res, 200, removeJob(String(body?.id || "")))
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message || error) })
        }
      }

      if (url === "/local/schedule/toggle" && req.method === "POST") {
        try {
          const body = JSON.parse(await readBody(req))
          return json(res, 200, toggleJob(String(body?.id || ""), Boolean(body?.enabled)))
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message || error) })
        }
      }

      if (url === "/local/schedule/run" && req.method === "POST") {
        try {
          const body = JSON.parse(await readBody(req))
          return json(res, 200, await runJob(String(body?.id || ""), { force: true }))
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message || error) })
        }
      }

      if (url === "/local/checks" && req.method === "GET") {
        const cwd = safeDirectory(new URL(req.url, "http://local").searchParams.get("cwd"))
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        return json(res, 200, detectChecks(cwd))
      }

      if (url === "/local/checks/run" && req.method === "POST") {
        try {
          const body = JSON.parse(await readBody(req))
          const cwd = safeDirectory(body?.cwd)
          if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
          return json(res, 200, await runCheck(cwd, String(body?.name || "")))
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message || error) })
        }
      }

      if (url === "/local/git/changes" && req.method === "GET") {
        const cwd = safeDirectory(new URL(req.url, "http://local").searchParams.get("cwd"))
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        return json(res, 200, await gitChanges(cwd))
      }

      if (url === "/local/git/draft" && req.method === "GET") {
        const query = new URL(req.url, "http://local").searchParams
        const cwd = safeDirectory(query.get("cwd"))
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        return json(res, 200, await gitDraft(cwd, query.get("kind") === "pr" ? "pr" : "commit"))
      }

      if (url === "/local/git/repos" && req.method === "GET") {
        const cwd = safeDirectory(new URL(req.url, "http://local").searchParams.get("cwd"))
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        return json(res, 200, { ok: true, repos: findGitRepos(cwd) })
      }

      if (url === "/local/git/commit" && req.method === "POST") {
        try {
          const body = JSON.parse(await readBody(req))
          const cwd = safeDirectory(body?.cwd)
          if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
          return json(res, 200, await gitCommit(cwd, body?.message))
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message || error) })
        }
      }

      if (url === "/local/git/restore" && req.method === "POST") {
        try {
          const body = JSON.parse(await readBody(req))
          const cwd = safeDirectory(body?.cwd)
          if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
          return json(res, 200, await gitRestoreFile(cwd, body?.path))
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message || error) })
        }
      }

      if (url === "/local/git/push" && req.method === "POST") {
        try {
          const body = JSON.parse(await readBody(req))
          const cwd = safeDirectory(body?.cwd)
          if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
          return json(res, 200, await gitPush(cwd))
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message || error) })
        }
      }

      if (url === "/local/github/status" && req.method === "GET") {
        const cwd = safeDirectory(new URL(req.url, "http://local").searchParams.get("cwd"))
        if (!cwd) return json(res, 400, { error: "bad-cwd" })
        return json(res, 200, await githubStatus(cwd))
      }

      if (url === "/local/github/overview" && req.method === "GET") {
        const cwd = safeDirectory(new URL(req.url, "http://local").searchParams.get("cwd"))
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        return json(res, 200, await githubOverview(cwd))
      }

      if (url === "/local/github/pulls" && req.method === "GET") {
        const cwd = safeDirectory(new URL(req.url, "http://local").searchParams.get("cwd"))
        if (!cwd) return json(res, 400, { error: "bad-cwd" })
        return json(res, 200, await githubPulls(cwd))
      }

      if (url === "/local/github/merge" && req.method === "POST") {
        let payload = {}
        try {
          payload = JSON.parse(await readBody(req))
        } catch {
          payload = {}
        }
        const cwd = safeDirectory(payload.cwd)
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        return json(res, 200, await githubMerge(cwd, payload.number, payload.method))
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

      if (url === "/local/orchestrator/command" && req.method === "POST") {
        try {
          const body = JSON.parse(await readBody(req))
          return json(res, 200, await orchestratorCommand(String(body?.action || ""), body?.args || {}))
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message || error) })
        }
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
