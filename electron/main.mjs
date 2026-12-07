import { app, BrowserWindow, Menu, dialog, session, shell } from "electron"
import net from "node:net"
import path from "node:path"
import { createStudioServer } from "../server/app.mjs"

const root = path.join(app.getAppPath(), "dist")
let window = null
let studio = null

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on("second-instance", () => {
    if (!window) return
    if (window.isMinimized()) window.restore()
    window.focus()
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
    const media = new Set(["media", "audioCapture", "videoCapture"])
    session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) => {
      callback(media.has(permission))
    })
    session.defaultSession.setPermissionCheckHandler((_contents, permission) => media.has(permission))

    try {
      studio = await startServer()
    } catch (error) {
      dialog.showErrorBox("OpenCode Studio", `Не удалось поднять локальный сервер: ${error?.message || error}`)
      app.quit()
      return
    }
    createWindow(studio.url)  })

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

function createWindow(url) {
  window = new BrowserWindow({
    width: 1440,
    height: 900,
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
    },
  })

  window.once("ready-to-show", () => window?.show())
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
