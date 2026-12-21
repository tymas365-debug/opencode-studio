import { useSyncExternalStore } from "react"

/**
 * Per-session preferences kept on this computer: pinned, snoozed/hidden,
 * muted, last seen time and a manual board phase. Nothing here changes the
 * OpenCode session itself; it only decides how Studio shows it.
 */

export type BoardPhase = "backlog" | "waiting" | "doing" | "review" | "done"

export interface SessionPref {
  /** Timestamp until which the session is hidden from the main list. */
  hiddenUntil?: number | null
  /** Forever hidden until the person opens "Скрытые". */
  hiddenForever?: boolean
  /** Hide until the next finished turn, then bring the session back. */
  hideUntilReply?: boolean
  pinned?: boolean
  muted?: boolean
  seenAt?: number
  phase?: BoardPhase
}

export type SessionPrefs = Record<string, SessionPref>

export const SESSION_PREFS_KEY = "ocstudio.sessionPrefs"

function load(): SessionPrefs {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(SESSION_PREFS_KEY) || "{}")
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {}
    const clean: SessionPrefs = {}
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!id || !value || typeof value !== "object") continue
      const raw = value as SessionPref
      const next: SessionPref = {}
      if (Number.isFinite(Number(raw.hiddenUntil))) next.hiddenUntil = Number(raw.hiddenUntil)
      if (raw.hiddenForever === true) next.hiddenForever = true
      if (raw.hideUntilReply === true) next.hideUntilReply = true
      if (raw.pinned === true) next.pinned = true
      if (raw.muted === true) next.muted = true
      if (Number.isFinite(Number(raw.seenAt))) next.seenAt = Number(raw.seenAt)
      if (raw.phase === "backlog" || raw.phase === "doing" || raw.phase === "review" || raw.phase === "done") next.phase = raw.phase
      clean[id] = next
    }
    return clean
  } catch {
    return {}
  }
}

let state: SessionPrefs = load()
const listeners = new Set<() => void>()

function save() {
  try {
    window.localStorage.setItem(SESSION_PREFS_KEY, JSON.stringify(state))
  } catch {
    /* private mode */
  }
}

function emit() {
  save()
  for (const listener of listeners) listener()
}

export function subscribeSessionPrefs(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function sessionPrefsSnapshot(): SessionPrefs {
  return state
}

export function useSessionPrefs(): SessionPrefs {
  return useSyncExternalStore(subscribeSessionPrefs, sessionPrefsSnapshot, sessionPrefsSnapshot)
}

export function getSessionPref(id: string): SessionPref {
  return state[id] ?? {}
}

export function updateSessionPref(id: string, patch: Partial<SessionPref> | null): void {
  if (!id) return
  if (patch === null) {
    if (!(id in state)) return
    const next = { ...state }
    delete next[id]
    state = next
    emit()
    return
  }
  const previous = state[id] ?? {}
  const nextPref: SessionPref = { ...previous, ...patch }
  for (const key of Object.keys(nextPref) as (keyof SessionPref)[]) {
    if (nextPref[key] === undefined || nextPref[key] === null || nextPref[key] === false) delete nextPref[key]
  }
  if (!Object.keys(nextPref).length) {
    if (!(id in state)) return
    const next = { ...state }
    delete next[id]
    state = next
    emit()
    return
  }
  state = { ...state, [id]: nextPref }
  emit()
}

export function hideSession(id: string, mode: "1h" | "4h" | "1d" | "1w" | "reply" | "forever"): void {
  const now = Date.now()
  if (mode === "reply") {
    updateSessionPref(id, { hiddenUntil: null, hiddenForever: false, hideUntilReply: true })
    return
  }
  if (mode === "forever") {
    updateSessionPref(id, { hiddenUntil: null, hiddenForever: true, hideUntilReply: false })
    return
  }
  const spans = { "1h": 3_600_000, "4h": 14_400_000, "1d": 86_400_000, "1w": 604_800_000 }
  updateSessionPref(id, { hiddenUntil: now + spans[mode], hiddenForever: false, hideUntilReply: false })
}

export function unhideSession(id: string): void {
  updateSessionPref(id, { hiddenUntil: null, hiddenForever: false, hideUntilReply: false })
}

export function isSessionHidden(pref: SessionPref | undefined, now = Date.now()): boolean {
  if (!pref) return false
  if (pref.hiddenForever) return true
  if (pref.hideUntilReply) return true
  return Boolean(pref.hiddenUntil && pref.hiddenUntil > now)
}

export function togglePinSession(id: string): void {
  updateSessionPref(id, { pinned: !getSessionPref(id).pinned })
}

export function toggleMuteSession(id: string): void {
  updateSessionPref(id, { muted: !getSessionPref(id).muted })
}

export function markSessionSeen(id: string, at = Date.now()): void {
  if (!id) return
  const pref = getSessionPref(id)
  if (pref.seenAt && Math.abs(pref.seenAt - at) < 1000) return
  updateSessionPref(id, { seenAt: at })
}

/** Bring back a session hidden "until reply" when a turn just finished. */
export function revealAfterReply(id: string): void {
  const pref = getSessionPref(id)
  if (pref.hideUntilReply) updateSessionPref(id, { hideUntilReply: false })
}
