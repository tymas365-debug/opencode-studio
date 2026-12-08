import { useEffect, useRef, useState } from "react"
import { Loader2, Square, Trash2, X } from "lucide-react"
import { local } from "../lib/local"
import { t } from "../lib/i18n"


const MAX_LINES = 1500
const POLL_MS = 350

/**
 * A console, not a terminal: one persistent shell whose stdout/stderr are piped
 * through the local API. Commands and long jobs work; full-screen TUI programs
 * need a real pty, which this build does not ship.
 */
export function ConsolePanel({ directory, onClose }: { directory: string; onClose: () => void }) {
  const [id, setId] = useState<string | null>(null)
  const [lines, setLines] = useState<{ n: number; text: string }[]>([])
  const [tail, setTail] = useState("")
  const [status, setStatus] = useState("starting")
  const [value, setValue] = useState("")
  const [error, setError] = useState<string | null>(null)
  const since = useRef(0)
  const scroller = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let alive = true
    let timer: number | undefined
    let current: string | null = null

    void local
      .consoleStart(directory)
      .then((started) => {
        if (!alive) {
          void local.consoleStop(started.id).catch(() => undefined)
          return
        }
        current = started.id
        setId(started.id)
        setStatus("running")
        input.current?.focus()

        timer = window.setInterval(() => {
          void local
            .consoleOutput(started.id, since.current)
            .then((chunk) => {
              if (!alive) return
              since.current = chunk.next
              setStatus(chunk.status)
              setTail(chunk.tail)
              if (chunk.lines.length) {
                setLines((existing) => {
                  const next = existing.concat(chunk.lines)
                  return next.length > MAX_LINES ? next.slice(next.length - MAX_LINES) : next
                })
              }
            })
            .catch((reason) => {
              if (alive) setError(reason instanceof Error ? reason.message : String(reason))
            })
        }, POLL_MS)
      })
      .catch((reason) => {
        if (alive) {
          setError(reason instanceof Error ? reason.message : String(reason))
          setStatus("failed")
        }
      })

    return () => {
      alive = false
      if (timer) window.clearInterval(timer)
      if (current) void local.consoleStop(current).catch(() => undefined)
    }
  }, [directory])

  useEffect(() => {
    if (!pinned.current) return
    const node = scroller.current
    node?.scrollTo({ top: node.scrollHeight })
  }, [lines.length, tail])

  const send = () => {
    const text = value.trim()
    if (!id || !text) return
    setValue("")
    pinned.current = true
    void local.consoleInput(id, text).then((result) => {
      if (!result.ok) setError(t("Консоль уже закрыта"))
    })
  }

  return (
    <div className="border-t border-line/70 bg-black/25">
      <div className="flex items-center gap-2 px-4 py-1.5">
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-faint">{t("консоль")}</span>
        <span
          className={`font-mono text-[10.5px] ${status === "running" ? "text-ok" : status.startsWith("exited") ? "text-muted" : "text-warn"}`}
        >
          {status === "running" ? t("работает") : status}
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-[10.5px] text-faint" title={directory}>
          {directory}
        </span>
        <button
          type="button"
          onClick={() => {
            setLines([])
            setTail("")
            pinned.current = true
          }}
          title={t("Очистить вывод")}
          aria-label={t("Очистить вывод")}
          className="grid size-6 place-items-center rounded-md border border-line text-muted transition-colors hover:text-text"
        >
          <Trash2 size={11} />
        </button>
        <button
          type="button"
          onClick={() => {
            if (id) void local.consoleStop(id).catch(() => undefined)
            setStatus("stopped")
            setId(null)
          }}
          disabled={!id}
          title={t("Остановить консоль")}
          aria-label={t("Остановить консоль")}
          className="grid size-6 place-items-center rounded-md border border-line text-muted transition-colors hover:border-bad/40 hover:text-bad disabled:opacity-40"
        >
          <Square size={9} fill="currentColor" />
        </button>
        <button
          type="button"
          onClick={onClose}
          title={t("Закрыть консоль")}
          aria-label={t("Закрыть консоль")}
          className="grid size-6 place-items-center rounded-md border border-line text-muted transition-colors hover:text-text"
        >
          <X size={11} />
        </button>
      </div>

      <div
        ref={scroller}
        onScroll={(event) => {
          const node = event.currentTarget
          pinned.current = node.scrollHeight - node.scrollTop - node.clientHeight < 60
        }}
        role="log"
        aria-label={t("Вывод консоли")}
        className="scroll-area max-h-[240px] min-h-[96px] overflow-y-auto border-y border-line/50 px-4 py-2 font-mono text-[11px] leading-[1.5] text-text/80"
      >
        {lines.length === 0 && !tail && (
          <p className="text-faint">{t("Пусто. Команда запускается в папке студии, Enter — выполнить.")}</p>
        )}
        {lines.map((line) => (
          <div key={line.n} className={line.text.startsWith("> ") ? "text-accent/80" : "whitespace-pre-wrap break-all"}>
            {line.text || "\u00a0"}
          </div>
        ))}
        {tail && <div className="whitespace-pre-wrap break-all text-text/60">{tail}</div>}
      </div>

      <div className="flex items-center gap-2 px-4 py-2">
        <span className="font-mono text-[11px] text-accent/80">&gt;</span>
        <input
          ref={input}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault()
              send()
            }
          }}
          disabled={!id || status !== "running"}
          placeholder={status === "running" ? t("команда") : t("консоль остановлена")}
          aria-label={t("Команда для консоли")}
          spellCheck={false}
          autoComplete="off"
          className="h-7 min-w-0 flex-1 rounded-md border border-line-field bg-black/30 px-2 font-mono text-[11.5px] text-text outline-none placeholder:text-faint focus:border-accent/60 disabled:opacity-50"
        />
        <button
          type="button"
          onClick={send}
          disabled={!id || status !== "running" || !value.trim()}
          className="h-7 shrink-0 rounded-md bg-accent px-2.5 text-[11px] font-medium text-on-accent disabled:opacity-40"
        >
          {t("Выполнить")}
        </button>
      </div>

      {error && <p className="border-t border-bad/20 bg-bad/[0.06] px-4 py-1 font-mono text-[10.5px] text-bad">{error}</p>}
      {status !== "running" && status !== "starting" && (
        <p className="flex items-center gap-1.5 border-t border-line/50 px-4 py-1 font-mono text-[10.5px] text-faint">
          <Loader2 size={10} /> {t("Процесс завершён — закрой и открой консоль заново.")}
        </p>
      )}
    </div>
  )
}
