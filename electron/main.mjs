import { app, BrowserWindow, Menu, Notification, Tray, clipboard, desktopCapturer, dialog, globalShortcut, ipcMain, nativeImage, screen, session, shell } from "electron"
import net from "node:net"
import fs from "node:fs"
import path from "node:path"
import { createStudioServer } from "../server/app.mjs"
import { installBrowserPlugin } from "../server/browser-plugin.mjs"

// Tests and support runs may keep a separate profile, so they never fight the
// real window for the single-instance lock.
if (process.env.STUDIO_USER_DATA) app.setPath("userData", process.env.STUDIO_USER_DATA)
const hiddenWindow = process.env.STUDIO_HIDDEN === "1"

const root = path.join(app.getAppPath(), "dist")
let window = null
let studio = null
let tray = null
let attention = 0
let noteWindow = null
let quickWindow = null

// A finished turn should be able to chime even before the user has clicked anything.
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required")
const iconPath = () =>
  app.isPackaged ? path.join(process.resourcesPath, "app.ico") : path.join(app.getAppPath(), "app.ico")

function showWindow() {
  if (!window) return
  if (window.isMinimized()) window.restore()
  if (!window.isVisible()) window.show()
  window.focus()
  window.flashFrame(false)
}

function setAttention(count) {
  attention = Math.max(0, Number(count) || 0)
  if (window && !window.isDestroyed()) {
    window.flashFrame(attention > 0 && !window.isFocused())
    // Windows has no numeric badge: an overlay icon says "look here" instead.
    if (process.platform === "win32") {
      try {
        window.setOverlayIcon(attention > 0 ? nativeImage.createFromPath(iconPath()) : null, attention > 0 ? `${attention} ждут ответа` : "")
      } catch {
        /* an unsupported shell is not a reason to fail */
      }
    } else {
      app.setBadgeCount(attention)
    }
  }
  if (tray) {
    tray.setToolTip(attention > 0 ? `OpenCode Studio — ${attention} ждут ответа` : "OpenCode Studio")
  }
}

function setupTray() {
  try {
    tray = new Tray(nativeImage.createFromPath(iconPath()))
  } catch {
    tray = null
    return
  }
  tray.setToolTip("OpenCode Studio")
  tray.on("click", () => showWindow())
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Открыть OpenCode Studio", click: () => showWindow() },
      { label: "Быстрая задача (Ctrl+Alt+Q)", click: () => openQuickWindow() },
      { type: "separator" },
      { label: "Выход", click: () => app.quit() },
    ]),
  )
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on("second-instance", () => {
    showWindow()
  })

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null)

    // Voice binaries live in resources/voice when packaged, vendor/ during development.
    process.env.STUDIO_VOICE_DIR = app.isPackaged
      ? path.join(process.resourcesPath, "voice")
      : path.join(app.getAppPath(), "vendor")
    // PowerShell cannot execute a script that lives inside app.asar.
    process.env.STUDIO_WIN_SCRIPT = app.isPackaged
      ? path.join(process.resourcesPath, "win-window.ps1")
      : path.join(app.getAppPath(), "server", "win-window.ps1")
    // Embedding the OpenCode engine inside the installer makes Studio work on a
    // machine where OpenCode was never installed. cliDetails() prefers this copy.
    process.env.STUDIO_ENGINE_DIR = app.isPackaged
      ? path.join(process.resourcesPath, "opencode")
      : path.join(app.getAppPath(), "vendor", "opencode")
    process.env.STUDIO_VERSION = app.getVersion()
    // The release notes travel with the app so "what changed" needs no network.
    process.env.STUDIO_CHANGELOG = app.isPackaged
      ? path.join(process.resourcesPath, "release-notes.md")
      : path.join(app.getAppPath(), "RELEASE-NOTES.md")

    // The interface lives on http://127.0.0.1, so the microphone prompt is granted
    // for the app itself instead of the browser profile.
    const media = new Set(["media", "audioCapture", "videoCapture", "notifications"])
    session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) => {
      callback(media.has(permission))
    })
    session.defaultSession.setPermissionCheckHandler((_contents, permission) => media.has(permission))

    // The chat's browser pane keeps its own profile: sign-ins live there, apart
    // from the app's page, and survive restarts.
    try {
      const browsing = session.fromPartition("persist:studio-browser")
      const allowed = new Set(["media", "audioCapture", "videoCapture", "clipboard-sanitized-write", "fullscreen", "pointerLock"])
      browsing.setPermissionRequestHandler((_contents, permission, callback) => callback(allowed.has(permission)))
      browsing.setPermissionCheckHandler((_contents, permission) => allowed.has(permission))
      // An honest Chrome user agent: login pages refuse anything that says Electron.
      browsing.setUserAgent(
        browsing
          .getUserAgent()
          .replace(/ (Electron|ai\.opencode\.desktop|OpenCode Studio)\/[\d.]+/g, "")
          .replace(/\s{2,}/g, " "),
      )
    } catch {
      /* an old Electron without partitions: the pane still works without them */
    }

    ipcMain.on("studio:notify", (_event, payload = {}) => {
      if (!Notification.isSupported()) return
      try {
        const toast = new Notification({
          title: String(payload.title || "OpenCode Studio"),
          body: String(payload.body || ""),
          icon: iconPath(),
          silent: true,
          urgency: payload.urgency === "critical" ? "critical" : "normal",
        })
        toast.on("click", () => {
          showWindow()
          if (window && payload.sessionID) window.webContents.send("studio:activate", { sessionID: payload.sessionID })
        })
        toast.show()
      } catch {
        /* the in-app banner is still there */
      }
    })

    ipcMain.on("studio:badge", (_event, count) => setAttention(count))

    // Quick task from anywhere: the key brings the window forward and opens a
    // small prompt box prefilled from the clipboard.
    ipcMain.handle("studio:clipboard:read", () => {
      try {
        return clipboard.readText().slice(0, 20_000)
      } catch {
        return ""
      }
    })
    ipcMain.handle("studio:screenshot", async () => {
      try {
        const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 1600, height: 1000 } })
        const image = sources.find((source) => !source.thumbnail.isEmpty())?.thumbnail
        return image ? image.toDataURL() : null
      } catch {
        return null
      }
    })
    try {
      // Quick task is its own small always-on-top window, so the key works from
      // any program and never needs the main Studio window to be focused.
      globalShortcut.register("CommandOrControl+Alt+Q", () => openQuickWindow())
    } catch {
      /* the key is taken by another app: the header button still works */
    }

    ipcMain.on("studio:quick:submit", (event, text) => {
      const value = String(text || "").trim()
      const sender = BrowserWindow.fromWebContents(event.sender)
      if (value && window && !window.isDestroyed()) {
        window.webContents.send("studio:quick-task-submit", { text: value })
      }
      if (sender && quickWindow && !sender.isDestroyed() && sender === quickWindow) quickWindow.close()
    })
    ipcMain.on("studio:quick:close", (event) => {
      const sender = BrowserWindow.fromWebContents(event.sender)
      if (sender && quickWindow && !sender.isDestroyed() && sender === quickWindow) quickWindow.close()
    })

    // A session can be pulled out into its own window, with the same app and its own URL.
    ipcMain.on("studio:session-window", (_event, sessionID) => {
      if (!studio || !sessionID) return
      const extra = new BrowserWindow({
        width: 1180,
        height: 820,
        backgroundColor: "#07070c",
        title: "OpenCode Studio",
        autoHideMenuBar: true,
        show: false,
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          spellcheck: true,
          backgroundThrottling: false,
          preload: path.join(app.getAppPath(), "electron", "preload.cjs"),
        },
      })
      extra.once("ready-to-show", () => extra.show())
      extra.webContents.setWindowOpenHandler(({ url: target }) => {
        void shell.openExternal(target)
        return { action: "deny" }
      })
      void extra.loadURL(`${studio.url}/?session=${encodeURIComponent(String(sessionID))}`)
    })

    // The notepad can leave the app window: a small always-on-top window that
    // reads the same storage because it is served from the same origin.
    ipcMain.on("studio:note:open", () => openNoteWindow())

    // Push-to-talk: the key must work while the window is hidden, so the shell
    // owns it and only forwards the press. The renderer decides what to do.
    let pushToTalk = null
    ipcMain.handle("studio:ptt:register", (event, accelerator) => {
      const value = String(accelerator || "").trim()
      if (pushToTalk) {
        try {
          globalShortcut.unregister(pushToTalk)
        } catch {
          /* the key was already released by the system */
        }
        pushToTalk = null
      }
      if (!value) return { ok: true, accelerator: "" }
      try {
        const taken = globalShortcut.register(value, () => {
          showWindow()
          if (window && !window.isDestroyed()) window.webContents.send("studio:ptt")
        })
        if (!taken) return { ok: false, accelerator: value, error: "shortcut-taken" }
        pushToTalk = value
        return { ok: true, accelerator: value }
      } catch (error) {
        return { ok: false, accelerator: value, error: error?.message || "shortcut-failed" }
      }
    })

    // Install the agent's browser tools before the service starts, so a fresh
    // service already sees the plugin.
    const plugin = installBrowserPlugin()
    if (plugin.error) console.error(`browser plugin: ${plugin.error}`)
    try {
      studio = await startServer()
    } catch (error) {
      dialog.showErrorBox("OpenCode Studio", `Не удалось поднять локальный сервер: ${error?.message || error}`)
      app.quit()
      return
    }
    createWindow(studio.url)
    setupTray()
  })

  app.on("window-all-closed", () => app.quit())
  app.on("before-quit", () => {
    globalShortcut.unregisterAll()
    if (studio) void studio.close()
    studio = null
  })
}

function portBusy(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port })
    const done = (busy) => {
      socket.destroy()
      resolve(busy)
    }
    socket.setTimeout(600, () => done(false))
    socket.once("connect", () => done(true))
    socket.once("error", () => done(false))
  })
}

async function startServer() {
  // Windows happily binds 127.0.0.1 even when something already listens on 0.0.0.0,
  // so the port is probed instead of trusting the bind result.
  const preferred = (await portBusy(5273)) ? 0 : 5273
  const studio = createStudioServer({ root, host: "127.0.0.1", port: preferred })
  return { ...(await studio.listen()), close: () => studio.close() }
}

function boundsFile() {
  return path.join(app.getPath("userData"), "window.json")
}

function readBounds() {
  try {
    const value = JSON.parse(fs.readFileSync(boundsFile(), "utf8"))
    if (value && Number.isFinite(value.width) && Number.isFinite(value.height)) return value
  } catch {
    /* first run */
  }
  return null
}

function saveBounds(win) {
  if (!win || win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return
  try {
    fs.mkdirSync(path.dirname(boundsFile()), { recursive: true })
    fs.writeFileSync(boundsFile(), JSON.stringify(win.getNormalBounds()), "utf8")
  } catch {
    /* a lost geometry is not worth a failed quit */
  }
}

/** A small always-on-top window for "write it down and send" from any app. */
function openQuickWindow() {
  if (!studio) return
  if (quickWindow && !quickWindow.isDestroyed()) {
    quickWindow.show()
    quickWindow.focus()
    try {
      quickWindow.webContents.send("studio:quick:prefill", clipboard.readText().slice(0, 20_000))
    } catch {
      /* the page is still loading */
    }
    return
  }
  let area = { x: 0, y: 0, width: 1920, height: 1080 }
  try {
    const point = screen.getCursorScreenPoint()
    area = screen.getDisplayNearestPoint(point).workArea
  } catch {
    /* fall back to a sensible default */
  }
  const width = 560
  const height = 330
  quickWindow = new BrowserWindow({
    width,
    height,
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + Math.min(160, area.height * 0.16)),
    minWidth: 420,
    minHeight: 240,
    title: "Быстрая задача — OpenCode Studio",
    backgroundColor: "#0d0b13",
    autoHideMenuBar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(app.getAppPath(), "electron", "preload.cjs"),
    },
  })
  quickWindow.setAlwaysOnTop(true, "floating")
  quickWindow.once("ready-to-show", () => quickWindow?.show())
  quickWindow.on("closed", () => {
    quickWindow = null
  })
  void quickWindow.loadURL(`${studio.url}/quick`)
}

function noteBoundsFile() {
  return path.join(app.getPath("userData"), "note-window.json")
}

function openNoteWindow() {
  if (!studio) return
  if (noteWindow && !noteWindow.isDestroyed()) {
    noteWindow.show()
    noteWindow.focus()
    return
  }
  let saved = null
  try {
    saved = JSON.parse(fs.readFileSync(noteBoundsFile(), "utf8"))
  } catch {
    saved = null
  }
  noteWindow = new BrowserWindow({
    width: Number(saved?.width) || 460,
    height: Number(saved?.height) || 560,
    x: Number.isFinite(saved?.x) ? saved.x : undefined,
    y: Number.isFinite(saved?.y) ? saved.y : undefined,
    minWidth: 280,
    minHeight: 220,
    title: "Блокнот — OpenCode Studio",
    backgroundColor: "#0d0b13",
    autoHideMenuBar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  })
  // "floating" keeps it above ordinary windows without fighting full-screen games.
  noteWindow.setAlwaysOnTop(true, "floating")
  noteWindow.once("ready-to-show", () => noteWindow?.show())
  noteWindow.on("close", () => {
    if (!noteWindow || noteWindow.isDestroyed()) return
    try {
      fs.writeFileSync(noteBoundsFile(), JSON.stringify(noteWindow.getNormalBounds()), "utf8")
    } catch {
      /* a lost geometry is not worth a crash */
    }
  })
  noteWindow.on("closed", () => {
    noteWindow = null
  })
  void noteWindow.loadURL(`${studio.url}/note`)
}

function createWindow(url) {  const saved = readBounds()
  window = new BrowserWindow({
    width: saved?.width ?? 1440,
    height: saved?.height ?? 900,
    x: saved?.x,
    y: saved?.y,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: "#07070c",
    title: "OpenCode Studio",
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      // The preview tab embeds the user's own dev server in a <webview>.
      webviewTag: true,
      // A covered window must keep streaming, timers and the event stream alive.
      backgroundThrottling: false,
      preload: path.join(app.getAppPath(), "electron", "preload.cjs"),
    },
  })

  window.once("ready-to-show", () => {
    if (!hiddenWindow) window?.show()
  })
  window.on("focus", () => window?.flashFrame(false))
  window.on("close", () => saveBounds(window))
  window.on("closed", () => {
    window = null
  })

  // Links inside answers belong to the real browser, not to the app shell.
  window.webContents.setWindowOpenHandler(({ url: target }) => {
    void shell.openExternal(target)
    return { action: "deny" }
  })
  window.webContents.on("will-navigate", (event, target) => {
    if (target.startsWith(url)) return
    event.preventDefault()
    void shell.openExternal(target)
  })

  // Pages of the chat's browser pane must not gain Node access, and a page that
  // asks for a new window gets a tab in that same pane instead of a stray window.
  window.webContents.on("will-attach-webview", (_event, preferences) => {
    delete preferences.preload
    preferences.nodeIntegration = false
    preferences.contextIsolation = true
    preferences.sandbox = true
  })
  window.webContents.on("did-attach-webview", (_event, guest) => {
    guest.setWindowOpenHandler(({ url: target }) => {
      if (/^https?:/i.test(target)) window?.webContents.send("studio:browser:open", { url: target })
      return { action: "deny" }
    })
  })

  void window.loadURL(url)
}
