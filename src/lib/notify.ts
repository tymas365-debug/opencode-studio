/** One place for "the agent needs you": native toast in Electron, Web
 *  Notification in a browser, plus the tray/taskbar badge. Everything degrades
 *  to the in-app queue, so a blocked OS channel never hides a pending request. */

export const NOTIFY_KEY = "ocstudio.notify"
export const SOUND_KEY = "ocstudio.sound"
export const VOICE_ALERTS_KEY = "ocstudio.voiceAlerts"
/** Only ask for attention on questions/permissions/errors, not on every finished turn. */
export const NOTIFY_ATTENTION_KEY = "ocstudio.notifyAttention"
/** Show message text in desktop notifications; off hides details while screen-sharing. */
export const NOTIFY_PREVIEW_KEY = "ocstudio.notifyPreview"
/** Broadcast mode blurs chats and session titles while the screen is shared. */
export const BROADCAST_KEY = "ocstudio.broadcast"

export interface NotifyPayload {
  title: string
  body?: string
  tag?: string
  sessionID?: string
  urgency?: "normal" | "critical"
}

export interface QuickAttachment {
  uri: string
  name: string
  size?: number
  kind: "upload"
}

interface StudioBridge {
  platform: string
  notify: (payload: NotifyPayload) => void
  setBadge: (count: number) => void
  onActivate: (callback: (payload: { sessionID?: string }) => void) => () => void
  /** A page inside the browser pane asked for a new window: it becomes a tab. */
  onBrowserOpen?: (callback: (payload: { url?: string }) => void) => () => void
  openSessionWindow?: (sessionID: string) => void
  readClipboard?: () => Promise<string>
  onQuickTask?: (callback: () => void) => () => void
  submitQuickTask?: (payload: { text: string; attachments?: QuickAttachment[] }) => void
  closeQuickWindow?: () => void
  onQuickPrefill?: (callback: (text: string) => void) => () => void
  onQuickTaskSubmit?: (callback: (payload: { text?: string; attachments?: QuickAttachment[] }) => void) => () => void
  captureScreen?: () => Promise<string | null>
  captureRegion?: () => Promise<string | null>
  regionDone?: (rect: { x: number; y: number; width: number; height: number }) => void
  regionCancel?: () => void
}

declare global {
  interface Window {
    studio?: StudioBridge
  }
}

export function readFlag(key: string, fallback = false): boolean {
  try {
    const value = window.localStorage.getItem(key)
    if (value === null) return fallback
    return value === "1"
  } catch {
    return fallback
  }
}

export function writeFlag(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, value ? "1" : "0")
  } catch {
    /* private mode */
  }
}

export function hasBridge(): boolean {
  return typeof window !== "undefined" && Boolean(window.studio?.notify)
}

const recent = new Map<string, number>()

/** Stable short tag: Windows silently drops toasts with long tags. */
function shortTag(tag: string): string {
  let hash = 0
  for (let index = 0; index < tag.length; index += 1) hash = (hash * 31 + tag.charCodeAt(index)) | 0
  return `s${Math.abs(hash).toString(36)}`
}

export function notify(payload: NotifyPayload): void {
  if (!readFlag(NOTIFY_KEY, true)) return
  if (!readFlag(NOTIFY_PREVIEW_KEY, true)) {
    payload = { ...payload, body: payload.urgency === "critical" ? "Нужно внимание" : "" }
  }
  const tag = shortTag(payload.tag || `${payload.title}:${payload.body || ""}`)
  const last = recent.get(tag) ?? 0
  const now = Date.now()
  // Coalesce: the same request never turns into a burst of toasts.
  if (now - last < 20_000) return
  recent.set(tag, now)
  if (recent.size > 200) {
    for (const key of recent.keys()) {
      if (now - (recent.get(key) ?? 0) > 600_000) recent.delete(key)
    }
  }

  const bridge = window.studio
  if (bridge?.notify) {
    bridge.notify({ ...payload, tag })
    return
  }

  try {
    if (!("Notification" in window) || Notification.permission !== "granted") return
    const toast = new Notification(payload.title, { body: payload.body, tag, silent: true })
    toast.onclick = () => {
      window.focus()
      if (payload.sessionID) {
        window.dispatchEvent(new CustomEvent("studio:activate", { detail: { sessionID: payload.sessionID } }))
      }
    }
  } catch {
    /* the in-app queue still shows it */
  }
}

export function setBadge(count: number): void {
  try {
    window.studio?.setBadge?.(count)
  } catch {
    /* no shell */
  }
}

export function onActivate(callback: (payload: { sessionID?: string }) => void): () => void {
  const stopBridge = window.studio?.onActivate?.(callback)
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<{ sessionID?: string }>).detail
    callback(detail ?? {})
  }
  window.addEventListener("studio:activate", handler)
  return () => {
    stopBridge?.()
    window.removeEventListener("studio:activate", handler)
  }
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (hasBridge()) return true
  if (!("Notification" in window)) return false
  if (Notification.permission === "granted") return true
  if (Notification.permission === "denied") return false
  try {
    return (await Notification.requestPermission()) === "granted"
  } catch {
    return false
  }
}

let chimeContext: AudioContext | null = null

/** A quiet two-note chime, synthesised: no asset to ship or fail to load. */
export function playChime(kind: "ask" | "done" = "ask"): void {
  if (!readFlag(SOUND_KEY, true)) return
  try {
    const context = chimeContext ?? new AudioContext()
    chimeContext = context
    void context.resume().catch(() => undefined)
    const notes = kind === "ask" ? [740, 988] : [660, 880]
    const start = context.currentTime + 0.01
    notes.forEach((frequency, index) => {
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      oscillator.type = "sine"
      oscillator.frequency.value = frequency
      const at = start + index * 0.13
      gain.gain.setValueAtTime(0.0001, at)
      gain.gain.exponentialRampToValueAtTime(0.09, at + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.28)
      oscillator.connect(gain).connect(context.destination)
      oscillator.start(at)
      oscillator.stop(at + 0.3)
    })
  } catch {
    /* audio is a nicety, not a requirement */
  }
}
