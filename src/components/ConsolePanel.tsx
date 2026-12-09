import { useEffect, useRef, useState } from "react"
import type { Terminal } from "@xterm/xterm"
import { Loader2, Square, Trash2, X } from "lucide-react"
import "@xterm/xterm/css/xterm.css"
import { local } from "../lib/local"
import { t } from "../lib/i18n"


const MAX_LINES = 1500
const POLL_MS = 350

interface Session {
  id: string
  pty: boolean
}

/**
 * Console panel under the chat. With node-pty available it is a real terminal
 * (xterm.js, colours, interactive prompts, resize); without the native module it
 * degrades to a plain shell with line-buffered output.
 */
export function ConsolePanel({ directory, onClose }: { directory: string; onClose: () => void }) {
  const [session, setSession] = useState<Session | null>(null)
  const [status, setStatus] = useState("starting")
  const [error, setError] = useState<string | null>(null)
  const [clearSignal, setClearSignal] = useState(0)

  useEffect(() => {
    let alive = true
    let current: string | null = null

    void local
      .consoleStart(directory)
      .then((started) => {
        if (!alive) {
          void local.consoleStop(started.id).catch(() => undefined)
          return
        }
        current = started.id
        setSession({ id: started.id, pty: started.pty })
        setStatus("running")
      })
      .catch((reason) => {
        if (!alive) return
        setStatus("failed")
        setError(reason instanceof Error ? reason.message : String(reason))
      })

    return () => {
      alive = false
      if (current) void local.consoleStop(current).catch(() => undefined)
    }
  }, [directory])

  const stop = () => {
    if (session) void local.consoleStop(session.id).catch(() => undefined)
    setSession(null)
    setStatus("stopped")
  }

  // The shell reports raw states; the panel speaks the UI language.
  const statusLabel = (value: string) => {
    if (value === "running") return t("работает")
    if (value === "starting") return t("запуск…")
    if (value === "stopped") return t("остановлена")
    if (value === "failed") return t("ошибка")
    const exited = /^exited (\d+)$/.exec(value)
    return exited ? t("завершена с кодом {code}", { code: exited[1] }) : value
  }

  return (
    <div className="border-t border-line/70 bg-black/25">
      <div className="flex items-center gap-2 px-4 py-1.5">
        <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-faint">{t("консоль")}</span>
        <span
          className={`font-mono text-[10.5px] ${
            status === "running" ? "text-ok" : status.startsWith("exited") ? "text-muted" : "text-warn"
          }`}
        >
          {statusLabel(status)}
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-[10.5px] text-faint" title={directory}>
          {directory}
        </span>
        <button
          type="button"
          onClick={() => setClearSignal((value) => value + 1)}
          title={t("Очистить вывод")}
          aria-label={t("Очистить вывод")}
          className="grid size-6 place-items-center rounded-md border border-line text-muted transition-colors hover:text-text"
        >
          <Trash2 size={11} />
        </button>
        <button
          type="button"
          onClick={stop}
          disabled={!session}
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

      {session?.pty ? (
        <PtyView id={session.id} onStatus={setStatus} clearSignal={clearSignal} />
      ) : session ? (
        <LineView id={session.id} onStatus={setStatus} clearSignal={clearSignal} />
      ) : (
        <p className="border-y border-line/50 px-4 py-6 text-center font-mono text-[11px] text-faint">
          {status === "failed" ? t("Консоль не запустилась") : t("Запускаю оболочку…")}
        </p>
      )}

      {error && <p className="border-t border-bad/20 bg-bad/[0.06] px-4 py-1 font-mono text-[10.5px] text-bad">{error}</p>}
      {session && status !== "running" && (
        <p className="flex items-center gap-1.5 border-t border-line/50 px-4 py-1 font-mono text-[10.5px] text-faint">
          <Loader2 size={10} /> {t("Процесс завершён — закрой и открой консоль заново.")}
        </p>
      )}
    </div>
  )
}

function PtyView({ id, onStatus, clearSignal }: { id: string; onStatus: (status: string) => void; clearSignal: number }) {
  const host = useRef<HTMLDivElement>(null)
  const term = useRef<Terminal | null>(null)

  useEffect(() => {
    let alive = true
    let timer = 0
    let observer: ResizeObserver | null = null
    let cleanup: (() => void) | null = null
    let offset = 0

    void (async () => {
      const { Terminal } = await import("@xterm/xterm")
      if (!alive || !host.current) return
      const terminal = new Terminal({
        fontFamily: '"Cascadia Mono", "JetBrains Mono", ui-monospace, monospace',
        fontSize: 11.5,
        lineHeight: 1.35,
        cursorBlink: true,
        scrollback: 4000,
        theme: {
          background: "#08060c",
          foreground: "#d9d6e2",
          cursor: "#ff3d6e",
          selectionBackground: "rgba(255,61,110,0.28)",
          black: "#1b1824",
          red: "#ff5d6c",
          green: "#4fd1c5",
          yellow: "#ffd166",
          blue: "#7aa2f7",
          magenta: "#bb9af7",
          cyan: "#7dd3fc",
          white: "#e7e5ee",
        },
      })
      terminal.open(host.current)
      terminal.focus()
      term.current = terminal

      const data = terminal.onData((input) => {
        void local.consoleInput(id, input, true).catch(() => undefined)
      })

      const resize = () => {
        if (!host.current) return
        const rect = host.current.getBoundingClientRect()
        // No fit addon: a monospace cell is ~7.2 × 15.5 px at this size.
        const cols = Math.max(20, Math.floor(rect.width / 7.2))
        const rows = Math.max(4, Math.floor(rect.height / 15.5))
        terminal.resize(cols, rows)
        void local.consoleResize(id, cols, rows).catch(() => undefined)
      }

      resize()
      observer = new ResizeObserver(resize)
      observer.observe(host.current)

      timer = window.setInterval(() => {
        void local
          .consoleOutput(id, offset, true)
          .then((chunk) => {
            if (!alive) return
            offset = chunk.offset ?? offset
            onStatus(chunk.status)
            if (chunk.chunk) terminal.write(chunk.chunk)
          })
          .catch(() => undefined)
      }, 180)

      cleanup = () => data.dispose()
    })().catch((reason) => setTerminalError(reason))

    function setTerminalError(reason: unknown) {
      onStatus(`failed: ${reason instanceof Error ? reason.message : String(reason)}`)
    }

    return () => {
      alive = false
      window.clearInterval(timer)
      observer?.disconnect()
      cleanup?.()
      term.current?.dispose()
      term.current = null
    }
  }, [id, onStatus])

  useEffect(() => {
    if (!clearSignal) return
    term.current?.clear()
  }, [clearSignal])

  return (
    <div
      ref={host}
      role="group"
      aria-label={t("Вывод консоли")}
      className="h-[220px] overflow-hidden border-y border-line/50 bg-[#08060c] px-2 py-1"
    />
  )
}

function LineView({ id, onStatus, clearSignal }: { id: string; onStatus: (status: string) => void; clearSignal: number }) {
  const [lines, setLines] = useState<{ n: number; text: string }[]>([])
  const [tail, setTail] = useState("")
  const [value, setValue] = useState("")
  const since = useRef(0)
  const scroller = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let alive = true
    const timer = window.setInterval(() => {
      void local
        .consoleOutput(id, since.current)
        .then((chunk) => {
          if (!alive) return
          since.current = chunk.next ?? since.current
          onStatus(chunk.status)
          setTail(chunk.tail ?? "")
          if (chunk.lines?.length) {
            setLines((existing) => {
              const next = existing.concat(chunk.lines ?? [])
              return next.length > MAX_LINES ? next.slice(next.length - MAX_LINES) : next
            })
          }
        })
        .catch(() => undefined)
    }, POLL_MS)
    input.current?.focus()
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [id, onStatus])

  useEffect(() => {
    if (!clearSignal) return
    setLines([])
    setTail("")
    since.current = 0
    pinned.current = true
  }, [clearSignal])

  useEffect(() => {
    if (!pinned.current) return
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight })
  }, [lines.length, tail])

  const send = () => {
    const text = value.trim()
    if (!text) return
    setValue("")
    pinned.current = true
    void local.consoleInput(id, text)
  }

  return (
    <>
      <div
        ref={scroller}
        onScroll={(event) => {
          const node = event.currentTarget
          pinned.current = node.scrollHeight - node.scrollTop - node.clientHeight < 60
        }}
        role="log"
        aria-label={t("Вывод консоли")}
        className="scroll-area max-h-[220px] min-h-[96px] overflow-y-auto border-y border-line/50 px-4 py-2 font-mono text-[11px] leading-[1.5] text-text/80"
      >
        {lines.length === 0 && !tail && (
          <p className="text-faint">{t("Пусто. Команда запускается в папке студии, Enter — выполнить.")}</p>
        )}
        {lines.map((line) => (
          <div key={line.n} className="whitespace-pre-wrap break-all">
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
          placeholder={t("команда")}
          aria-label={t("Команда для консоли")}
          spellCheck={false}
          autoComplete="off"
          className="h-7 min-w-0 flex-1 rounded-md border border-line-field bg-black/30 px-2 font-mono text-[11.5px] text-text outline-none placeholder:text-faint focus:border-accent/60"
        />
        <button
          type="button"
          onClick={send}
          disabled={!value.trim()}
          className="h-7 shrink-0 rounded-md bg-accent px-2.5 text-[11px] font-medium text-on-accent disabled:opacity-40"
        >
          {t("Выполнить")}
        </button>
      </div>
    </>
  )
}
