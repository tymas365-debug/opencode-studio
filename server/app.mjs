import fs from "node:fs"
import http from "node:http"
import path from "node:path"
import { randomBytes } from "node:crypto"
import { opencodeProxy } from "./opencode-proxy.mjs"
import { browserBridge, clearBridgeState, writeBridgeState } from "./browser-bridge.mjs"
import { localApi, ensureService } from "./app-control.mjs"
import { voiceApi } from "./voice.mjs"
import { startScheduler } from "./schedule.mjs"

export const MIME = {  ".html": "text/html; charset=utf-8",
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
/**
 * The notepad as a page of its own, for the "open in a separate window" button.
 * Same origin as the app, so it reads and writes the same local record; the
 * page is intentionally tiny and has no build step.
 */
const NOTE_HTML = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Блокнот — OpenCode Studio</title>
<style>
  :root { color-scheme: dark; }
  html, body { height: 100%; margin: 0; background: #0d0b13; color: #f5f3f9; }
  body { display: flex; flex-direction: column; font-family: "Cascadia Mono", Consolas, monospace; }
  textarea { flex: 1; width: 100%; box-sizing: border-box; resize: none; border: 0; outline: none;
             background: transparent; color: inherit; font: inherit; font-size: 12.5px; line-height: 1.65;
             padding: 12px 14px; }
  textarea::placeholder { color: #807a8d; }
  footer { display: flex; justify-content: space-between; gap: 8px; padding: 6px 12px;
           border-top: 1px solid rgba(255,255,255,0.09); font-size: 10.5px; letter-spacing: .08em;
           text-transform: uppercase; color: #807a8d; }
  footer .saved { color: #34d399; opacity: 0; transition: opacity .2s; }
  footer .saved.on { opacity: 1; }
</style>
</head>
<body>
<textarea id="text" spellcheck="false" aria-label="Текст заметки" placeholder="Здесь можно писать: ссылки, пути, что не забыть."></textarea>
<footer><span>блокнот · сохраняется само</span><span class="saved" id="saved">сохранено</span><span id="count">0</span></footer>
<script>
  var KEY = "ocstudio.note";
  var area = document.getElementById("text");
  var count = document.getElementById("count");
  var saved = document.getElementById("saved");
  function read() {
    try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { return {}; }
  }
  function paint() { count.textContent = area.value.length; }
  function save() {
    var state = read();
    state.text = area.value;
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
    saved.classList.add("on");
    setTimeout(function () { saved.classList.remove("on"); }, 900);
  }
  var initial = read();
  area.value = typeof initial.text === "string" ? initial.text : "";
  paint();
  area.addEventListener("input", function () { paint(); save(); });
  window.addEventListener("storage", function (event) {
    if (event.key !== KEY || !event.newValue) return;
    try {
      var next = JSON.parse(event.newValue);
      if (typeof next.text === "string" && next.text !== area.value) area.value = next.text;
      paint();
    } catch (e) {}
  });
  area.focus();
</script>
</body>
</html>`

export function createStudioServer({ root, host = "0.0.0.0", port = 5273 } = {}) {
  if (!root) throw new Error("createStudioServer needs a dist root")
  if (!fs.existsSync(path.join(root, "index.html"))) {
    throw new Error("dist/index.html not found — run `npm run build` first")
  }

  const bridge = opencodeProxy()
  const local = localApi()
  const voice = voiceApi()
  const browser = browserBridge()
  // Recurring tasks belong to the app, not to a window: one timer per process.
  const stopSchedule = startScheduler()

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
    if ((req.url || "/").split("?")[0] === "/note") {
      res.writeHead(200, {
        "content-type": MIME[".html"],
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      })
      res.end(NOTE_HTML)
      return
    }
    voice(req, res, () => {
      browser(req, res, () => {
        local(req, res, () => {
          bridge(req, res, () => serveStatic(req, res))
        })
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
          const actualUrl = `http://${host === "0.0.0.0" ? "localhost" : host}:${actual}`
          // The agent's plugin reads this file to find the window it may drive.
          try {
            writeBridgeState(actualUrl, token)
          } catch {
            /* a read-only data folder only disables agent control of the pane */
          }
          // Start the OpenCode background service headless as soon as Studio is
          // up: the app must work without the official desktop window running.
          if (process.env.STUDIO_AUTOSTART !== "0") {
            void ensureService()
              .then((result) => {
                if (result.started) console.log(`OpenCode service started (pid ${result.pid ?? "?"})`)
              })
              .catch(() => undefined)
          }
          resolve({ port: actual, url: actualUrl })
        })
      }),
    close: () => new Promise((resolve) => {
      stopSchedule()
      clearBridgeState()
      server.close(() => resolve())
    }),
  }
}
