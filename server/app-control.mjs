import { execFile, spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { readService } from "./opencode-proxy.mjs"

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
