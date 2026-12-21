import { randomUUID } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

/**
 * Bridge between an agent and the browser pane of the window.
 *
 * The page lives in a sandboxed <webview> inside the renderer, which is the only
 * place allowed to touch it. The agent's plugin (server/opencode-plugin) talks to
 * this module over localhost; the module forwards each command over a server-sent
 * events stream to the window and waits for the page's answer.
 */

const MAX_RESULT = 4 * 1024 * 1024
const DEFAULT_TIMEOUT = 25_000

export function studioDataDir() {
  return process.env.STUDIO_DATA_DIR || path.join(process.env.APPDATA || os.homedir(), "OpenCode Studio")
}

export function bridgeStateFile() {
  return path.join(studioDataDir(), "browser-bridge.json")
}

/** Written at startup so the agent's plugin learns the port and the run's token. */
export function writeBridgeState(url, token) {
  const target = bridgeStateFile()
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const temporary = `${target}.${process.pid}.tmp`
  fs.writeFileSync(
    temporary,
    JSON.stringify({ url, token, app: "opencode-studio", updated: Date.now() }),
    { encoding: "utf8", mode: 0o600 },
  )
  fs.renameSync(temporary, target)
}

export function clearBridgeState() {
  try {
    fs.rmSync(bridgeStateFile(), { force: true })
  } catch {
    /* a leftover file only makes the plugin report the app as closed */
  }
}

function readBody(req, limit = MAX_RESULT) {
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

export function browserBridge() {
  /** Windows currently listening for commands; the newest one gets them. */
  const clients = new Set()
  const pending = new Map()
  let sequence = 0

  const newest = () => {
    let last = null
    for (const client of clients) last = client
    return last
  }

  const send = (client, event, data) => {
    try {
      client.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    } catch {
      /* the window went away; its close handler cleans up */
    }
  }

  const settle = (id, ok, result, error) => {
    const item = pending.get(id)
    if (!item) return
    pending.delete(id)
    clearTimeout(item.timer)
    if (ok) item.resolve(result)
    else item.reject(new Error(error || "the page refused the command"))
  }

  return async function handleBrowserBridge(req, res, next) {
    const url = (req.url || "").split("?")[0]
    if (!url.startsWith("/local/browser/")) return next()

    if (url === "/local/browser/events" && req.method === "GET") {
      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no",
      })
      res.flushHeaders?.()
      const client = { id: randomUUID(), res, at: Date.now(), ping: null }
      clients.add(client)
      res.write("retry: 2000\n\n")
      send(client, "hello", { id: client.id })
      client.ping = setInterval(() => {
        try {
          res.write(": ping\n\n")
        } catch {
          /* cleaned up below */
        }
      }, 20_000)
      const drop = () => {
        clearInterval(client.ping)
        clients.delete(client)
      }
      req.on("close", drop)
      res.on("error", drop)
      return
    }

    if (url === "/local/browser/result" && req.method === "POST") {
      let body
      try {
        body = JSON.parse(await readBody(req))
      } catch {
        return json(res, 400, { error: "bad-json" })
      }
      const id = String(body.id ?? "")
      if (!id) return json(res, 400, { error: "missing-id" })
      settle(id, body.ok !== false, body.result, body.error)
      return json(res, 200, { ok: true })
    }

    if (url === "/local/browser/status" && req.method === "GET") {
      return json(res, 200, { connected: clients.size > 0, windows: clients.size, pending: pending.size })
    }

    if (url === "/local/browser/command" && req.method === "POST") {
      let body
      try {
        body = JSON.parse(await readBody(req, 256 * 1024))
      } catch {
        return json(res, 400, { error: "bad-json" })
      }
      const action = String(body.action || "").trim()
      if (!action) return json(res, 400, { error: "missing-action" })
      const client = newest()
      if (!client) {
        return json(res, 503, {
          error: "pane-offline",
          message: "The OpenCode Studio window is closed. Open the app and leave the browser pane available, then retry.",
        })
      }

      const timeout = Math.min(60_000, Math.max(2_000, Number(body.timeoutMs) || DEFAULT_TIMEOUT))
      const id = `cmd-${++sequence}-${randomUUID().slice(0, 8)}`
      const answer = new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id)
          reject(Object.assign(new Error("the page did not answer in time"), { code: "timeout" }))
        }, timeout)
        pending.set(id, { resolve, reject, timer })
      })

      send(client, "command", { id, action, args: body.args ?? {} })

      try {
        const result = await answer
        return json(res, 200, { ok: true, result })
      } catch (error) {
        const code = error?.code === "timeout" ? 504 : 500
        return json(res, code, { error: error?.code || "pane-error", message: error?.message || String(error) })
      }
    }

    return json(res, 404, { error: "unknown-browser-route" })
  }
}
