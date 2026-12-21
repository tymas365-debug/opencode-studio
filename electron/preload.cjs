// The renderer runs on a plain http://127.0.0.1 page, so it asks the shell for
// the few things a page cannot do: native notifications, the tray badge, a
// click that brings the right session back into focus, and a system-wide key
// for touch-free dictation.
const { contextBridge, ipcRenderer } = require("electron")

contextBridge.exposeInMainWorld("studio", {
  platform: process.platform,
  notify: (payload) => ipcRenderer.send("studio:notify", payload),
  setBadge: (count) => ipcRenderer.send("studio:badge", count),
  onActivate: (callback) => {
    const handler = (_event, payload) => callback(payload)
    ipcRenderer.on("studio:activate", handler)
    return () => ipcRenderer.removeListener("studio:activate", handler)
  },
  setPushToTalk: (accelerator) => ipcRenderer.invoke("studio:ptt:register", accelerator),
  onPushToTalk: (callback) => {
    const handler = () => callback()
    ipcRenderer.on("studio:ptt", handler)
    return () => ipcRenderer.removeListener("studio:ptt", handler)
  },
  onBrowserOpen: (callback) => {
    const handler = (_event, payload) => callback(payload)
    ipcRenderer.on("studio:browser:open", handler)
    return () => ipcRenderer.removeListener("studio:browser:open", handler)
  },
  openSessionWindow: (sessionID) => ipcRenderer.send("studio:session-window", sessionID),
  readClipboard: () => ipcRenderer.invoke("studio:clipboard:read"),
  captureScreen: () => ipcRenderer.invoke("studio:screenshot"),
  captureRegion: () => ipcRenderer.invoke("studio:screenshot:region"),
  regionDone: (rect) => ipcRenderer.send("studio:region:done", rect),
  regionCancel: () => ipcRenderer.send("studio:region:cancel"),
  onQuickTask: (callback) => {
    const handler = () => callback()
    ipcRenderer.on("studio:quick-task", handler)
    return () => ipcRenderer.removeListener("studio:quick-task", handler)
  },
  submitQuickTask: (text) => ipcRenderer.send("studio:quick:submit", text),
  closeQuickWindow: () => ipcRenderer.send("studio:quick:close"),
  onQuickPrefill: (callback) => {
    const handler = (_event, text) => callback(text)
    ipcRenderer.on("studio:quick:prefill", handler)
    return () => ipcRenderer.removeListener("studio:quick:prefill", handler)
  },
  onQuickTaskSubmit: (callback) => {
    const handler = (_event, payload) => callback(payload)
    ipcRenderer.on("studio:quick-task-submit", handler)
    return () => ipcRenderer.removeListener("studio:quick-task-submit", handler)
  },
  openNote: () => ipcRenderer.send("studio:note:open"),
})
