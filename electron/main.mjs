import { app, BrowserWindow, Menu, Notification, Tray, dialog, ipcMain, nativeImage, session, shell } from "electron"
import net from "node:net"
import fs from "node:fs"
import path from "node:path"
import { createStudioServer } from "../server/app.mjs"

const root = path.join(app.getAppPath(), "dist")
let window = null
let studio = null
let tray = null
let attention = 0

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
    process.env.STUDIO_VERSION = app.getVersion()

    // The interface lives on http://127.0.0.1, so the microphone prompt is granted
    // for the app itself instead of the browser profile.
    const media = new Set(["media", "audioCapture", "videoCapture", "notifications"])
    session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) => {
      callback(media.has(permission))
    })
    session.defaultSession.setPermissionCheckHandler((_contents, permission) => media.has(permission))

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

function createWindow(url) {
  const saved = readBounds()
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

  window.once("ready-to-show", () => window?.show())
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

  void window.loadURL(url)
}
