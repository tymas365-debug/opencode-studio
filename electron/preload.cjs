// The renderer runs on a plain http://127.0.0.1 page, so it asks the shell for
// the few things a page cannot do: native notifications, the tray badge and a
// click that brings the right session back into focus.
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
})
