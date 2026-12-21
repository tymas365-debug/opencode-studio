import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"

/**
 * Bridges the browser to the running OpenCode background service.
 *
 * The service writes its address and password to a registration file; this
 * middleware re-reads that file (throttled) so a restarted service is picked up
 * without restarting the app. The password never reaches the browser.
 */

const SERVICE_FILE = path.join(os.homedir(), ".local", "state", "opencode", "service.json")
const MOUNT = "/oc"

let cached = null
let cachedAt = 0

export function readService(force = false) {
  const now = Date.now()
  if (!force && cached && now - cachedAt < 2000) return cached
  cachedAt = now
  try {
    const raw = JSON.parse(fs.readFileSync(SERVICE_FILE, "utf8"))
    if (!raw?.url || !raw?.password) throw new Error("registration file is incomplete")
    cached = {
      url: String(raw.url).replace("0.0.0.0", "127.0.0.1"),
      password: String(raw.password),
      version: raw.version,
      pid: raw.pid,
    }
    return cached
  } catch {
    cached = null
    return null
  }
}

const DROP_REQUEST = new Set(["host", "connection", "keep-alive", "proxy-connection", "accept-encoding", "upgrade"])
const DROP_RESPONSE = new Set(["transfer-encoding", "connection", "keep-alive", "content-length"])

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" })
  res.end(JSON.stringify(body))
}

export function opencodeProxy() {
  return function handle(req, res, next) {
    const url = req.url || "/"
    if (url !== MOUNT && !url.startsWith(`${MOUNT}/`) && !url.startsWith(`${MOUNT}?`)) return next()

    // /oc/api/session -> /api/session
    const upstreamPath = url.slice(MOUNT.length) || "/api/info"
    const service = readService()
    if (!service) {
      return json(res, 503, {
        error: "opencode-offline",
        message: "Сервис OpenCode ещё не запущен. Studio поднимает его автоматически — подожди пару секунд и обнови.",
      })
    }

    let target
    try {
      target = new URL(service.url)
    } catch {
      return json(res, 503, { error: "opencode-offline", message: "Некорректный адрес сервиса OpenCode." })
    }

    const headers = {}
    for (const [key, value] of Object.entries(req.headers)) {
      if (value === undefined) continue
      if (DROP_REQUEST.has(key.toLowerCase())) continue
      headers[key] = value
    }
    headers.host = target.host
    headers.authorization = `Basic ${Buffer.from(`opencode:${service.password}`).toString("base64")}`

    const upstream = http.request(
      {
        hostname: target.hostname,
        port: target.port || 80,
        path: upstreamPath,
        method: req.method,
        headers,
      },
      (upstreamRes) => {
        const responseHeaders = {}
        let streaming = false
        for (const [key, value] of Object.entries(upstreamRes.headers)) {
          if (value === undefined) continue
          if (DROP_RESPONSE.has(key.toLowerCase())) continue
          if (key.toLowerCase() === "content-type" && String(value).includes("text/event-stream")) streaming = true
          responseHeaders[key] = value
        }
        if (streaming) {
          responseHeaders["cache-control"] = "no-cache, no-transform"
          responseHeaders["x-accel-buffering"] = "no"
        }
        res.writeHead(upstreamRes.statusCode || 502, responseHeaders)
        if (streaming) res.flushHeaders?.()
        upstreamRes.pipe(res)
        upstreamRes.on("error", () => res.end())
      },
    )

    upstream.on("error", (error) => {
      // A stale registration file is the usual cause; drop it so the next
      // request re-reads the file instead of hammering a dead port.
      cached = null
      cachedAt = 0
      if (!res.headersSent) {
        json(res, 503, {
          error: "opencode-offline",
          message: `Сервис OpenCode не отвечает (${error?.code || "error"}).`,
        })
      } else {
        res.end()
      }
    })

    req.pipe(upstream)
  }
}
