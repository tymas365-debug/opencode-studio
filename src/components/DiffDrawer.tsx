import { useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { AnimatePresence, motion } from "motion/react"
import { Check, FileDiff as FileDiffIcon, MessageSquarePlus, RefreshCw, Send, Trash2, X } from "lucide-react"
import type { FileDiff } from "../lib/types"
import { t } from "../lib/i18n"
import { useDialog } from "../lib/useDialog"
import { local } from "../lib/local"


interface DiffDrawerProps {
  open: boolean
  sessionID?: string | null
  diffs: FileDiff[]
  loading: boolean
  onClose: () => void
  onRefresh: () => void
  /** Sends the collected review notes back into the composer. */
  onComment?: (text: string) => void
  /** Project folder used to revert a file. */
  cwd?: string
}

interface Note {
  id: string
  file: string
  line: number
  /** The line the reviewer pointed at: the agent gets the code, not just a number. */
  content: string
  text: string
}

const STATUS: Record<FileDiff["status"], { label: string; tone: string }> = {
  added: { label: t("новый"), tone: "text-ok" },
  deleted: { label: t("удалён"), tone: "text-bad" },
  modified: { label: t("изменён"), tone: "text-warn" },
}

const viewedKey = (sessionID: string | null | undefined) => `ocstudio.diffviewed:${sessionID ?? "none"}`

export function DiffDrawer({ open, sessionID, diffs, loading, onClose, onRefresh, onComment, cwd }: DiffDrawerProps) {
  const [rejecting, setRejecting] = useState<string | null>(null)
  const [rejectBusy, setRejectBusy] = useState<string | null>(null)
  const [split, setSplit] = useState(false)
  const [rejectNote, setRejectNote] = useState<string | null>(null)
  const additions = diffs.reduce((sum, item) => sum + item.additions, 0)
  const deletions = diffs.reduce((sum, item) => sum + item.deletions, 0)
  const panel = useDialog<HTMLElement>(open, onClose)
  const [viewed, setViewed] = useState<Set<string>>(new Set())
  const [notes, setNotes] = useState<Note[]>([])
  const [draft, setDraft] = useState<{ file: string; line: number; content: string } | null>(null)
  const [draftText, setDraftText] = useState("")

  // Which files were already reviewed: survives closing the drawer and a reload.
  useEffect(() => {
    if (!open) return
    let saved: string[] = []
    try {
      saved = JSON.parse(window.localStorage.getItem(viewedKey(sessionID)) || "[]")
    } catch {
      saved = []
    }
    setViewed(new Set(Array.isArray(saved) ? saved.filter((item) => typeof item === "string") : []))
    setNotes([])
    setDraft(null)
    setDraftText("")
  }, [open, sessionID])

  useEffect(() => {
    if (!open) return
    try {
      window.localStorage.setItem(viewedKey(sessionID), JSON.stringify([...viewed]))
    } catch {
      /* private mode */
    }
  }, [viewed, open, sessionID])

  const byFile = useMemo(() => {
    const map = new Map<string, Note[]>()
    for (const note of notes) {
      const list = map.get(note.file) ?? []
      list.push(note)
      map.set(note.file, list)
    }
    return map
  }, [notes])

  const addNote = () => {
    const text = draftText.trim()
    if (!draft || !text) return
    setNotes((current) => [
      ...current,
      { id: `${Date.now()}_${current.length}`, file: draft.file, line: draft.line, content: draft.content, text },
    ])
    setDraftText("")
    setDraft(null)
  }

  const sendNotes = () => {
    if (!notes.length || !onComment) return
    const body = notes
      .map((note) => {
        const line = note.content.trim().replace(/\s+/g, " ").slice(0, 120)
        return `- ${note.file}: «${line}» — ${note.text}`
      })
      .join("\n")
    onComment(`${t("Замечания по диффу:")}\n${body}`)
    setNotes([])
    onClose()
  }

  const reviewed = diffs.filter((diff) => viewed.has(diff.file)).length

  if (typeof document === "undefined") return null

  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]"
          />
          <motion.aside
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-label={t("Изменения файлов")}
            tabIndex={-1}
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 320, damping: 34 }}
            className="fixed right-0 top-0 z-50 flex h-dvh w-full max-w-[620px] flex-col border-l border-line bg-[#0b0910]/95 backdrop-blur-2xl outline-none"
          >
            <div className="flex items-center gap-3 border-b border-line px-5 py-4">
              <span className="grid size-8 place-items-center rounded-lg border border-line bg-white/[0.04] text-muted">
                <FileDiffIcon size={14} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] text-text">{t("Изменения сессии")}</div>
                <div className="mt-0.5 font-mono text-[11px] text-faint">
                  {diffs.length} {t(" файлов · ")}<span className="text-ok">+{additions}</span>{" "}
                  <span className="text-bad">−{deletions}</span>
                  {diffs.length > 0 && (
                    <>
                      {" · "}
                      <span className={reviewed === diffs.length ? "text-ok" : "text-warn/80"}>
                        {t("просмотрено {done}/{all}", { done: reviewed, all: diffs.length })}
                      </span>
                    </>
                  )}
                </div>
              </div>
              <button
                type="button"
                data-testid="diff-split"
                aria-pressed={split}
                onClick={() => setSplit((value) => !value)}
                className="h-8 shrink-0 rounded-lg border border-line px-2 text-[10.5px] text-muted transition-colors hover:border-white/25 hover:text-text"
              >
                {split ? t("Сверху вниз") : t("Рядом")}
              </button>
              <button
                type="button"
                onClick={onRefresh}
                className="grid size-8 place-items-center rounded-lg border border-line text-muted transition-colors hover:text-text"
                aria-label={t("Обновить изменения")}
              >
                <RefreshCw size={13} />
              </button>
              <button
                type="button"
                onClick={onClose}
                className="grid size-8 place-items-center rounded-lg border border-line text-muted transition-colors hover:text-text"
                aria-label={t("Закрыть")}
              >
                <X size={14} />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
              {loading && <p className="py-10 text-center text-[12.5px] text-faint">{t("Собираю диф…")}</p>}
              {!loading && diffs.length === 0 && (
                <div className="px-2 py-10 text-center">
                  <p className="text-[13px] text-text/85">{t("В этой сессии файлы ещё не менялись")}</p>
                  <p className="mx-auto mt-1.5 max-w-[46ch] text-[11.5px] leading-relaxed text-faint">
                    {t("Дифы появятся, как только агент тронет файлы в рабочей папке. Правки, сделанные до открытия студии, сюда не попадают.")}
                  </p>
                </div>
              )}
              <div className="space-y-3">
                {diffs.map((diff) => {
                  const status = STATUS[diff.status] ?? STATUS.modified
                  const isViewed = viewed.has(diff.file)
                  const fileNotes = byFile.get(diff.file) ?? []
                  return (
                    <details
                      key={diff.file}
                      className={`group overflow-hidden rounded-xl border border-line bg-white/[0.02] ${isViewed ? "opacity-60" : ""}`}
                    >
                      <summary className="flex cursor-pointer items-center gap-2 px-3 py-2.5 text-[12px]">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={isViewed}
                          aria-label={t("Пометить файл просмотренным")}
                          onClick={(event) => {
                            event.preventDefault()
                            setViewed((current) => {
                              const next = new Set(current)
                              if (next.has(diff.file)) next.delete(diff.file)
                              else next.add(diff.file)
                              return next
                            })
                          }}
                          className={`grid size-4 shrink-0 place-items-center rounded border transition-colors ${
                            isViewed ? "border-ok/60 bg-ok/20 text-ok" : "border-line text-transparent hover:border-white/30"
                          }`}
                        >
                          <Check size={10} />
                        </button>
                        <span className={`font-mono text-[10.5px] uppercase tracking-[0.12em] ${status.tone}`}>{status.label}</span>
                        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-text/85" title={diff.file}>
                          {diff.file}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-ok">+{diff.additions}</span>
                        <span className="shrink-0 font-mono text-[11px] text-bad">−{diff.deletions}</span>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.preventDefault()
                            event.stopPropagation()
                            setRejecting(diff.file)
                            setRejectNote(null)
                          }}
                          aria-label={t("Отклонить изменения в файле")}
                          title={t("Отклонить изменения в файле")}
                          className="shrink-0 rounded-md border border-line px-1.5 py-0.5 font-mono text-[10px] text-muted transition-colors hover:border-bad/40 hover:text-bad"
                        >
                          {t("Отклонить")}
                        </button>
                      </summary>

                      {rejecting === diff.file && (
                        <div className="flex flex-wrap items-center gap-2 border-t border-bad/25 bg-bad/[0.06] px-3 py-2 text-[11px] text-bad">
                          <span className="min-w-0 flex-1">
                            {t("Вернуть файл как было до правок агента? Это действие нельзя отменить.")}
                          </span>
                          <button
                            type="button"
                            disabled={!cwd || rejectBusy === diff.file}
                            onClick={async () => {
                              if (!cwd) return
                              setRejectBusy(diff.file)
                              try {
                                const result = await local.gitRestore(cwd, diff.file)
                                if (!result.ok) setRejectNote(result.error || t("Не удалось откатить файл"))
                                else {
                                  setRejecting(null)
                                  setRejectNote(null)
                                  onRefresh()
                                }
                              } catch (cause) {
                                setRejectNote(cause instanceof Error ? cause.message : t("Не удалось откатить файл"))
                              } finally {
                                setRejectBusy(null)
                              }
                            }}
                            className="h-6 shrink-0 rounded-md bg-bad px-2 text-[10.5px] font-medium text-black disabled:opacity-50"
                          >
                            {t("Да, откатить")}
                          </button>
                          <button
                            type="button"
                            onClick={() => setRejecting(null)}
                            className="h-6 shrink-0 rounded-md border border-line px-2 text-[10.5px] text-muted hover:text-text"
                          >
                            {t("Нет")}
                          </button>
                        </div>
                      )}
                      {rejectNote && <p className="border-t border-line px-3 py-1.5 font-mono text-[10.5px] text-bad">{rejectNote}</p>}

                      {split ? (
                        <div className="grid grid-cols-2 gap-px border-t border-line bg-line font-mono text-[10.5px] leading-relaxed" data-testid="diff-split-view">
                          <pre className="max-h-[420px] overflow-auto bg-black/40 px-2 py-2.5 whitespace-pre-wrap break-all text-bad/80">
                            {diff.patch
                              .split("\n")
                              .filter((line) => !line.startsWith("+"))
                              .map((line, index) => (
                                <div key={index} className={line.startsWith("@@") ? "text-accent/80" : ""}>
                                  {line || " "}
                                </div>
                              ))}
                          </pre>
                          <pre className="max-h-[420px] overflow-auto bg-black/40 px-2 py-2.5 whitespace-pre-wrap break-all text-ok/85">
                            {diff.patch
                              .split("\n")
                              .filter((line) => !line.startsWith("-"))
                              .map((line, index) => (
                                <div key={index} className={line.startsWith("@@") ? "text-accent/80" : ""}>
                                  {line || " "}
                                </div>
                              ))}
                          </pre>
                        </div>
                      ) : (
                      <pre className="max-h-[420px] overflow-auto border-t border-line bg-black/40 px-3 py-2.5 font-mono text-[11px] leading-relaxed">
                        {diff.patch.split("\n").map((line, index) => {
                          const tone = line.startsWith("+")
                            ? "text-ok/90"
                            : line.startsWith("-")
                              ? "text-bad/90"
                              : line.startsWith("@@")
                                ? "text-accent/80"
                                : "text-muted/80"
                          return (
                            <div
                              key={index}
                              onClick={() => {
                                setDraft({ file: diff.file, line: index + 1, content: line })
                                setDraftText("")
                              }}
                              title={t("Кликни, чтобы оставить замечание к строке")}
                              className={`group/line -mx-1 flex cursor-text gap-2 rounded px-1 hover:bg-white/[0.06] ${tone}`}
                            >
                              <span className="w-8 shrink-0 select-none text-right text-faint/50">{index + 1}</span>
                              <span className="min-w-0 flex-1 whitespace-pre-wrap break-all">{line || " "}</span>
                            </div>
                          )
                        })}
                      </pre>
                      )}

                      {draft?.file === diff.file && (
                        <div className="flex items-start gap-2 border-t border-line bg-accent/[0.05] px-3 py-2">
                          <span className="mt-1.5 shrink-0 font-mono text-[10.5px] text-accent">:{draft.line}</span>
                          <input
                            autoFocus
                            value={draftText}
                            onChange={(event) => setDraftText(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault()
                                addNote()
                              } else if (event.key === "Escape") {
                                event.preventDefault()
                                setDraft(null)
                              }
                            }}
                            placeholder={t("Что поправить в этой строке?")}
                            className="h-7 min-w-0 flex-1 rounded-md border border-line bg-black/30 px-2 text-[11.5px] text-text outline-none placeholder:text-faint focus:border-accent/50"
                          />
                          <button
                            type="button"
                            onClick={addNote}
                            className="h-7 shrink-0 rounded-md bg-accent px-2.5 text-[11px] font-medium text-on-accent"
                          >
                            {t("добавить")}
                          </button>
                        </div>
                      )}

                      {fileNotes.length > 0 && (
                        <div className="space-y-1 border-t border-line px-3 py-2">
                          {fileNotes.map((note) => (
                            <div key={note.id} className="flex items-start gap-2 text-[11.5px] text-text/80">
                              <MessageSquarePlus size={11} className="mt-0.5 shrink-0 text-accent" />
                              <span className="shrink-0 font-mono text-[10.5px] text-accent">:{note.line}</span>
                              <span className="min-w-0 flex-1">{note.text}</span>
                              <button
                                type="button"
                                onClick={() => setNotes((current) => current.filter((item) => item.id !== note.id))}
                                aria-label={t("Удалить замечание")}
                                className="grid size-5 shrink-0 place-items-center rounded text-faint transition-colors hover:text-bad"
                              >
                                <Trash2 size={10} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </details>
                  )
                })}
              </div>
            </div>

            {notes.length > 0 && (
              <div className="flex items-center gap-2 border-t border-line bg-white/[0.03] px-4 py-3">
                <span className="min-w-0 flex-1 text-[11.5px] text-muted">
                  {t("Замечаний: {n}", { n: notes.length })}
                </span>
                <button
                  type="button"
                  onClick={() => setNotes([])}
                  className="h-8 shrink-0 rounded-lg border border-line px-2.5 text-[11.5px] text-muted transition-colors hover:text-text"
                >
                  {t("очистить")}
                </button>
                <button
                  type="button"
                  onClick={sendNotes}
                  className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3 text-[11.5px] font-medium text-on-accent"
                >
                  <Send size={11} />
                  {t("в чат")}
                </button>
              </div>
            )}
          </motion.aside>
        </>
      )}
    </AnimatePresence>,
    document.body,
  )
}
