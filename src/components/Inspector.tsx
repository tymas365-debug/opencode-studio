import { Check, Copy, Download, Terminal } from "lucide-react"
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react"
import { clock, compact, duration, money, shortenPath } from "../lib/format"
import { api, type ContextUsage } from "../lib/api"
import { queueCompose } from "../lib/composeQueue"
import type { MessageInfo, ModelInfo, ModelRef, SessionActivity, SessionInfo, SessionStatus } from "../lib/types"
import { t } from "../lib/i18n"


interface InspectorProps {
  session: SessionInfo | null
  models: ModelInfo[]
  fallbackModel: ModelRef | null
  contextUsed: number
  status: SessionStatus
  messages?: MessageInfo[]
  onCompact?: () => void
  sessions?: SessionInfo[]
  activity?: Record<string, SessionActivity>
  onOpenSession?: (id: string) => void
  onStopSession?: (id: string) => void
}

/** Width of the right hand Inspector, remembered between runs like the browser pane. */
const WIDTH_STORAGE = "ocstudio.inspectorWidth"
const MIN_WIDTH = 240
const MIN_CHAT_WIDTH = 420

function clampWidth(value: number): number {
  if (typeof window === "undefined") return Math.round(value)
  const viewport = window.innerWidth
  const padding = viewport >= 1280 ? 64 : 48
  const sessions = viewport >= 1024 ? 286 + 12 : 0
  const available = viewport - padding - sessions - 12
  const maximum = Math.max(MIN_WIDTH, Math.min(760, available - MIN_CHAT_WIDTH))
  return Math.round(Math.min(maximum, Math.max(MIN_WIDTH, value)))
}

function defaultWidth(): number {
  if (typeof window === "undefined") return 300
  return clampWidth(window.innerWidth >= 1600 ? 340 : 300)
}

function savedWidth(): number {
  try {
    const value = Number(window.localStorage.getItem(WIDTH_STORAGE))
    if (Number.isFinite(value) && value > 0) return clampWidth(value)
  } catch {
    /* private mode */
  }
  return defaultWidth()
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <span className="shrink-0 text-[11.5px] text-faint">{label}</span>
      <span className={`min-w-0 truncate text-right text-[11.5px] text-text/85 ${mono ? "font-mono" : ""}`} title={value}>
        {value}
      </span>
    </div>
  )
}

const STATUS_LABEL: Record<SessionStatus, { text: string; tone: string }> = {
  idle: { text: t("ожидает"), tone: "text-ok" },
  busy: { text: t("выполняется"), tone: "text-warn" },
  retry: { text: t("повтор"), tone: "text-warn" },
  unknown: { text: "—", tone: "text-faint" },
}

export function Inspector({
  session,
  models,
  fallbackModel,
  contextUsed,
  status,
  messages = [],
  onCompact,
  sessions = [],
  activity = {},
  onOpenSession,
  onStopSession,
}: InspectorProps) {
  const [copied, setCopied] = useState(false)
  const [contextOpen, setContextOpen] = useState(false)
  const [usage, setUsage] = useState<ContextUsage | null>(null)
  const [terminal, setTerminal] = useState<string | null>(null)
  const [terminalBusy, setTerminalBusy] = useState(false)
  const [width, setWidth] = useState(savedWidth)
  const widthRef = useRef(width)
  widthRef.current = width
  const drag = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null)
  const [resizing, setResizing] = useState(false)

  // The window can change size while the Inspector is open: keep the split usable.
  useEffect(() => {
    const onResize = () => setWidth((current) => clampWidth(current))
    window.addEventListener("resize", onResize)
    return () => {
      window.removeEventListener("resize", onResize)
      document.body.style.cursor = ""
      document.body.style.userSelect = ""
    }
  }, [])

  const rememberWidth = (value: number) => {
    try {
      window.localStorage.setItem(WIDTH_STORAGE, String(value))
    } catch {
      /* private mode */
    }
  }

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: widthRef.current }
    setResizing(true)
    document.body.style.cursor = "col-resize"
    document.body.style.userSelect = "none"
  }

  const moveResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    const next = clampWidth(current.startWidth + (current.startX - event.clientX))
    widthRef.current = next
    setWidth(next)
  }

  const endResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    drag.current = null
    setResizing(false)
    document.body.style.cursor = ""
    document.body.style.userSelect = ""
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      /* capture already released */
    }
    rememberWidth(widthRef.current)
  }

  const resizeByKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
    event.preventDefault()
    const step = event.shiftKey ? 64 : 24
    const next = clampWidth(widthRef.current + (event.key === "ArrowLeft" ? step : -step))
    widthRef.current = next
    setWidth(next)
    rememberWidth(next)
  }

  const resetWidth = () => {
    const next = defaultWidth()
    widthRef.current = next
    setWidth(next)
    rememberWidth(next)
  }

  const resizeHandle = (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t("Изменить ширину правой панели")}
      aria-valuenow={Math.round(width)}
      aria-valuemin={MIN_WIDTH}
      aria-valuemax={clampWidth(9999)}
      tabIndex={0}
      data-testid="inspector-resize"
      title={t("Потяни, чтобы изменить ширину · двойной клик — сбросить")}
      onPointerDown={startResize}
      onPointerMove={moveResize}
      onPointerUp={endResize}
      onPointerCancel={endResize}
      onKeyDown={resizeByKey}
      onDoubleClick={resetWidth}
      className="group absolute inset-y-0 -left-2 z-20 w-4 cursor-col-resize touch-none select-none outline-none"
    >
      <span
        className={`absolute inset-y-2 left-1/2 w-[3px] -translate-x-1/2 rounded-full transition-colors ${
          resizing ? "bg-accent/80" : "bg-transparent group-hover:bg-accent/60 group-focus-visible:bg-accent/60"
        }`}
      />
    </div>
  )

  // Exact context breakdown from the service (system prompt, tools, messages).
  useEffect(() => {
    if (!contextOpen || !session?.id || usage) return
    let alive = true
    void api
      .contextUsage(session.id)
      .then((answer) => {
        if (alive) setUsage(answer.data ?? null)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [contextOpen, session?.id, usage])

  const loadTerminal = () => {
    if (!session?.id) return
    setTerminalBusy(true)
    void api
      .sessionTerminal(session.id, 24)
      .then((answer) => setTerminal(answer.data?.screen?.text ?? t("Терминал агента пока пуст")))
      .catch((cause) => setTerminal(cause instanceof Error ? cause.message : String(cause)))
      .finally(() => setTerminalBusy(false))
  }

  const context = useMemo(() => {
    const assistant = messages.filter((message) => message.type === "assistant")
    const last = [...assistant].reverse().find((message) => message.tokens)
    const tools = assistant.reduce(
      (sum, message) => sum + (message.content ?? []).filter((part) => part.type === "tool").length,
      0,
    )
    const files = assistant.reduce(
      (sum, message) => sum + (message.content ?? []).filter((part) => part.type === "file").length,
      0,
    )
    const growth = assistant
      .filter((message) => message.tokens)
      .slice(-16)
      .map((message) => (message.tokens?.input ?? 0) + (message.tokens?.cache?.read ?? 0))
    const lastUser = [...messages].reverse().find((message) => message.type === "user")
    return {
      messages: messages.length,
      assistant: assistant.length,
      tools,
      files,
      last,
      growth,
      lastUserAt: lastUser?.time?.created ?? null,
    }
  }, [messages])

  if (!session) {
    return (
      <div className="relative hidden shrink-0 xl:flex" style={{ width }}>
        <aside className="flex min-h-0 w-full flex-col gap-3 overflow-y-auto pb-1">
          <div className="glass shrink-0 rounded-2xl p-5">
            <div className="eyebrow">{t("инспектор")}</div>
            <p className="mt-3 text-[12.5px] leading-relaxed text-faint">
              {t(" Выбери сессию, чтобы увидеть модель, токены, стоимость и папку проекта. ")}</p>
          </div>
        </aside>
        {resizeHandle}
      </div>
    )
  }

  const modelRef = session.model ?? fallbackModel
  const model = models.find((item) => item.id === modelRef?.id && item.providerID === modelRef?.providerID)
  const tokens = session.tokens ?? {}
  const statusInfo = STATUS_LABEL[status]
  const total = (tokens.input ?? 0) + (tokens.output ?? 0)
  const children = sessions.filter((item) => item.parentID === session.id)

  return (
    <div className="relative hidden shrink-0 xl:flex" style={{ width }}>
      <aside data-testid="inspector-pane" className="scroll-area flex min-h-0 w-full flex-col gap-3 overflow-y-auto pb-1 pr-0.5">
      <div className="glass shrink-0 rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <span className="eyebrow">{t("сессия")}</span>
          <span className={`flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.12em] ${statusInfo.tone}`}>
            <span className={`size-1 rounded-full bg-current ${status === "busy" ? "pulse-dot" : ""}`} />
            {statusInfo.text}
          </span>
        </div>
        <h2 className="mt-2.5 line-clamp-2 text-[14px] font-medium leading-snug text-text">
          {session.title?.trim() || t("Без названия")}
        </h2>
        <div className="mt-1 flex items-center gap-1.5">
          <span className="font-mono text-[10.5px] text-faint">{session.id.slice(0, 18)}…</span>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(session.id).then(() => {
                setCopied(true)
                window.setTimeout(() => setCopied(false), 1400)
              })
            }}
            className="grid size-6 place-items-center rounded text-faint transition-colors hover:text-text"
            aria-label={t("Скопировать ID сессии")}
          >
            {copied ? <Check size={11} className="text-ok" /> : <Copy size={11} />}
          </button>
        </div>

        <div className="my-3 hairline" />

        <Row label={t("Модель")} value={model?.name || modelRef?.id || "—"} />
        <Row label={t("Агент")} value={session.agent || "build"} />
        <Row label={t("Папка")} value={shortenPath(session.location?.directory)} mono />
        <Row label={t("Длительность")} value={duration(session.time.created, session.time.updated)} />
        <Row label={t("Обновлена")} value={clock(session.time.updated)} />
      </div>

      <div className="glass shrink-0 rounded-2xl p-4">
        <div className="eyebrow">{t("токены")}</div>
        <div className="mt-2.5">
          <Row label={t("вход")} value={compact(tokens.input)} mono />
          <Row label={t("выход")} value={compact(tokens.output)} mono />
          <Row label={t("рассуждения")} value={compact(tokens.reasoning)} mono />
          <Row label={t("из кэша (не в итоге)")} value={compact(tokens.cache?.read)} mono />
        </div>
        <div className="my-3 hairline" />
        <div className="flex items-end justify-between">
          <div>
            <div className="text-[11px] uppercase tracking-[0.12em] text-faint">{t("итого")}</div>
            <div className="font-display text-[20px] leading-tight text-text">{compact(total)}</div>
          </div>
          <div className="text-right">
            <div className="text-[11px] uppercase tracking-[0.12em] text-faint">{t("стоимость")}</div>
            <div className="font-mono text-[13px] text-text/85" title={(session.cost ?? 0) > 0 ? undefined : t("провайдер не отдаёт цену")}>
              {(session.cost ?? 0) > 0 ? money(session.cost) : "—"}
            </div>
          </div>
        </div>
        {model?.limit?.context ? (
          <div className="mt-3">
            <div className="h-1 overflow-hidden rounded-full bg-white/[0.07]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-accent to-accent-soft"
                style={{ width: `${Math.min(100, (contextUsed / model.limit.context) * 100).toFixed(1)}%` }}
              />
            </div>
            <div className="mt-1.5 flex justify-between font-mono text-[10.5px] text-faint">
              <span>{t("контекст")}</span>
              <span>
                {compact(contextUsed)} / {compact(model.limit.context)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setContextOpen((value) => !value)}
              aria-expanded={contextOpen}
              className="mt-2 w-full rounded-lg border border-line px-2 py-1 text-left text-[10.5px] text-muted transition-colors hover:border-white/25 hover:text-text"
            >
              {contextOpen ? t("Скрыть разбор контекста") : t("Разбор контекста")}
            </button>
            {contextOpen && (
              <div className="mt-2 rounded-lg border border-line bg-black/20 p-2.5" data-testid="context-breakdown">
                {usage?.buckets && usage.buckets.length > 0 && (
                  <div className="mb-2 space-y-1" data-testid="context-exact">
                    <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.12em] text-faint">
                      <span>{t("точный контекст")}</span>
                      <span>{compact(usage.estimatedTotal ?? usage.window?.measured ?? 0)}</span>
                    </div>
                    {usage.buckets.map((bucket, index) => {
                      const max = Math.max(1, ...usage.buckets!.map((item) => item.tokens ?? 0))
                      return (
                        <div key={bucket.id ?? index} className="font-mono text-[10px] text-muted" title={`${bucket.id}: ${compact(bucket.tokens ?? 0)}`}>
                          <div className="flex justify-between">
                            <span>{bucket.id}</span>
                            <span>{compact(bucket.tokens ?? 0)}</span>
                          </div>
                          <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-white/[0.06]">
                            <div className="h-full rounded-full bg-accent/70" style={{ width: `${Math.max(2, ((bucket.tokens ?? 0) / max) * 100)}%` }} />
                          </div>
                        </div>
                      )
                    })}
                    {usage.window?.compactionTrigger ? (
                      <div className="font-mono text-[10px] text-faint">
                        {t("порог сжатия")}: {compact(usage.window.compactionTrigger)}
                      </div>
                    ) : null}
                  </div>
                )}
                <div className="flex items-center justify-between text-[10.5px] text-faint">
                  <span>{t("Порог автокомпактизации")}</span>
                  <span className="font-mono">{t("80%")}</span>
                </div>
                <div className="mt-2 space-y-1 font-mono text-[10.5px] text-muted">
                  <Row label={t("сообщений")} value={`${context.messages} (${t("агент")}: ${context.assistant})`} mono />
                  <Row label={t("вызовов инструментов")} value={String(context.tools)} mono />
                  <Row label={t("файлов во вложениях")} value={String(context.files)} mono />
                  {context.last?.tokens && (
                    <>
                      <Row label={t("последний вход")} value={compact(context.last.tokens.input)} mono />
                      <Row label={t("из кэша")} value={compact(context.last.tokens.cache?.read)} mono />
                      <Row label={t("ответ")} value={compact(context.last.tokens.output)} mono />
                      <Row label={t("размышления")} value={compact(context.last.tokens.reasoning)} mono />
                    </>
                  )}
                </div>
                {context.growth.length > 1 && (
                  <div className="mt-2">
                    <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-faint">{t("рост контекста")}</div>
                    <div className="mt-1 flex h-10 items-end gap-1">
                      {context.growth.map((value, index) => {
                        const top = Math.max(1, ...context.growth)
                        return (
                          <div
                            key={index}
                            className="flex-1 rounded-t-sm bg-accent/45"
                            style={{ height: `${Math.max(3, Math.round((value / top) * 36))}px` }}
                            title={compact(value)}
                          />
                        )
                      })}
                    </div>
                  </div>
                )}
                <div className="mt-2 flex gap-1.5">
                  {onCompact && (
                    <button
                      type="button"
                      onClick={onCompact}
                      className="h-7 flex-1 rounded-md border border-line px-2 text-[10.5px] text-muted transition-colors hover:text-text"
                    >
                      {t("Сжать сейчас")}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const blob = new Blob(
                        [
                          JSON.stringify(
                            {
                              sessionID: session.id,
                              model: modelRef?.id ?? null,
                              contextUsed,
                              contextLimit: model.limit?.context ?? null,
                              messages: context.messages,
                              tools: context.tools,
                              files: context.files,
                              growth: context.growth,
                              last: context.last?.tokens ?? null,
                            },
                            null,
                            2,
                          ),
                        ],
                        { type: "application/json" },
                      )
                      const url = URL.createObjectURL(blob)
                      const link = document.createElement("a")
                      link.href = url
                      link.download = `context-${session.id.slice(0, 12)}.json`
                      link.click()
                      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
                    }}
                    className="flex h-7 items-center gap-1 rounded-md border border-line px-2 text-[10.5px] text-muted transition-colors hover:text-text"
                  >
                    <Download size={10} />
                    JSON
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </div>

      <div className="glass shrink-0 rounded-2xl p-4" data-testid="agent-terminal-panel">
        <div className="flex items-center justify-between gap-2">
          <span className="eyebrow flex items-center gap-1.5">
            <Terminal size={11} /> {t("терминал агента")}
          </span>
          <button
            type="button"
            data-testid="agent-terminal-load"
            disabled={terminalBusy}
            onClick={loadTerminal}
            className="rounded-md border border-line px-1.5 py-0.5 text-[10.5px] text-muted transition-colors hover:border-white/25 hover:text-text disabled:opacity-40"
          >
            {terminalBusy ? t("читаю…") : t("показать")}
          </button>
        </div>
        {terminal !== null ? (
          <div
            tabIndex={0}
            className="mt-2 max-h-72 min-h-16 overflow-y-auto overscroll-contain rounded-lg bg-black/40 p-1.5 font-mono text-[10px] leading-relaxed outline-none focus:border focus:border-accent/30"
            data-testid="agent-terminal"
          >
            {terminal.split("\n").map((line, index) => (
              <button
                key={index}
                type="button"
                title={t("Кликни, чтобы отправить строку агенту")}
                onClick={() => {
                  if (line.trim()) queueCompose(`Объясни эту строку из терминала и предложи исправление:\n${line}`)
                }}
                className={`block w-full whitespace-pre-wrap break-all rounded px-1 text-left hover:bg-white/[0.06] ${
                  /error|exception|failed|ошибк/i.test(line) ? "text-bad/90" : "text-muted"
                }`}
              >
                {line || " "}
              </button>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-[11px] leading-relaxed text-faint">
            {t("Зеркало терминала, в котором работает агент. Клик по строке с ошибкой отправит её в чат.")}
          </p>
        )}
      </div>

      {children.length > 0 && (
        <div className="glass shrink-0 rounded-2xl p-4">
          <div className="eyebrow">{t("субагенты")} · {children.length}</div>
          <div className="mt-2 space-y-1.5">
            {children.map((child) => {
              const entry = activity[child.id]
              const busy = entry?.status === "busy" || entry?.status === "retry"
              return (
                <div key={child.id} className="rounded-lg border border-line bg-white/[0.02] px-2.5 py-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className={`size-1.5 shrink-0 rounded-full ${busy ? "bg-warn pulse-dot" : "bg-white/20"}`} />
                    <button
                      type="button"
                      onClick={() => onOpenSession?.(child.id)}
                      className="min-w-0 flex-1 truncate text-left text-[11.5px] text-text/85 hover:text-text"
                      title={child.title?.trim() || child.id}
                    >
                      {child.title?.trim() || t("Субагент")}
                    </button>
                    {busy && onStopSession && (
                      <button
                        type="button"
                        onClick={() => onStopSession(child.id)}
                        className="shrink-0 rounded border border-line px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.08em] text-muted hover:text-bad"
                      >
                        {t("стоп")}
                      </button>
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2 font-mono text-[10px] text-faint">
                    <span className="truncate">{entry?.tool || (busy ? t("работает") : t("готово"))}</span>
                    <span className="shrink-0">{compact((child.tokens?.input ?? 0) + (child.tokens?.output ?? 0))} tok</span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      </aside>
      {resizeHandle}
    </div>
  )
}

