/**
 * Cross-view hand-off into the composer, the same trick as skillQueue: the
 * palette (or a diff review) can put text into the input even if the composer
 * mounts a frame later.
 */
let pending: string | null = null
const listeners = new Set<(text: string) => void>()

export function queueCompose(text: string): void {
  pending = text
  for (const listener of listeners) listener(text)
}

export function takeCompose(): string | null {
  const text = pending
  pending = null
  return text
}

export function onCompose(listener: (text: string) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
