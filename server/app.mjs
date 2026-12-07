import fs from "node:fs"
import http from "node:http"
import path from "node:path"
import { randomBytes } from "node:crypto"
import { opencodeProxy } from "./opencode-proxy.mjs"
import { localApi } from "./app-control.mjs"
import { voiceApi } from "./voice.mjs"

export const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
}

/**
 * One HTTP server for the whole studio: voice routes, machine controls, the
 * OpenCode bridge and the built interface. Shared by the CLI entry point and
 * the Electron shell, so both serve exactly the same app.
 */
export function createStudioServer({ root, host = "0.0.0.0", port = 5273 } = {}) {
  if (!root) throw new Error("createStudioServer needs a dist root")
  if (!fs.existsSync(path.join(root, "index.html"))) {
    throw new Error("dist/index.html not found — run `npm run build` first")
  }

  const bridge = opencodeProxy()
  const local = localApi()
  const voice = voiceApi()

  // A per-run token stops other local processes and random web pages from driving
  // the bridge (browsers cannot read it because of the same-origin policy).
  const token = randomBytes(18).toString("hex")
  const injectToken = (html) => html.replace("<head>", `<head><meta name="studio-token" content="${token}">`)

  const guard = (req, res) => {
    const target = new URL(req.url || "/", "http://local")
    const protectedPath = target.pathname.startsWith("/local/") || target.pathname.startsWith("/oc/")
    if (!protectedPath) return true
    // <audio src> cannot send headers: generated WAV files stay tokenless, names are random.
    if (target.pathname.startsWith("/local/voice/audio/")) return true
    const provided = req.headers["x-studio-token"] || target.searchParams.get("token")
    if (provided === token) return true
    res.writeHead(401, { "content-type": "application/json; charset=utf-8" }).end(JSON.stringify({ error: "unauthorized" }))
    return false
  }

  const sendHtml = (res, html) => {
    res.writeHead(200, {
      "content-type": MIME[".html"],
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    })
    res.end(injectToken(html))
  }

  const serveStatic = (req, res) => {
    const url = decodeURIComponent((req.url || "/").split("?")[0])
    const filePath = path.join(root, url === "/" ? "index.html" : url)
    if (!filePath.startsWith(root)) {
      res.writeHead(403).end("Forbidden")
      return
    }
    fs.readFile(filePath, (error, data) => {
      if (error) {
        fs.readFile(path.join(root, "index.html"), (fallbackError, html) => {
          if (fallbackError) {
            res.writeHead(404).end("Not found")
            return
          }
          sendHtml(res, html.toString("utf8"))
        })
        return
      }
      if (path.extname(filePath) === ".html") {
        sendHtml(res, data.toString("utf8"))
        return
      }
      res.writeHead(200, {
        "content-type": MIME[path.extname(filePath)] || "application/octet-stream",
        "x-content-type-options": "nosniff",
      })
      res.end(data)
    })
  }

  const server = http.createServer((req, res) => {
    if (!guard(req, res)) return
    voice(req, res, () => {
      local(req, res, () => {
        bridge(req, res, () => serveStatic(req, res))
      })
    })
  })

  return {
    server,
    listen: () =>
      new Promise((resolve, reject) => {
        const onError = (error) => reject(error)
        server.once("error", onError)
        server.listen(port, host, () => {
          server.removeListener("error", onError)
          const address = server.address()
          const actual = typeof address === "object" && address ? address.port : port
          resolve({ port: actual, url: `http://${host === "0.0.0.0" ? "localhost" : host}:${actual}` })
        })
      }),
    close: () => new Promise((resolve) => server.close(() => resolve())),
  }
}
