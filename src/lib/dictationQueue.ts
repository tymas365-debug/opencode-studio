/**
 * A request to start dictation, handed to whichever composer is on screen.
 *
 * The global key can be pressed on any section, but the microphone belongs to
 * the chat composer: the request switches the view and waits there instead of
 * being dropped. Same shape as `composeQueue`, so the patterns stay familiar.
 */

let pending = false
const listeners = new Set<() => void>()

export function requestDictation(): void {
  pending = true
  for (const listener of listeners) listener()
}

export function onDictationRequest(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** A composer that mounts after the request must still see it once. */
export function takeDictationRequest(): boolean {
  const value = pending
  pending = false
  return value
}
