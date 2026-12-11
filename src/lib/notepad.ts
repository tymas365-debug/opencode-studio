/**
 * The floating notepad: one small window for "remember this before it is gone".
 *
 * Position, size, the pin and the text live in localStorage, so the note comes
 * back exactly where it was left — and the note window opened from the shell
 * reads the same record because it is the same origin.
 */

export interface NoteState {
  x: number
  y: number
  w: number
  h: number
  /** Pinned means locked in place: no accidental drag, no accidental resize. */
  pinned: boolean
  text: string
}

export const NOTE_KEY = "ocstudio.note"
const MIN_W = 260
const MIN_H = 180

export function defaultNote(): NoteState {
  const width = 380
  return {
    x: Math.max(16, (typeof window === "undefined" ? 1200 : window.innerWidth) - width - 28),
    y: 112,
    w: width,
    h: 340,
    pinned: false,
    text: "",
  }
}

export function readNote(): NoteState {
  const fallback = defaultNote()
  try {
    const raw = window.localStorage.getItem(NOTE_KEY)
    if (!raw) return fallback
    const saved = JSON.parse(raw) as Partial<NoteState>
    const number = (value: unknown, base: number) =>
      typeof value === "number" && Number.isFinite(value) ? value : base
    return {
      x: Math.max(0, number(saved.x, fallback.x)),
      y: Math.max(0, number(saved.y, fallback.y)),
      w: Math.max(MIN_W, number(saved.w, fallback.w)),
      h: Math.max(MIN_H, number(saved.h, fallback.h)),
      pinned: Boolean(saved.pinned),
      text: typeof saved.text === "string" ? saved.text : "",
    }
  } catch {
    return fallback
  }
}

export function writeNote(state: NoteState): void {
  try {
    window.localStorage.setItem(NOTE_KEY, JSON.stringify(state))
  } catch {
    /* private mode: the note lives for this session only */
  }
}

/** Keeps the window inside the viewport after a resize or a move to a small screen. */
export function clampNote(state: NoteState): NoteState {
  if (typeof window === "undefined") return state
  const maxX = Math.max(0, window.innerWidth - state.w - 8)
  const maxY = Math.max(0, window.innerHeight - state.h - 8)
  return {
    ...state,
    x: Math.min(Math.max(0, state.x), maxX),
    y: Math.min(Math.max(0, state.y), maxY),
    w: Math.min(state.w, Math.max(MIN_W, window.innerWidth - 16)),
    h: Math.min(state.h, Math.max(MIN_H, window.innerHeight - 16)),
  }
}

export { MIN_H, MIN_W }
