import { execFile } from "node:child_process"
import { randomBytes } from "node:crypto"
import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import { readService } from "./opencode-proxy.mjs"
import { searchMessages } from "./search.mjs"
import { detectChecks, runCheck } from "./checks.mjs"
import { goChat, goModels, goUsage, publicGoConfig, readGoConfig, saveGoConfig } from "./go-direct.mjs"
import { listAcpAgents, promptAcp, startAcp, stopAcp } from "./acp.mjs"
import { browserPluginTarget, orchestratorPluginTarget, toolsPluginTarget } from "./browser-plugin.mjs"

/** Extra local features of Studio 1.7: the "autonomy" screen and small helpers. */

const dataDir = () =>
  process.env.STUDIO_DATA_DIR || path.join(process.env.APPDATA || os.homedir(), "OpenCode Studio")

const fileInData = (name) => path.join(dataDir(), name)

function readJson(name, fallback) {
  try {
    const value = JSON.parse(fs.readFileSync(fileInData(name), "utf8"))
    return value && typeof value === "object" ? value : fallback
  } catch {
    return fallback
  }
}

function writeJson(name, value) {
  fs.mkdirSync(dataDir(), { recursive: true })
  fs.writeFileSync(fileInData(name), JSON.stringify(value, null, 2), "utf8")
}

function readBody(req, limit = 1024 * 1024) {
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

function safeDir(value) {
  if (!value) return null
  try {
    const resolved = path.resolve(String(value))
    if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) return resolved
  } catch {
    /* not a folder */
  }
  return null
}

function inside(root, relative) {
  const base = path.resolve(root)
  const target = path.resolve(base, String(relative || "."))
  if (target !== base && !target.startsWith(base + path.sep)) return null
  return target
}

function exec(file, args, cwd, timeout = 20_000) {
  return new Promise((resolve) => {
    execFile(file, args, { cwd, timeout, windowsHide: true, maxBuffer: 2 * 1024 * 1024 }, (error, stdout, stderr) => {
      resolve({
        ok: !error,
        code: error?.code ?? 0,
        stdout: String(stdout || ""),
        stderr: String(stderr || ""),
      })
    })
  })
}

const newId = (prefix) => `${prefix}_${Date.now().toString(36)}_${randomBytes(3).toString("hex")}`

function auth(service) {
  return `Basic ${Buffer.from(`opencode:${service.password}`).toString("base64")}`
}

async function svc(service, route, options = {}) {
  const response = await fetch(`${service.url}${route}`, {
    method: options.method || "GET",
    headers: {
      authorization: auth(service),
      accept: "application/json",
      ...(options.body ? { "content-type": "application/json" } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(options.timeout || 15_000),
  })
  const text = await response.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }
  if (!response.ok) {
    const message = data?.message || data?.error || text.slice(0, 200) || `HTTP ${response.status}`
    throw new Error(`${response.status}: ${message}`)
  }
  return data
}

async function promptInNewSession(prompt, directory) {
  const service = readService(true)
  if (!service) return { ok: false, error: "opencode-offline" }
  try {
    const created = await svc(service, "/api/session", {
      method: "POST",
      body: directory ? { location: { directory } } : {},
    })
    const sessionID = created?.data?.id
    if (!sessionID) return { ok: false, error: "no-session" }
    await svc(service, `/api/session/${sessionID}/prompt`, { method: "POST", body: { text: prompt } })
    return { ok: true, sessionID }
  } catch (error) {
    return { ok: false, error: String(error?.message || error) }
  }
}

// ---- studio tool events (for the studio_ui OpenCode plugin) ---------------
const toolEvents = []
const toolAnswers = []
let toolCursor = 0

function pushToolEvent(event) {
  toolCursor += 1
  toolEvents.push({ cursor: toolCursor, at: Date.now(), ...event })
  if (toolEvents.length > 200) toolEvents.shift()
}

// ---- background trigger engine -------------------------------------------
let engineStarted = false

function statMtime(file) {
  try {
    return fs.statSync(file).mtimeMs
  } catch {
    return 0
  }
}

/** One pass over triggers. Exported so a test can exercise it without timers. */
export async function runTriggerPass(now = Date.now()) {
  const store = readJson("triggers.json", { items: [] })
  const items = Array.isArray(store.items) ? store.items : []
  let changed = false
  for (const trigger of items) {
    if (!trigger.enabled) continue
    const interval = Math.max(1, Number(trigger.everyMinutes) || 0) * 60_000
    let due = false
    if (trigger.kind === "interval" && interval > 0) {
      due = now - (Number(trigger.lastRunAt) || 0) >= interval
    } else if (trigger.kind === "once" && trigger.runAt) {
      due = now >= Number(trigger.runAt) && !trigger.lastRunAt
    } else if (trigger.kind === "file" && trigger.path) {
      const current = statMtime(trigger.path)
      if (trigger.lastMtime === undefined) {
        trigger.lastMtime = current
        changed = true
      } else if (current && current !== trigger.lastMtime) {
        trigger.lastMtime = current
        due = true
      }
    }
    if (!due) continue
    const result = await promptInNewSession(trigger.prompt, safeDir(trigger.directory) || undefined)
    trigger.lastRunAt = now
    trigger.lastResult = { at: now, ...result }
    trigger.runs = [{ at: now, ...result }, ...(Array.isArray(trigger.runs) ? trigger.runs : [])].slice(0, 10)
    if (trigger.kind === "once") trigger.enabled = false
    changed = true
  }
  if (changed) writeJson("triggers.json", { version: 1, items })
  return { ok: true, checked: items.length }
}

export function startAutonomyEngine() {
  if (engineStarted) return () => {}
  engineStarted = true
  const timer = setInterval(() => {
    if (!readService()) return
    void runTriggerPass().catch(() => undefined)
  }, 30_000)
  if (typeof timer.unref === "function") timer.unref()
  return () => {
    clearInterval(timer)
    engineStarted = false
  }
}

// ---- PR steward ----------------------------------------------------------
async function gitRepoInfo(cwd) {
  const remote = await exec("git", ["remote", "get-url", "origin"], cwd, 6000)
  if (!remote.ok) return null
  const url = remote.stdout.trim()
  const match = /github\.com[:/]([^/]+)\/([^/.]+)(?:\.git)?/i.exec(url)
  if (!match) return null
  return `${match[1]}/${match[2]}`
}

export function autonomyApi(ctx = {}) {
  const cliDetails = ctx.cliDetails || (() => ({ path: null, version: null }))

  return async function handle(req, res, url) {
    try {
      // ---- files: light editor save ------------------------------------
      if (url === "/local/file/save" && req.method === "POST") {
        const body = JSON.parse(await readBody(req, 3 * 1024 * 1024))
        const cwd = safeDir(body?.cwd)
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        const target = inside(cwd, body?.path)
        if (!target || target === path.resolve(cwd)) return json(res, 400, { ok: false, error: "bad-path" })
        const text = String(body?.text ?? "")
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.writeFileSync(target, text, "utf8")
        return json(res, 200, { ok: true, path: body.path, bytes: Buffer.byteLength(text, "utf8") })
      }

      if (url === "/local/media" && req.method === "POST") {
        const body = JSON.parse(await readBody(req, 12 * 1024 * 1024))
        const match = /^data:([a-z0-9.+/-]+);base64,(.+)$/i.exec(String(body?.dataUrl || ""))
        if (!match) return json(res, 400, { ok: false, error: "bad-data-url" })
        const buffer = Buffer.from(match[2], "base64")
        if (buffer.length > 8 * 1024 * 1024) return json(res, 413, { ok: false, error: "too-large" })
        const ext = /png/i.test(match[1]) ? ".png" : /jpe?g/i.test(match[1]) ? ".jpg" : /webp/i.test(match[1]) ? ".webp" : ".bin"
        const dir = path.join(dataDir(), "media")
        fs.mkdirSync(dir, { recursive: true })
        const file = path.join(dir, `${newId("media")}${ext}`)
        fs.writeFileSync(file, buffer)
        return json(res, 200, { ok: true, file, bytes: buffer.length, name: String(body?.name || path.basename(file)) })
      }

      // ---- artifacts ----------------------------------------------------
      if (url === "/local/artifacts" && req.method === "GET") {
        const store = readJson("artifacts.json", { items: [] })
        return json(res, 200, { ok: true, items: store.items ?? [] })
      }
      if (url === "/local/artifacts" && req.method === "POST") {
        const body = JSON.parse(await readBody(req, 3 * 1024 * 1024))
        let html = typeof body?.html === "string" ? body.html : ""
        const title = String(body?.title || "Artifact").trim().slice(0, 120) || "Artifact"
        let sourceUrl = typeof body?.url === "string" ? body.url : ""
        if (!html && sourceUrl) {
          if (!/^https?:\/\//i.test(sourceUrl)) return json(res, 400, { ok: false, error: "bad-url" })
          try {
            const response = await fetch(sourceUrl, { signal: AbortSignal.timeout(8000) })
            if (!response.ok) return json(res, 200, { ok: false, error: `HTTP ${response.status}` })
            html = (await response.text()).slice(0, 2 * 1024 * 1024)
          } catch (error) {
            return json(res, 200, { ok: false, error: String(error?.message || error) })
          }
        }
        if (!html.trim()) return json(res, 400, { ok: false, error: "html-or-url-required" })
        const id = newId("art")
        const dir = path.join(dataDir(), "artifacts")
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, `${id}.html`), html, "utf8")
        const store = readJson("artifacts.json", { items: [] })
        const item = { id, title, url: `http://127.0.0.1/artifacts/${id}.html`, sourceUrl, bytes: Buffer.byteLength(html, "utf8"), createdAt: Date.now() }
        const items = [item, ...(store.items ?? [])].slice(0, 100)
        writeJson("artifacts.json", { version: 1, items })
        return json(res, 200, { ok: true, item })
      }
      if (url.startsWith("/local/artifacts/view/") && req.method === "GET") {
        const id = decodeURIComponent(url.slice("/local/artifacts/view/".length)).replace(/[^a-z0-9_]/gi, "")
        const file = path.join(dataDir(), "artifacts", `${id}.html`)
        if (!fs.existsSync(file)) return json(res, 404, { ok: false, error: "not-found" })
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" })
        res.end(fs.readFileSync(file))
        return true
      }
      if (url === "/local/artifacts/remove" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        const id = String(body?.id || "")
        const store = readJson("artifacts.json", { items: [] })
        const next = (store.items ?? []).filter((item) => item.id !== id)
        writeJson("artifacts.json", { version: 1, items: next })
        try {
          fs.rmSync(path.join(dataDir(), "artifacts", `${id}.html`), { force: true })
        } catch {
          /* already gone */
        }
        return json(res, 200, { ok: true })
      }

      // ---- project memory + history search ------------------------------
      if (url === "/local/memory" && req.method === "GET") {
        const store = readJson("memory.json", { items: [] })
        return json(res, 200, { ok: true, items: store.items ?? [] })
      }
      if (url === "/local/memory" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        const text = String(body?.text || "").trim().slice(0, 4000)
        if (!text) return json(res, 400, { ok: false, error: "text-required" })
        const store = readJson("memory.json", { items: [] })
        const item = {
          id: newId("mem"),
          text,
          kind: ["decision", "pitfall", "fact", "rule"].includes(String(body?.kind)) ? String(body.kind) : "fact",
          project: String(body?.project || ""),
          createdAt: Date.now(),
        }
        const items = [item, ...(store.items ?? [])].slice(0, 500)
        writeJson("memory.json", { version: 1, items })
        const cwd = safeDir(body?.project)
        if (cwd && body?.writeSkill !== false) {
          try {
            const dir = path.join(cwd, ".opencode", "skills", "project-memory")
            fs.mkdirSync(dir, { recursive: true })
            const lines = items
              .filter((entry) => !entry.project || path.resolve(entry.project) === cwd)
              .map((entry) => `- [${entry.kind}] ${entry.text}`)
              .join("\n")
            fs.writeFileSync(
              path.join(dir, "SKILL.md"),
              `---\nname: project-memory\ndescription: Decisions, pitfalls and rules remembered in OpenCode Studio for this project.\n---\n\n# Project memory\n\n${lines}\n`,
              "utf8",
            )
          } catch {
            /* a read-only project is still remembered in Studio */
          }
        }
        return json(res, 200, { ok: true, item })
      }
      if (url === "/local/memory/remove" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        const store = readJson("memory.json", { items: [] })
        const next = (store.items ?? []).filter((item) => item.id !== String(body?.id || ""))
        writeJson("memory.json", { version: 1, items: next })
        return json(res, 200, { ok: true })
      }
      if (url === "/local/history/search" && req.method === "GET") {
        const query = new URL(req.url, "http://local").searchParams
        const q = String(query.get("q") || "").trim()
        if (!q) return json(res, 200, { ok: true, hits: [] })
        let hits = searchMessages(q, 12).data ?? []
        if (!hits.length) {
          const terms = q.split(/\s+/).filter((term) => term.length > 2).slice(0, 3)
          const byKey = new Map()
          for (const term of terms) {
            for (const hit of searchMessages(term, 8).data ?? []) {
              byKey.set(`${hit.sessionID}:${hit.messageID}`, hit)
            }
          }
          hits = [...byKey.values()]
        }
        return json(res, 200, { ok: true, hits })
      }

      // ---- projects -----------------------------------------------------
      if (url === "/local/projects" && req.method === "GET") {
        const store = readJson("projects.json", { profiles: [] })
        return json(res, 200, { ok: true, profiles: store.profiles ?? [] })
      }
      if (url === "/local/projects" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        const dir = safeDir(body?.path)
        if (!dir) return json(res, 400, { ok: false, error: "bad-path" })
        const store = readJson("projects.json", { profiles: [] })
        const existing = (store.profiles ?? []).find((item) => path.resolve(item.path).toLowerCase() === dir.toLowerCase())
        const scripts = body?.scripts && typeof body.scripts === "object" ? body.scripts : existing?.scripts ?? {}
        const profile = {
          path: dir,
          name: String(body?.name || existing?.name || path.basename(dir)).trim().slice(0, 80),
          scripts: {
            setup: String(scripts.setup || ""),
            run: String(scripts.run || ""),
            archive: String(scripts.archive || ""),
          },
          model: String(body?.model ?? existing?.model ?? ""),
          addedAt: existing?.addedAt ?? Date.now(),
        }
        const profiles = [profile, ...(store.profiles ?? []).filter((item) => item.path !== existing?.path)]
        writeJson("projects.json", { version: 1, profiles })
        return json(res, 200, { ok: true, profile, profiles })
      }
      if (url === "/local/projects/remove" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        const store = readJson("projects.json", { profiles: [] })
        const next = (store.profiles ?? []).filter((item) => item.path !== String(body?.path || ""))
        writeJson("projects.json", { version: 1, profiles: next })
        return json(res, 200, { ok: true, profiles: next })
      }
      if (url === "/local/projects/run" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        const dir = safeDir(body?.path)
        if (!dir) return json(res, 400, { ok: false, error: "bad-path" })
        const command = String(body?.command || "").trim()
        if (!command) return json(res, 400, { ok: false, error: "command-required" })
        const shellExe = process.platform === "win32" ? "powershell.exe" : "/bin/sh"
        const args = process.platform === "win32" ? ["-NoProfile", "-Command", command] : ["-c", command]
        const result = await exec(shellExe, args, dir, 120_000)
        return json(res, 200, { ok: result.ok, code: result.code, output: `${result.stdout}${result.stderr}`.slice(-8000) })
      }

      // ---- arena votes --------------------------------------------------
      if (url === "/local/arena" && req.method === "GET") {
        const store = readJson("arena.json", { models: {}, history: [] })
        const rows = Object.entries(store.models ?? {})
          .map(([key, value]) => ({ key, ...value }))
          .sort((a, b) => (b.wins ?? 0) - (a.wins ?? 0))
        return json(res, 200, { ok: true, rows, history: (store.history ?? []).slice(0, 30) })
      }
      if (url === "/local/arena/vote" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        const winner = String(body?.winner || "").trim()
        if (!winner) return json(res, 400, { ok: false, error: "winner-required" })
        const loser = String(body?.loser || "").trim()
        const losers = Array.isArray(body?.losers)
          ? body.losers.map((item) => String(item || "").trim()).filter((item) => item && item !== winner)
          : loser
            ? [loser]
            : []
        const store = readJson("arena.json", { models: {}, history: [] })
        const models = store.models ?? {}
        const bump = (key, field) => {
          const entry = models[key] ?? { wins: 0, losses: 0, runs: 0 }
          if (field === "win") {
            entry.wins = (entry.wins ?? 0) + 1
            entry.runs = (entry.runs ?? 0) + 1
          } else if (field === "loss") {
            entry.losses = (entry.losses ?? 0) + 1
            entry.runs = (entry.runs ?? 0) + 1
          } else {
            entry.runs = (entry.runs ?? 0) + 1
          }
          models[key] = entry
        }
        if (losers.length > 0) {
          bump(winner, "win")
          for (const loser of losers) bump(loser, "loss")
        } else {
          bump(winner, "run")
        }
        const history = [{ at: Date.now(), winner, loser: losers[0] || "" }, ...(store.history ?? [])].slice(0, 100)
        writeJson("arena.json", { version: 1, models, history })
        return json(res, 200, { ok: true, models, history })
      }

      // ---- triggers + night queue + brief -------------------------------
      if (url === "/local/triggers" && req.method === "GET") {
        const store = readJson("triggers.json", { items: [] })
        return json(res, 200, { ok: true, items: store.items ?? [] })
      }
      if (url === "/local/triggers" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        const prompt = String(body?.prompt || "").trim()
        if (!prompt) return json(res, 400, { ok: false, error: "prompt-required" })
        const kind = ["interval", "file", "once"].includes(String(body?.kind)) ? String(body.kind) : "interval"
        const filePath = String(body?.path || "").trim()
        if (kind === "file" && !filePath) return json(res, 400, { ok: false, error: "path-required" })
        const now = Date.now()
        const item = {
          id: String(body?.id || newId("trg")),
          title: String(body?.title || prompt.slice(0, 60)).trim(),
          kind,
          prompt,
          path: kind === "file" ? path.resolve(filePath) : undefined,
          lastMtime: kind === "file" ? statMtime(path.resolve(filePath)) : undefined,
          everyMinutes: Math.max(1, Math.round(Number(body?.everyMinutes) || 30)),
          runAt: kind === "once" ? Number(body?.runAt) || now + 60_000 : undefined,
          directory: String(body?.directory || "").trim() || "",
          enabled: body?.enabled === undefined ? true : Boolean(body.enabled),
          createdAt: now,
          lastRunAt: 0,
          lastResult: null,
          runs: [],
        }
        const store = readJson("triggers.json", { items: [] })
        const items = [item, ...(store.items ?? []).filter((entry) => entry.id !== item.id)]
        writeJson("triggers.json", { version: 1, items })
        return json(res, 200, { ok: true, item })
      }
      if (url === "/local/triggers/remove" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        const store = readJson("triggers.json", { items: [] })
        const next = (store.items ?? []).filter((entry) => entry.id !== String(body?.id || ""))
        writeJson("triggers.json", { version: 1, items: next })
        return json(res, 200, { ok: true })
      }
      if (url === "/local/triggers/toggle" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        const store = readJson("triggers.json", { items: [] })
        const item = (store.items ?? []).find((entry) => entry.id === String(body?.id || ""))
        if (!item) return json(res, 200, { ok: false, error: "unknown-trigger" })
        item.enabled = Boolean(body?.enabled)
        writeJson("triggers.json", { version: 1, items: store.items })
        return json(res, 200, { ok: true, item })
      }
      if (url === "/local/triggers/run" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        const store = readJson("triggers.json", { items: [] })
        const item = (store.items ?? []).find((entry) => entry.id === String(body?.id || ""))
        if (!item) return json(res, 200, { ok: false, error: "unknown-trigger" })
        const result = await promptInNewSession(item.prompt, safeDir(item.directory) || undefined)
        item.lastRunAt = Date.now()
        item.lastResult = { at: Date.now(), ...result }
        writeJson("triggers.json", { version: 1, items: store.items })
        return json(res, 200, result)
      }

      if (url === "/local/queue" && req.method === "GET") {
        const store = readJson("queue.json", { items: [] })
        return json(res, 200, { ok: true, items: store.items ?? [] })
      }
      if (url === "/local/queue" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        const prompt = String(body?.prompt || "").trim()
        if (!prompt) return json(res, 400, { ok: false, error: "prompt-required" })
        const store = readJson("queue.json", { items: [] })
        const item = {
          id: newId("q"),
          title: String(body?.title || prompt.slice(0, 60)).trim(),
          prompt,
          directory: String(body?.directory || "").trim(),
          status: "queued",
          createdAt: Date.now(),
        }
        writeJson("queue.json", { version: 1, items: [...(store.items ?? []), item] })
        return json(res, 200, { ok: true, item })
      }
      if (url === "/local/queue/remove" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        const store = readJson("queue.json", { items: [] })
        writeJson("queue.json", { version: 1, items: (store.items ?? []).filter((entry) => entry.id !== String(body?.id || "")) })
        return json(res, 200, { ok: true })
      }
      if (url === "/local/queue/clear" && req.method === "POST") {
        writeJson("queue.json", { version: 1, items: [] })
        return json(res, 200, { ok: true })
      }
      if (url === "/local/queue/run" && req.method === "POST") {
        const store = readJson("queue.json", { items: [] })
        const items = store.items ?? []
        const next = items.find((item) => item.status === "queued")
        if (!next) return json(res, 200, { ok: false, error: "queue-empty" })
        next.status = "running"
        next.startedAt = Date.now()
        writeJson("queue.json", { version: 1, items })
        const result = await promptInNewSession(next.prompt, safeDir(next.directory) || undefined)
        next.status = result.ok ? "done" : "failed"
        next.sessionID = result.sessionID ?? null
        next.error = result.ok ? undefined : result.error
        next.finishedAt = Date.now()
        writeJson("queue.json", { version: 1, items })
        return json(res, 200, result)
      }

      if (url === "/local/brief" && req.method === "GET") {
        const since = Date.now() - 24 * 60 * 60 * 1000
        const queue = readJson("queue.json", { items: [] }).items ?? []
        const triggers = readJson("triggers.json", { items: [] }).items ?? []
        const doneTasks = queue.filter((item) => item.finishedAt && item.finishedAt >= since)
        const fired = triggers.reduce((sum, item) => sum + (item.runs ?? []).filter((run) => run.at >= since).length, 0)
        const lines = []
        lines.push(`За сутки: задач в очереди выполнено ${doneTasks.filter((item) => item.status === "done").length}, с ошибкой ${doneTasks.filter((item) => item.status === "failed").length}.`)
        lines.push(`Событийных запусков: ${fired}. Ожидают в очереди: ${queue.filter((item) => item.status === "queued").length}.`)
        const service = readService(true)
        if (service) {
          try {
            const limits = await svc(service, "/api/experimental/usage/limits", { timeout: 2500 })
            const go = limits?.data?.go
            if (go) {
              lines.push(
                `Лимиты Go: 5ч — ${go.rolling?.percent ?? 0}%, неделя — ${go.weekly?.percent ?? 0}%, месяц — ${go.monthly?.percent ?? 0}%.`,
              )
            }
          } catch {
            /* service answered with an error: the brief still works */
          }
        } else {
          lines.push("Сервис OpenCode сейчас не запущен — отчёт собран по локальным данным.")
        }
        return json(res, 200, { ok: true, generatedAt: Date.now(), lines })
      }

      // ---- spec + readiness + drift -------------------------------------
      if (url === "/local/spec" && req.method === "GET") {
        const cwd = safeDir(new URL(req.url, "http://local").searchParams.get("cwd"))
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        const store = readJson("specs.json", { byProject: {} })
        const spec = store.byProject?.[cwd] ?? { goal: "", items: [] }
        return json(res, 200, { ok: true, spec })
      }
      if (url === "/local/spec" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        const cwd = safeDir(body?.cwd)
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        const store = readJson("specs.json", { byProject: {} })
        const items = Array.isArray(body?.items)
          ? body.items
              .map((item) => String(item?.text ?? item ?? "").trim())
              .filter(Boolean)
              .slice(0, 100)
              .map((text, index) => ({
                id: `item_${index + 1}`,
                text,
                done: Boolean(body?.items?.[index]?.done),
              }))
          : store.byProject?.[cwd]?.items ?? []
        const spec = { goal: String(body?.goal ?? store.byProject?.[cwd]?.goal ?? "").slice(0, 2000), items, updatedAt: Date.now() }
        writeJson("specs.json", { version: 1, byProject: { ...(store.byProject ?? {}), [cwd]: spec } })
        return json(res, 200, { ok: true, spec })
      }
      if (url === "/local/spec/check" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        const cwd = safeDir(body?.cwd)
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        const found = detectChecks(cwd)
        const checks = found.checks ?? []
        if (!checks.length) return json(res, 200, { ok: false, error: "no-checks" })
        const preferred =
          checks.find((item) => String(item.name).toLowerCase() === String(body?.name || "").toLowerCase()) ||
          checks.find((item) => /test/i.test(item.name)) ||
          checks[0]
        const result = await runCheck(cwd, preferred.name)
        return json(res, 200, { ok: Boolean(result.ok), check: preferred.name, result, checks: checks.map((item) => item.name) })
      }
      if (url === "/local/spec/drift" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        const cwd = safeDir(body?.cwd)
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        const findings = []
        const read = (name) => {
          try {
            return fs.readFileSync(path.join(cwd, name), "utf8")
          } catch {
            return ""
          }
        }
        let version = ""
        try {
          version = String(JSON.parse(read("package.json")).version || "")
        } catch {
          version = ""
        }
        const notes = read("RELEASE-NOTES.md")
        const readme = read("README.md")
        if (!version) findings.push({ level: "warning", text: "package.json не найден или без версии" })
        if (version && notes && !notes.includes(version)) {
          findings.push({ level: "warning", text: `В RELEASE-NOTES.md нет версии ${version}` })
        }
        const mentioned = /v(\d+\.\d+\.\d+)/.exec(readme)
        if (version && mentioned && mentioned[1] !== version) {
          findings.push({ level: "info", text: `README указывает версию v${mentioned[1]}, а package.json — ${version}` })
        }
        if (version && !notes) findings.push({ level: "info", text: "RELEASE-NOTES.md отсутствует" })
        return json(res, 200, { ok: true, version, findings })
      }

      // ---- GitHub issues + PR steward -----------------------------------
      if (url === "/local/issues" && req.method === "GET") {
        const cwd = safeDir(new URL(req.url, "http://local").searchParams.get("cwd"))
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        const result = await exec(
          "gh",
          ["issue", "list", "--json", "number,title,body,url,labels,state", "--limit", "30"],
          cwd,
          25_000,
        )
        if (!result.ok) return json(res, 200, { ok: false, error: (result.stderr || result.stdout || "gh failed").trim().slice(0, 300) })
        try {
          const issues = JSON.parse(result.stdout || "[]")
          return json(res, 200, { ok: true, issues: Array.isArray(issues) ? issues : [] })
        } catch {
          return json(res, 200, { ok: false, error: "bad gh output" })
        }
      }
      if (url === "/local/github/pr-feedback" && req.method === "GET") {
        const query = new URL(req.url, "http://local").searchParams
        const cwd = safeDir(query.get("cwd"))
        const number = Number(query.get("number"))
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        if (!Number.isInteger(number) || number <= 0) return json(res, 400, { ok: false, error: "pr-number-required" })
        const repo = await gitRepoInfo(cwd)
        if (!repo) return json(res, 200, { ok: false, error: "not a github repository" })
        const items = []
        const view = await exec("gh", ["pr", "view", String(number), "--json", "title,comments,reviews,reviewDecision,mergeable,url"], cwd, 25_000)
        if (!view.ok) return json(res, 200, { ok: false, error: (view.stderr || "gh pr view failed").trim().slice(0, 300) })
        try {
          const data = JSON.parse(view.stdout || "{}")
          for (const entry of data.comments ?? []) {
            items.push({ kind: "comment", author: entry.author?.login || "someone", body: String(entry.body || "").slice(0, 4000) })
          }
          for (const review of data.reviews ?? []) {
            if (review.body) items.push({ kind: "review", author: review.author?.login || "someone", state: review.state, body: String(review.body).slice(0, 4000) })
          }
          const inline = await exec(
            "gh",
            ["api", `repos/${repo}/pulls/${number}/comments`, "--jq", '.[] | {author: .user.login, path: .path, line: .line, body: .body}'],
            cwd,
            25_000,
          )
          if (inline.ok && inline.stdout.trim()) {
            try {
              const parsed = JSON.parse(`[${inline.stdout.trim().split(/\r?\n/).join(",")}]`)
              for (const entry of parsed) items.push({ kind: "inline", author: entry.author, path: entry.path, line: entry.line, body: String(entry.body || "").slice(0, 4000) })
            } catch {
              /* ignore malformed inline comments */
            }
          }
          return json(res, 200, { ok: true, number, title: data.title, url: data.url, reviewDecision: data.reviewDecision, mergeable: data.mergeable, items })
        } catch {
          return json(res, 200, { ok: false, error: "could not read PR" })
        }
      }
      if (url === "/local/github/rebase" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        const cwd = safeDir(body?.cwd)
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        const fetch = await exec("git", ["fetch", "--all"], cwd, 60_000)
        if (!fetch.ok) return json(res, 200, { ok: false, error: (fetch.stderr || fetch.stdout || "git fetch failed").trim().slice(0, 400) })
        const target = String(body?.onto || "").trim()
        const rebase = await exec("git", target ? ["rebase", target] : ["rebase", "@{u}"], cwd, 90_000)
        return json(res, 200, { ok: rebase.ok, output: `${rebase.stdout}${rebase.stderr}`.slice(0, 4000) })
      }
      if (url === "/local/github/changelog" && req.method === "GET") {
        const cwd = safeDir(new URL(req.url, "http://local").searchParams.get("cwd"))
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        const tag = await exec("git", ["describe", "--tags", "--abbrev=0"], cwd, 6000)
        const range = tag.ok && tag.stdout.trim() ? `${tag.stdout.trim()}..HEAD` : "HEAD"
        const args = tag.ok && tag.stdout.trim() ? ["log", range, "--pretty=format:- %s"] : ["log", "-30", "--pretty=format:- %s"]
        const log = await exec("git", args, cwd, 15_000)
        if (!log.ok) return json(res, 200, { ok: false, error: (log.stderr || "git log failed").trim().slice(0, 300) })
        return json(res, 200, { ok: true, fromTag: tag.ok ? tag.stdout.trim() : null, text: log.stdout.trim() })
      }

      // ---- doctor + warm-up ---------------------------------------------
      if (url === "/local/doctor" && req.method === "GET") {
        const checks = []
        const service = readService(true)
        const healthy = ctx.probeService ? await ctx.probeService(1500) : Boolean(service)
        const cli = cliDetails()
        checks.push({
          id: "service",
          label: "Сервис OpenCode",
          ok: healthy,
          detail: healthy ? `отвечает${service?.version ? `, v${service.version}` : ""}` : "не запущен или не отвечает",
          hint: "Нажми «Запустить сервис» в настройках или «Прогреть».",
        })
        checks.push({
          id: "cli",
          label: "Движок OpenCode (CLI)",
          ok: Boolean(cli.path),
          detail: cli.path ? `${cli.version ? `v${cli.version} · ` : ""}${cli.source || ""}` : "не найден",
          hint: "Встроенный движок лежит в resources/opencode; иначе установи OpenCode.",
        })
        if (healthy && service) {
          const probe = async (route, options) => {
            try {
              return await svc(service, route, { ...options, timeout: 6000 })
            } catch (error) {
              return { __error: String(error?.message || error) }
            }
          }
          const [mcp, plugins, voice, search] = await Promise.all([
            probe("/api/mcp"),
            probe("/api/plugin"),
            probe("/api/experimental/voice/models"),
            probe("/api/websearch/provider"),
          ])
          checks.push({
            id: "mcp",
            label: "MCP-серверы",
            ok: !mcp?.__error,
            detail: mcp?.__error || `${Array.isArray(mcp?.data) ? mcp.data.length : 0} серверов`,
            hint: "Проверь раздел «Скиллы» → MCP.",
          })
          checks.push({
            id: "plugins",
            label: "Плагины",
            ok: !plugins?.__error,
            detail: plugins?.__error || `${Array.isArray(plugins?.data) ? plugins.data.length : 0} подключено`,
          })
          checks.push({
            id: "voice",
            label: "Голосовые модели",
            ok: !voice?.__error,
            detail: voice?.__error || `${Array.isArray(voice?.data) ? voice.data.length : 0} доступно`,
          })
          checks.push({
            id: "websearch",
            label: "Веб-поиск",
            ok: !search?.__error,
            detail: search?.__error || `${Array.isArray(search?.data) ? search.data.length : 0} провайдеров`,
          })
        }
        const ghAuth = await exec("gh", ["auth", "status"], os.homedir(), 10_000)
        checks.push({
          id: "github",
          label: "GitHub CLI",
          ok: ghAuth.ok,
          detail: ghAuth.ok ? "вход выполнен" : (ghAuth.stderr || ghAuth.stdout || "gh не авторизован").trim().slice(0, 120),
          hint: "Выполни gh auth login в терминале.",
        })
        const pluginsInstalled = [browserPluginTarget(), orchestratorPluginTarget(), toolsPluginTarget()].filter((file) =>
          fs.existsSync(file),
        ).length
        checks.push({ id: "studio-plugins", label: "Плагины Студии", ok: pluginsInstalled === 3, detail: `${pluginsInstalled}/3 на месте` })
        return json(res, 200, { ok: checks.every((item) => item.ok), checks, checkedAt: Date.now() })
      }
      if (url === "/local/warm" && req.method === "POST") {
        const started = Date.now()
        const ensured = ctx.ensureService ? await ctx.ensureService() : { started: false, reason: "no-ensure" }
        const service = readService(true)
        const timings = []
        if (service) {
          for (const route of ["/api/info", "/api/model", "/api/agent", "/api/mcp", "/api/plugin", "/api/skill"]) {
            const at = Date.now()
            try {
              await svc(service, route, { timeout: 8000 })
              timings.push({ route, ms: Date.now() - at, ok: true })
            } catch (error) {
              timings.push({ route, ms: Date.now() - at, ok: false, error: String(error?.message || error) })
            }
          }
        }
        return json(res, 200, { ok: Boolean(service), ensured, timings, ms: Date.now() - started })
      }

      // ---- library: agents, commands, skills + credentials/plugins ------
      if (url === "/local/library" && req.method === "GET") {
        const cwd = safeDir(new URL(req.url, "http://local").searchParams.get("cwd"))
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        const items = []
        const scan = (kind, dir, nested) => {
          try {
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
              if (nested) {
                if (!entry.isDirectory()) continue
                const file = path.join(dir, entry.name, "SKILL.md")
                if (fs.existsSync(file)) items.push({ kind, name: entry.name, path: `.opencode/skills/${entry.name}/SKILL.md` })
              } else if (entry.isFile() && entry.name.endsWith(".md")) {
                items.push({ kind, name: entry.name.replace(/\.md$/i, ""), path: `.opencode/commands/${entry.name}` })
              }
            }
          } catch {
            /* folder does not exist yet */
          }
        }
        scan("command", path.join(cwd, ".opencode", "commands"), false)
        // agents live in a separate folder; scan again with the right kind label
        const agentsDir = path.join(cwd, ".opencode", "agents")
        try {
          for (const entry of fs.readdirSync(agentsDir, { withFileTypes: true })) {
            if (entry.isFile() && entry.name.endsWith(".md")) {
              items.push({ kind: "agent", name: entry.name.replace(/\.md$/i, ""), path: `.opencode/agents/${entry.name}` })
            }
          }
        } catch {
          /* none yet */
        }
        scan("skill", path.join(cwd, ".opencode", "skills"), true)
        return json(res, 200, { ok: true, items })
      }
      if (url === "/local/library/save" && req.method === "POST") {
        const body = JSON.parse(await readBody(req, 256 * 1024))
        const cwd = safeDir(body?.cwd)
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        const kind = ["agent", "command", "skill"].includes(String(body?.kind)) ? String(body.kind) : ""
        const name = String(body?.name || "").trim()
        if (!kind) return json(res, 400, { ok: false, error: "bad-kind" })
        if (!/^[a-z0-9][a-z0-9_-]{0,40}$/i.test(name)) return json(res, 400, { ok: false, error: "bad-name" })
        const description = String(body?.description || "").replace(/\r?\n/g, " ").trim().slice(0, 300)
        const text = String(body?.text || body?.template || body?.prompt || "").trim().slice(0, 50_000)
        if (!text) return json(res, 400, { ok: false, error: "text-required" })
        let file
        let content
        if (kind === "skill") {
          file = path.join(cwd, ".opencode", "skills", name, "SKILL.md")
          content = `---\nname: ${name}\ndescription: ${description || name}\n---\n\n${text}\n`
        } else if (kind === "agent") {
          file = path.join(cwd, ".opencode", "agents", `${name}.md`)
          const model = String(body?.model || "").trim()
          content = `---\ndescription: ${description || name}\nmode: subagent\n${model ? `model: ${model}\n` : ""}---\n\n${text}\n`
        } else {
          file = path.join(cwd, ".opencode", "commands", `${name}.md`)
          content = `---\ndescription: ${description || name}\n---\n\n${text}\n`
        }
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, content, "utf8")
        return json(res, 200, { ok: true, kind, name, path: path.relative(cwd, file).replace(/\\/g, "/") })
      }
      if (url === "/local/library/remove" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        const cwd = safeDir(body?.cwd)
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        const kind = String(body?.kind || "")
        const name = String(body?.name || "")
        if (!/^[a-z0-9][a-z0-9_-]{0,40}$/i.test(name)) return json(res, 400, { ok: false, error: "bad-name" })
        const base = path.join(cwd, ".opencode", kind === "skill" ? "skills" : kind === "agent" ? "agents" : "commands")
        const target = kind === "skill" ? path.join(base, name) : path.join(base, `${name}.md`)
        if (!inside(cwd, target)) return json(res, 400, { ok: false, error: "bad-path" })
        fs.rmSync(target, { recursive: true, force: true })
        return json(res, 200, { ok: true })
      }
      if (url === "/local/library/import-skill" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        const cwd = safeDir(body?.cwd)
        if (!cwd) return json(res, 400, { ok: false, error: "bad-cwd" })
        const address = String(body?.url || "").trim()
        if (!/^https?:\/\//i.test(address)) return json(res, 400, { ok: false, error: "bad-url" })
        let raw
        try {
          const response = await fetch(address, { signal: AbortSignal.timeout(15_000) })
          if (!response.ok) return json(res, 200, { ok: false, error: `HTTP ${response.status}` })
          raw = (await response.text()).slice(0, 200_000)
        } catch (error) {
          return json(res, 200, { ok: false, error: String(error?.message || error) })
        }
        let name = String(body?.name || "").trim()
        if (!name) {
          try {
            const url = new URL(address)
            const parts = url.pathname.split("/").filter(Boolean)
            name = parts[parts.length - 1]?.replace(/\.md$/i, "") || "imported-skill"
          } catch {
            name = "imported-skill"
          }
        }
        name = name.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "imported-skill"
        const content = /^---\s*\n/.test(raw) ? raw : `---\nname: ${name}\ndescription: Imported from ${address}\n---\n\n${raw}\n`
        const dir = path.join(cwd, ".opencode", "skills", name)
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, "SKILL.md"), content, "utf8")
        return json(res, 200, { ok: true, kind: "skill", name, path: `.opencode/skills/${name}/SKILL.md` })
      }
      if (url === "/local/credentials" && req.method === "GET") {
        const service = readService(true)
        if (!service) return json(res, 200, { ok: false, error: "opencode-offline", credentials: [] })
        try {
          const data = await svc(service, "/api/credential", { timeout: 8000 })
          const list = Array.isArray(data?.data) ? data.data : []
          return json(res, 200, { ok: true, credentials: list.map((item) => ({ id: item.id, integrationID: item.integrationID ?? item.providerID ?? null, label: item.label ?? item.name ?? null, active: Boolean(item.active) })) })
        } catch (error) {
          return json(res, 200, { ok: false, error: String(error?.message || error), credentials: [] })
        }
      }
      if (url === "/local/plugins/check" && req.method === "POST") {
        const service = readService(true)
        if (!service) return json(res, 200, { ok: false, error: "opencode-offline" })
        try {
          const data = await svc(service, "/api/plugin/check", { method: "POST", body: { target: null }, timeout: 30_000 })
          return json(res, 200, { ok: true, plugins: data?.data ?? [] })
        } catch (error) {
          return json(res, 200, { ok: false, error: String(error?.message || error) })
        }
      }
      if (url === "/local/plugins/update" && req.method === "POST") {
        const service = readService(true)
        if (!service) return json(res, 200, { ok: false, error: "opencode-offline" })
        try {
          const body = JSON.parse(await readBody(req))
          await svc(service, "/api/plugin/update", { method: "POST", body: { target: body?.target ?? null }, timeout: 60_000 })
          return json(res, 200, { ok: true })
        } catch (error) {
          return json(res, 200, { ok: false, error: String(error?.message || error) })
        }
      }

      // ---- phone / PWA settings ----------------------------------------
      if (url === "/local/phone" && req.method === "GET") {
        const store = readJson("phone.json", { notify: false, levels: {} })
        return json(res, 200, { ok: true, ...store})
      }
      if (url === "/local/phone" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        const store = readJson("phone.json", { notify: false, levels: {} })
        const next = {
          notify: body?.notify === undefined ? Boolean(store.notify) : Boolean(body.notify),
          levels: body?.levels && typeof body.levels === "object" ? body.levels : store.levels ?? {},
        }
        writeJson("phone.json", { version: 1, ...next })
        return json(res, 200, { ok: true, ...next })
      }

      // ---- preview helper: local dev servers ---------------------------
      if (url === "/local/preview/ports" && req.method === "GET") {
        const ports = [3000, 4173, 4321, 5173, 5174, 5500, 8000, 8080, 1420]
        const found = []
        await Promise.all(
          ports.map(
            (port) =>
              new Promise((resolve) => {
                const request = http.get({ host: "127.0.0.1", port, path: "/", timeout: 350 }, (response) => {
                  response.resume()
                  found.push({ port, url: `http://127.0.0.1:${port}/`, status: response.statusCode || 0 })
                  resolve()
                })
                request.on("timeout", () => {
                  request.destroy()
                  resolve()
                })
                request.on("error", () => resolve())
              }),
          ),
        )
        found.sort((a, b) => a.port - b.port)
        return json(res, 200, { ok: true, found })
      }

      // ---- studio tool events (client-mcp style) ------------------------
      if (url === "/local/studio-tools/events" && req.method === "GET") {
        const raw = new URL(req.url, "http://local").searchParams.get("since")
        // A page that has just opened starts from "now": past events belong to
        // the window that was open when they happened, not to a fresh tab.
        const startFresh = raw === null || raw === "" || Number(raw) < 0
        const since = startFresh ? toolCursor : Number(raw) || 0
        return json(res, 200, {
          ok: true,
          cursor: toolCursor,
          events: startFresh ? [] : toolEvents.filter((event) => event.cursor > since),
        })
      }
      if (url === "/local/studio-tools/event" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        const type = String(body?.type || "")
        if (!["open_preview", "note", "ask"].includes(type)) return json(res, 400, { ok: false, error: "bad-type" })
        pushToolEvent({
          type,
          ...(type === "open_preview" ? { url: String(body?.url || "").slice(0, 2000) } : {}),
          ...(type === "note" ? { text: String(body?.text || "").slice(0, 8000) } : {}),
          ...(type === "ask" ? { question: String(body?.question || "").slice(0, 1000) } : {}),
        })
        return json(res, 200, { ok: true })
      }
      if (url === "/local/studio-tools/answer" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        toolAnswers.push({ at: Date.now(), answer: String(body?.answer || "").slice(0, 2000) })
        if (toolAnswers.length > 100) toolAnswers.shift()
        return json(res, 200, { ok: true })
      }
      if (url === "/local/studio-tools/answers" && req.method === "GET") {
        return json(res, 200, { ok: true, answers: toolAnswers.slice(-20) })
      }

      // ---- direct Go API mode ------------------------------------------
      if (url === "/local/go/status" && req.method === "GET") {
        return json(res, 200, { ok: true, ...publicGoConfig(readGoConfig()) })
      }
      if (url === "/local/go/config" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        return json(res, 200, saveGoConfig(body))
      }
      if (url === "/local/go/usage" && req.method === "GET") {
        return json(res, 200, await goUsage())
      }
      if (url === "/local/go/models" && req.method === "GET") {
        return json(res, 200, await goModels())
      }
      if (url === "/local/go/chat" && req.method === "POST") {
        const body = JSON.parse(await readBody(req, 4 * 1024 * 1024))
        return json(res, 200, await goChat(body))
      }

      // ---- ACP center ---------------------------------------------------
      if (url === "/local/acp/agents" && req.method === "GET") {
        return json(res, 200, { ok: true, agents: listAcpAgents(cliDetails().path) })
      }
      if (url === "/local/acp/start" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        return json(res, 200, await startAcp({ command: body?.command, args: body?.args, cwd: body?.cwd }))
      }
      if (url === "/local/acp/prompt" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        return json(res, 200, await promptAcp({ id: body?.id, text: body?.text, timeout: body?.timeout }))
      }
      if (url === "/local/acp/stop" && req.method === "POST") {
        const body = JSON.parse(await readBody(req))
        return json(res, 200, stopAcp(body?.id))
      }

      return false
    } catch (error) {
      json(res, 500, { ok: false, error: String(error?.message || error) })
      return true
    }
  }
}
