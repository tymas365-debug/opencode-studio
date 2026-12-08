import { useSyncExternalStore } from "react"

const KEY = "ocstudio.split"

/**
 * Which session lives in the second pane. It used to be local to ChatsView, but
 * the command palette has to know it too: with a split open the same action must
 * close it instead of asking for another session. One tiny store keeps both in
 * sync with the persisted choice.
 */
let current: string | null = (() => {
  try {
    return window.localStorage.getItem(KEY)
  } catch {
    return null
  }
})()

const listeners = new Set<() => void>()

export function getSplit(): string | null {
  return current
}

export function setSplit(sessionID: string | null): void {
  if (sessionID === current) return
  current = sessionID
  try {
    if (sessionID) window.localStorage.setItem(KEY, sessionID)
    else window.localStorage.removeItem(KEY)
  } catch {
    /* private mode */
  }
  for (const listener of listeners) listener()
}

export function useSplit(): string | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getSplit,
    getSplit,
  )
}
