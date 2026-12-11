import { useEffect, useRef, useState } from "react"
import { NotebookPen, Pin, PinOff, SquareArrowOutUpRight, X } from "lucide-react"
import { t } from "../lib/i18n"
import { MIN_H, MIN_W, clampNote, readNote, writeNote, type NoteState } from "../lib/notepad"

/**
 * A notepad that floats over the app: drag it by the header, resize from the
 * corner, pin it when it sits where it belongs. The text is saved on every
 * keystroke, so nothing depends on pressing "save".
 */
export function NotePad({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [note, setNote] = useState<NoteState>(readNote)
  const drag = useRef<{ mode: "move" | "size"; x: number; y: number; note: NoteState } | null>(null)
  const [dragging, setDragging] = useState(false)

  // A window resize must not leave the note half outside the screen.
  useEffect(() => {
    if (!open) return
    const onResize = () => setNote((current) => clampNote(current))
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
  }, [open])

  useEffect(() => {
    if (!open) return
    setNote((current) => clampNote(current))
  }, [open])

  useEffect(() => {
    if (!open) return
    writeNote(note)
  }, [note, open])

  // The note window opened from the shell edits the same record.
  useEffect(() => {
    if (!open) return
    const onStorage = (event: StorageEvent) => {
      if (event.key !== "ocstudio.note" || !event.newValue) return
      try {
        const saved = JSON.parse(event.newValue) as Partial<NoteState>
        if (typeof saved.text === "string") setNote((current) => ({ ...current, text: saved.text as string }))
      } catch {
        /* another tab wrote something unexpected */
      }
    }
    window.addEventListener("storage", onStorage)
    return () => window.removeEventListener("storage", onStorage)
  }, [open])

  useEffect(() => {
    if (!dragging) return
    const move = (event: PointerEvent) => {
      const current = drag.current
      if (!current) return
      const dx = event.clientX - current.x
      const dy = event.clientY - current.y
      if (current.mode === "move") {
        setNote(clampNote({ ...current.note, x: current.note.x + dx, y: current.note.y + dy }))
        return
      }
      setNote(
        clampNote({
          ...current.note,
          w: Math.max(MIN_W, current.note.w + dx),
          h: Math.max(MIN_H, current.note.h + dy),
        }),
      )
    }
    const up = () => {
      drag.current = null
      setDragging(false)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", up)
    return () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", up)
    }
  }, [dragging])

  const start = (mode: "move" | "size") => (event: React.PointerEvent) => {
    if (note.pinned) return
    if (event.button !== 0) return
    event.preventDefault()
    drag.current = { mode, x: event.clientX, y: event.clientY, note }
    setDragging(true)
  }

  if (!open) return null

  return (
    <section
      role="dialog"
      aria-label={t("Блокнот")}
      style={{ left: note.x, top: note.y, width: note.w, height: note.h }}
      className={`fixed z-[60] flex flex-col overflow-hidden rounded-2xl border bg-[#0d0b13]/97 shadow-[0_30px_70px_-30px_rgba(0,0,0,0.95)] backdrop-blur-2xl ${
        note.pinned ? "border-accent/30" : "border-line"
      }`}
    >
      <header
        onPointerDown={start("move")}
        className={`flex shrink-0 items-center gap-2 border-b border-line/70 px-2.5 py-1.5 ${
          note.pinned ? "cursor-default" : "cursor-grab active:cursor-grabbing"
        }`}
      >
        <NotebookPen size={12} className="shrink-0 text-accent/80" />
        <span className="min-w-0 flex-1 truncate font-mono text-[10.5px] uppercase tracking-[0.12em] text-faint">
          {t("блокнот")}
        </span>
        <button
          type="button"
          onClick={() => setNote((current) => ({ ...current, pinned: !current.pinned }))}
          aria-pressed={note.pinned}
          aria-label={note.pinned ? t("Открепить и разрешить перемещение") : t("Закрепить на месте")}
          title={note.pinned ? t("Открепить") : t("Закрепить на месте")}
          className={`grid size-6 place-items-center rounded transition-colors ${
            note.pinned ? "text-accent" : "text-faint hover:text-text"
          }`}
        >
          {note.pinned ? <Pin size={11} fill="currentColor" /> : <PinOff size={11} />}
        </button>
        <button
          type="button"
          onClick={() => {
            const shell = (window as unknown as { studio?: { openNote?: () => void } }).studio
            if (shell?.openNote) shell.openNote()
            else window.open("/note", "studio-note", "width=460,height=560")
          }}
          aria-label={t("Открыть в отдельном окне")}
          title={t("Открыть в отдельном окне поверх всех")}
          className="grid size-6 place-items-center rounded text-faint transition-colors hover:text-text"
        >
          <SquareArrowOutUpRight size={11} />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("Закрыть блокнот")}
          title={t("Закрыть")}
          className="grid size-6 place-items-center rounded text-faint transition-colors hover:text-bad"
        >
          <X size={12} />
        </button>
      </header>

      <textarea
        value={note.text}
        onChange={(event) => setNote((current) => ({ ...current, text: event.target.value }))}
        placeholder={t("Здесь можно писать: ссылки, пути, что не забыть. Сохраняется само.")}
        aria-label={t("Текст заметки")}
        spellCheck={false}
        className="min-h-0 flex-1 resize-none bg-transparent px-3 py-2.5 font-mono text-[12px] leading-relaxed text-text outline-none placeholder:text-faint"
      />

      <span
        aria-hidden="true"
        onPointerDown={start("size")}
        className={`absolute bottom-0 right-0 size-4 ${note.pinned ? "cursor-default" : "cursor-nwse-resize"}`}
      >
        <svg viewBox="0 0 16 16" className="size-4 text-faint/70">
          <path d="M15 9 L9 15 M15 13 L13 15" stroke="currentColor" strokeWidth="1.2" fill="none" />
        </svg>
      </span>
    </section>
  )
}
