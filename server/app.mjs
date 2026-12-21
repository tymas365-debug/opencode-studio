import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import { randomBytes } from "node:crypto"
import { opencodeProxy } from "./opencode-proxy.mjs"
import { browserBridge, clearBridgeState, writeBridgeState } from "./browser-bridge.mjs"
import { localApi, ensureService } from "./app-control.mjs"
import { voiceApi } from "./voice.mjs"
import { startScheduler } from "./schedule.mjs"
import { startAutonomyEngine } from "./autonomy.mjs"
import { readSettings, writeSettings } from "./settings.mjs"

export const MIME = {  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".webmanifest": "application/manifest+json",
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

// The quick-task window opened by Ctrl+Alt+Q. A tiny standalone page: it takes
// clipboard text from the shell, uploads a screenshot if asked, sends the task
// back to the main window over IPC and closes itself.
const QUICK_HTML = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Быстрая задача — OpenCode Studio</title>
<style>
  :root { color-scheme: dark; }
  html, body { height: 100%; margin: 0; background: #0d0b13; color: #f5f3f9; }
  body { display: flex; flex-direction: column; font-family: "Segoe UI", system-ui, sans-serif; font-size: 13px; }
  header { display: flex; align-items: center; gap: 8px; padding: 10px 14px 8px; color: #b9b3c7; font-size: 11px; letter-spacing: .08em; text-transform: uppercase; }
  header .dot { width: 7px; height: 7px; border-radius: 50%; background: #ff3d6e; box-shadow: 0 0 10px rgba(255,61,110,.7); }
  header .hint { margin-left: auto; color: #7f7a8d; text-transform: none; letter-spacing: 0; font-size: 11px; }
  textarea { flex: 1; margin: 0 12px; padding: 10px 12px; resize: none; border-radius: 12px; border: 1px solid rgba(255,255,255,.12); outline: none; background: rgba(255,255,255,.04); color: inherit; font: inherit; font-size: 13px; line-height: 1.5; }
  textarea:focus { border-color: rgba(255,61,110,.55); }
  textarea::placeholder { color: #807a8d; }
  footer { display: flex; align-items: center; gap: 8px; padding: 10px 12px 12px; }
  button { height: 30px; padding: 0 12px; border-radius: 9px; border: 1px solid rgba(255,255,255,.14); background: transparent; color: #b9b3c7; font: inherit; font-size: 12px; cursor: pointer; }
  button:hover { color: #fff; border-color: rgba(255,255,255,.3); }
  button.primary { background: #ff3d6e; border-color: #ff3d6e; color: #fff; font-weight: 600; }
  button:disabled { opacity: .45; cursor: default; }
  .grow { flex: 1; }
  .note { color: #34d399; font-size: 11px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
</head>
<body>
<header><span class="dot"></span><span>Быстрая задача</span><span class="hint">Ctrl+Enter — отправить · Esc — закрыть</span></header>
<textarea id="quick-text" spellcheck="false" placeholder="Что сделать? Текст из буфера уже подставлен."></textarea>
<footer>
  <button type="button" id="snap">Скриншот экрана</button>
  <span id="note" class="note"></span>
  <span class="grow"></span>
  <button type="button" id="cancel">Отмена</button>
  <button type="button" id="send" class="primary">Отправить</button>
</footer>
<script>
  var meta = document.querySelector('meta[name="studio-token"]');
  var token = meta ? meta.getAttribute("content") : "";
  var area = document.getElementById("quick-text");
  var note = document.getElementById("note");
  function say(text) { note.textContent = text || ""; }
  function prefill(text) {
    if (typeof text === "string" && text) area.value = text;
    area.focus();
    try { area.setSelectionRange(area.value.length, area.value.length); } catch (e) {}
  }
  if (window.studio && typeof window.studio.readClipboard === "function") {
    Promise.resolve(window.studio.readClipboard()).then(prefill).catch(function () { area.focus(); });
    if (typeof window.studio.onQuickPrefill === "function") {
      window.studio.onQuickPrefill(function (text) { prefill(text); });
    }
  } else {
    area.focus();
  }
  document.getElementById("snap").addEventListener("click", async function () {
    try {
      var dataUrl = window.studio && window.studio.captureScreen ? await window.studio.captureScreen() : null;
      if (!dataUrl) { say("Скриншот доступен только в установленном приложении"); return; }
      var response = await fetch("/local/media", {
        method: "POST",
        headers: { "content-type": "application/json", "x-studio-token": token },
        body: JSON.stringify({ dataUrl: dataUrl, name: "screenshot.png" }),
      });
      var payload = await response.json();
      if (payload && payload.ok && payload.file) {
        area.value = (area.value ? area.value + "\\n" : "") + "Скриншот: " + payload.file;
        say("Скриншот приложен");
        area.focus();
      } else {
        say("Не удалось сохранить скриншот");
      }
    } catch (error) {
      say("Не удалось сделать скриншот");
    }
  });
  function send() {
    var text = area.value.trim();
    if (!text) { area.focus(); return; }
    if (window.studio && typeof window.studio.submitQuickTask === "function") window.studio.submitQuickTask(text);
    else say("Отправка доступна в установленном приложении");
  }
  function close() {
    if (window.studio && typeof window.studio.closeQuickWindow === "function") window.studio.closeQuickWindow();
    else window.close();
  }
  document.getElementById("send").addEventListener("click", send);
  document.getElementById("cancel").addEventListener("click", close);
  area.addEventListener("keydown", function (event) {
    if (event.key === "Escape") { event.preventDefault(); close(); }
    else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); send(); }
  });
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
  const stopAutonomy = startAutonomyEngine()

  // A per-run token stops other local processes and random web pages from driving
  // the bridge (browsers cannot read it because of the same-origin policy).
  const token = randomBytes(18).toString("hex")
  const LOCAL_HOSTS = ["127.0.0.1", "localhost", "::1"]

  // Optional phone access: a separate listener on the local network with its own
  // persistent token. Off by default; enabling it is an explicit choice.
  const storedSettings = readSettings()
  let remoteToken =
    typeof storedSettings.remoteToken === "string" && storedSettings.remoteToken.length >= 16
      ? storedSettings.remoteToken
      : randomBytes(18).toString("hex")
  if (remoteToken !== storedSettings.remoteToken) {
    try {
      writeSettings({ ...storedSettings, remoteToken })
    } catch {
      /* read-only settings folder */
    }
  }
  let remoteEnabled = storedSettings.remoteEnabled === true
  let remoteServer = null
  let remotePort = null

  const remoteUrls = () => {
    if (!remoteEnabled || !remotePort) return []
    const urls = []
    for (const list of Object.values(os.networkInterfaces())) {
      for (const item of list ?? []) {
        if (item.family !== "IPv4" || item.internal) continue
        urls.push(`http://${item.address}:${remotePort}/?token=${remoteToken}`)
      }
    }
    return urls
  }

  const sendJson = (res, status, body) => {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" })
    res.end(JSON.stringify(body))
  }

  const makeHandler = (remote) => (req, res) => {
    const target = new URL(req.url || "/", "http://local")
    const pathname = target.pathname
    if (!remote) {
      // Only the local app talks to this server. Checking Host closes DNS rebinding
      // from a random web page open in a browser on the same computer.
      const hostHeader = String(req.headers.host || "").toLowerCase()
      const hostName = hostHeader.replace(/:\d+$/, "").replace(/^\[|\]$/g, "")
      if (hostHeader && !LOCAL_HOSTS.includes(hostName)) {
        sendJson(res, 403, { error: "forbidden-host" })
        return
      }
    }
    if (remote) {
      if (!remoteEnabled) {
        sendJson(res, 404, { error: "remote-disabled" })
        return
      }
      const protectedPath = pathname.startsWith("/local/") || pathname.startsWith("/oc/")
      const isPage = pathname === "/" || pathname === "/index.html" || pathname === "/note"
      if (protectedPath) {
        if (pathname.startsWith("/local/voice/audio/")) {
          /* generated WAV files stay tokenless, names are random */
        } else {
          const provided = req.headers["x-studio-token"] || target.searchParams.get("token")
          if (provided !== remoteToken) {
            sendJson(res, 401, { error: "unauthorized" })
            return
          }
        }
      } else if (isPage) {
        if (target.searchParams.get("token") !== remoteToken) {
          res.writeHead(403, { "content-type": "text/plain; charset=utf-8" })
          res.end("Open this page with the pairing link from Studio.")
          return
        }
      }
    } else if (pathname.startsWith("/local/") || pathname.startsWith("/oc/")) {
      if (!pathname.startsWith("/local/voice/audio/")) {
        const provided = req.headers["x-studio-token"] || target.searchParams.get("token")
        if (provided !== token && provided !== remoteToken) {
          sendJson(res, 401, { error: "unauthorized" })
          return
        }
      }
    }

    if (!remote && pathname === "/local/remote/status" && req.method === "GET") {
      sendJson(res, 200, { enabled: remoteEnabled && Boolean(remoteServer), port: remotePort, token: remoteToken, urls: remoteUrls() })
      return
    }
    if (!remote && pathname === "/local/remote/toggle" && req.method === "POST") {
      const chunks = []
      req.on("data", (chunk) => chunks.push(chunk))
      req.on("end", async () => {
        let body = {}
        try {
          body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")
        } catch {
          body = {}
        }
        const next = Boolean(body.enabled)
        remoteEnabled = next
        try {
          writeSettings({ ...readSettings(), remoteEnabled: next, remoteToken })
        } catch {
          /* read-only settings folder */
        }
        if (next) {
          const started = await startRemote()
          if (!started.ok) {
            remoteEnabled = false
            sendJson(res, 200, { enabled: false, error: started.error || "remote-failed", port: null, token: remoteToken, urls: [] })
            return
          }
        } else {
          await stopRemote()
        }
        sendJson(res, 200, { enabled: remoteEnabled && Boolean(remoteServer), port: remotePort, token: remoteToken, urls: remoteUrls() })
      })
      return
    }

    if (pathname === "/note") {
      res.writeHead(200, {
        "content-type": MIME[".html"],
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; img-src 'none'; base-uri 'none'; form-action 'none'",
      })
      res.end(NOTE_HTML)
      return
    }
    if (!remote && pathname === "/quick") {
      res.writeHead(200, {
        "content-type": MIME[".html"],
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy":
          "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      })
      res.end(injectToken(QUICK_HTML, token))
      return
    }
    voice(req, res, () => {
      browser(req, res, () => {
        local(req, res, () => {
          bridge(req, res, () => serveStatic(req, res, remote))
        })
      })
    })
  }

  const injectToken = (html, value) => html.replace("<head>", `<head><meta name="studio-token" content="${value}">`)

  const sendHtml = (res, html, remote) => {
    res.writeHead(200, {
      "content-type": MIME[".html"],
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    })
    res.end(injectToken(html, remote ? remoteToken : token))
  }

  const serveStatic = (req, res, remote = false) => {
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
          sendHtml(res, html.toString("utf8"), remote)
        })
        return
      }
      if (path.extname(filePath) === ".html") {
        sendHtml(res, data.toString("utf8"), remote)
        return
      }
      res.writeHead(200, {
        "content-type": MIME[path.extname(filePath)] || "application/octet-stream",
        "x-content-type-options": "nosniff",
      })
      res.end(data)
    })
  }

  function startRemote() {
    return new Promise((resolve) => {
      if (remoteServer) return resolve({ ok: true, port: remotePort })
      const candidate = Number(process.env.STUDIO_REMOTE_PORT) || 5274
      const srv = http.createServer(makeHandler(true))
      srv.once("error", () => resolve({ ok: false, error: "port-busy" }))
      srv.listen(candidate, "0.0.0.0", () => {
        remoteServer = srv
        remotePort = candidate
        resolve({ ok: true, port: candidate })
      })
    })
  }

  function stopRemote() {
    return new Promise((resolve) => {
      const srv = remoteServer
      remoteServer = null
      remotePort = null
      if (!srv) return resolve()
      srv.close(() => resolve())
    })
  }

  const server = http.createServer(makeHandler(false))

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
          if (remoteEnabled) void startRemote()
          resolve({ port: actual, url: actualUrl })
        })
      }),
    close: () => new Promise((resolve) => {
      stopSchedule()
      stopAutonomy()
      clearBridgeState()
      void stopRemote()
      server.close(() => resolve())
    }),
  }
}
