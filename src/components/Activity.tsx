import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import {
  Bot,
  BrainCircuit,
  Braces,
  ChevronDown,
  Code2,
  Copy,
  FilePlus,
  FileText,
  Globe,
  ListChecks,
  Pencil,
  Search,
  Terminal,
  Trash2,
  Wrench,
  Check,
} from "lucide-react"
import type { ToolContent } from "../lib/types"
import { mediaFromContent } from "../lib/media"
import { Dialog } from "./Menu"
import { MediaStrip } from "./MediaStrip"
import { t, plural } from "../lib/i18n"


export interface RenderTool {
  id: string
  name: string
  status: "streaming" | "running" | "completed" | "error"
  input?: Record<string, unknown>
  content?: ToolContent[]
  error?: string
  detail?: string
  time?: { created?: number; ran?: number; completed?: number }
}

type ToolIcon = typeof Terminal

const DEFAULT_TONE = "#a8a4b4"

/** Tool families: one glyph and one accent colour per kind of work. */
/** A call that hands work to another agent run, not to a tool. */
export function isSubagent(name: string): boolean {
  const key = name.toLowerCase()
  return /(^task$|subagent|delegate)/.test(key) || key.includes("agent")
}

export function toolMeta(name: string): { icon: ToolIcon; tone: string } {  const key = name.toLowerCase()
  if (/^(shell|bash|terminal|run|sh)$/.test(key) || key.includes("shell")) return { icon: Terminal, tone: DEFAULT_TONE }
  if (key.startsWith("edit") || key.includes("patch") || key === "replace") return { icon: Pencil, tone: DEFAULT_TONE }
  if (key.startsWith("write") || key.includes("create")) return { icon: FilePlus, tone: DEFAULT_TONE }
  if (key.startsWith("read") || key === "view" || key.includes("open")) return { icon: FileText, tone: DEFAULT_TONE }
  if (key.includes("glob") || key.includes("find") || key.includes("grep") || key.includes("search"))
    return { icon: Search, tone: DEFAULT_TONE }
  if (key.includes("webfetch") || key.includes("websearch") || key.includes("http") || key.includes("url"))
    return { icon: Globe, tone: DEFAULT_TONE }
  if (key.includes("task") || key.includes("agent") || key.includes("subagent")) return { icon: Bot, tone: DEFAULT_TONE }
  if (key.includes("todo")) return { icon: ListChecks, tone: DEFAULT_TONE }
  if (key.includes("delete") || key.includes("remove")) return { icon: Trash2, tone: DEFAULT_TONE }
  if (key === "execute" || key.includes("code") || key.includes("repl")) return { icon: Code2, tone: DEFAULT_TONE }
  if (key.includes("skill")) return { icon: BrainCircuit, tone: DEFAULT_TONE }
  return { icon: Wrench, tone: DEFAULT_TONE }
}

export function toolOutput(tool: RenderTool): string {
  if (tool.error) return tool.error
  if (!tool.content?.length) return ""
  // Files are drawn by the media strip, not printed as `[file]`.
  return tool.content
    .filter((part) => part.type === "text")
    .map((part) => String((part as { text?: string }).text ?? ""))
    .join("\n")
    .trim()
}

export function toolSummary(tool: RenderTool): string {
  const input = tool.input ?? {}
  for (const key of ["description", "command", "filePath", "path", "file", "pattern", "query", "url", "code", "text"]) {
    const value = input[key]
    if (typeof value === "string" && value.trim()) {
      const line = value.trim().split("\n")[0]
      return line.length > 96 ? `${line.slice(0, 96)}…` : line
    }
  }
  const first = Object.values(input).find((value) => typeof value === "string")
  return typeof first === "string" ? first.slice(0, 96) : ""
}

function toolTarget(tool: RenderTool): string {
  const input = tool.input ?? {}
  const raw = input.filePath ?? input.path ?? input.file ?? input.pattern ?? input.query
  if (typeof raw !== "string" || !raw.trim()) return ""
  const base = raw.split(/[\\/]/).filter(Boolean).pop() ?? ""
  return base.length > 16 ? `${base.slice(0, 15)}…` : base
}

function toolDuration(tool: RenderTool): number | undefined {
  const { created, ran, completed } = tool.time ?? {}
  if (created && completed) return completed - created
  if (ran && completed) return completed - ran
  return undefined
}

const LABEL: Record<RenderTool["status"], string> = {
  streaming: t("вызов"),
  running: t("работает"),
  completed: t("готово"),
  error: t("ошибка"),
}

const TONE: Record<RenderTool["status"], string> = {
  streaming: "text-faint",
  running: "text-warn",
  completed: "text-ok",
  error: "text-bad",
}

/** Downloads and network transfers deserve a louder status than a plain call. */
export function isTransfer(name: string, text = ""): boolean {
  const haystack = `${name} ${text}`.toLowerCase()
  if (/https?:\/\//.test(haystack)) return true
  return /(download|upload|install|curl|wget|clone|yt-dlp|winget|pip |npm i|npx |fetch|webfetch|http)/.test(haystack)
}

function formatDuration(tool: RenderTool): string {
  const ms = toolDuration(tool)
  if (ms === undefined) return ""
  return ms < 1000 ? t("{n} мс", { n: ms }) : t("{n} с", { n: (ms / 1000).toFixed(1) })
}

/**
 * All tool calls of one message inside a single dropdown.
 * The chip shows the tally and the live state; the list opens on click and
 * each row still opens the full JSON/output panel.
 */
export function ActivityMenu({
  tools,
  onOpen,
  streaming = false,
}: {
  tools: RenderTool[]
  onOpen: (tool: RenderTool) => void
  streaming?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [anchor, setAnchor] = useState<{ left: number; top: number; width: number } | null>(null)
  const chip = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)

  const show = () => {
    const rect = chip.current?.getBoundingClientRect()
    if (!rect) return
    const width = Math.min(420, window.innerWidth - 24)
    const left = Math.min(Math.max(12, rect.left), window.innerWidth - width - 12)
    const below = window.innerHeight - rect.bottom
    const top = below < 320 ? Math.max(12, rect.top - 336) : rect.bottom + 6
    setAnchor({ left, top, width })
    setOpen(true)
  }

  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (panel.current?.contains(target) || chip.current?.contains(target)) return
      setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    const close = (event?: Event) => {
      if (event?.target instanceof Node && panel.current?.contains(event.target)) return
      setOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("keydown", onKey)
    window.addEventListener("scroll", close, true)
    window.addEventListener("resize", close)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("keydown", onKey)
      window.removeEventListener("scroll", close, true)
      window.removeEventListener("resize", close)
    }
  }, [open])

  const latest = tools[tools.length - 1]
  const running = streaming ? tools.filter((tool) => tool.status === "running" || tool.status === "streaming").length : 0
  const failed = tools.some((tool) => tool.status === "error")
  const transfer =
    streaming &&
    tools.some(
      (tool) =>
        isTransfer(tool.name, `${toolSummary(tool)} ${toolTarget(tool)}`) &&
        (tool.status === "running" || tool.status === "streaming"),
    )
  const meta = latest ? toolMeta(latest.name) : null
  const Icon = meta?.icon ?? Wrench
  const target = latest ? toolTarget(latest) : ""

  return (
    <>
      <button
        ref={chip}
        type="button"
        onClick={() => (open ? setOpen(false) : show())}
        aria-haspopup="menu"
        aria-expanded={open}
        title={tools.map((tool) => `${tool.name}: ${toolSummary(tool)}`).join("\n")}
        className={`flex h-7 max-w-[300px] items-center gap-1.5 rounded-full border px-2.5 text-[10.5px] transition-colors duration-200 ${
          failed
            ? "border-bad/45 bg-bad/[0.1] text-bad"
            : running
              ? "border-warn/40 bg-warn/[0.09] text-text"
              : "border-white/[0.15] bg-white/[0.065] text-text/85 hover:border-white/30 hover:bg-white/[0.09] hover:text-text"
        }`}
      >
        <Icon size={12} style={{ color: failed ? undefined : meta?.tone }} className={`shrink-0 ${running ? "pulse-dot" : ""}`} />
        <span className="truncate font-mono">
          {tools.length === 1
            ? tools[0].name
            : `${tools.length} ${plural(tools.length, ["действие", "действия", "действий"], ["action", "actions"])}`}
        </span>
        {tools.length === 1 && target && <span className="min-w-0 truncate text-[11px] text-faint">{target}</span>}
        {running > 0 && (
          <span className="shrink-0 font-mono text-[10.5px] uppercase tracking-[0.1em] text-warn/90">
            {transfer ? t("качает") : t("идёт")}
          </span>
        )}
        {failed && <span className="shrink-0 font-mono text-[10.5px] uppercase text-bad">!</span>}
        <ChevronDown size={11} className={`shrink-0 opacity-70 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>

      {open &&
        anchor &&
        createPortal(
          <div
            ref={panel}
            role="menu"
            style={{ position: "fixed", left: anchor.left, top: anchor.top, width: anchor.width }}
            className="glass-pop z-[70] overflow-hidden rounded-xl shadow-[0_28px_70px_-20px_rgba(0,0,0,0.95)]"
          >
            <div className="flex items-center justify-between border-b border-line px-3 py-2">
              <span className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-faint">{t("действия")}</span>
              <span className="flex items-center gap-2 font-mono text-[10.5px] text-muted">
                {transfer && <span className="text-warn">{t("загрузка")}</span>}
                {running > 0 && <span className="text-warn">{running} {t(" идёт")}</span>}
                <span className="text-faint">{tools.length}</span>
              </span>
            </div>
            <div className="max-h-[320px] overflow-y-auto py-1">
              {tools.map((tool) => {
                const { icon: RowIcon, tone } = toolMeta(tool.name)
                const active = tool.status === "running" || tool.status === "streaming"
                const summary = toolSummary(tool)
                return (
                  <button
                    key={tool.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onOpen(tool)
                      setOpen(false)
                    }}
                    className="flex w-full items-start gap-2.5 px-3 py-2 text-left transition-colors hover:bg-white/[0.06]"
                  >
                    <RowIcon
                      size={13}
                      style={{ color: tool.status === "error" ? undefined : tone }}
                      className={`mt-0.5 shrink-0 ${active ? "pulse-dot" : ""} ${tool.status === "error" ? "text-bad" : ""}`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate font-mono text-[11.5px] text-text">{tool.name}</span>
                        {isSubagent(tool.name) && (
                          <span className="shrink-0 rounded border border-accent/30 bg-accent/10 px-1 font-mono text-[9.5px] uppercase tracking-[0.1em] text-accent/90">
                            {t("субагент")}
                          </span>
                        )}
                        {isTransfer(tool.name, `${toolSummary(tool)} ${toolTarget(tool)}`) && active && (
                          <span className="shrink-0 font-mono text-[10.5px] uppercase tracking-[0.1em] text-warn">{t("качает")}</span>
                        )}
                      </span>
                      {summary && <span className="mt-0.5 block truncate font-mono text-[11px] text-faint">{summary}</span>}
                    </span>
                    <span className="shrink-0 text-right">
                      <span className={`block font-mono text-[10.5px] uppercase tracking-[0.1em] ${TONE[tool.status]}`}>
                        {LABEL[tool.status]}
                      </span>
                      {formatDuration(tool) && (
                        <span className="mt-0.5 block font-mono text-[10.5px] text-faint">{formatDuration(tool)}</span>
                      )}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}

/** All reasoning of one message is one pill; the full trace opens in a panel. */
export function ThoughtChip({ texts, streaming }: { texts: string[]; streaming: boolean }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)

  const text = texts.join("\n\n———\n\n").trim()
  if (!text) return null

  const size = text.length > 1000 ? `${(text.length / 1000).toFixed(1)}k` : String(text.length)
  const tail = text.trim().replace(/\s+/g, " ").slice(-90)
  const steps = texts.length

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={t("Показать ход мысли")}
        className={`flex h-7 max-w-full items-center gap-1.5 rounded-full border px-2.5 text-[10.5px] transition-colors duration-200 ${
          streaming
            ? "border-accent/35 bg-accent/[0.09] text-accent"
            : "border-white/[0.13] bg-white/[0.045] text-text/75 hover:border-white/25 hover:text-text"
        }`}
      >
        <BrainCircuit size={11} className={streaming ? "pulse-dot" : "opacity-70"} />
        <span className="font-mono uppercase tracking-[0.1em]">{streaming ? t("думает") : t("размышления")}</span>
        <span className="font-mono text-[10.5px] opacity-70">{size}</span>
        {steps > 1 && <span className="font-mono text-[10.5px] opacity-45">· {steps}</span>}
        {streaming && (
          <span className="hidden max-w-[190px] truncate font-mono text-[11px] normal-case tracking-normal opacity-60 md:inline">
            {tail}
          </span>
        )}
      </button>

      <Dialog
        open={open}
        title={t("Ход мысли")}
        description={t("{n} знаков · внутренние рассуждения модели, а не ответ", { n: text.length })}
        size="lg"
        onClose={() => setOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(text).then(() => {
                  setCopied(true)
                  window.setTimeout(() => setCopied(false), 1400)
                })
              }}
              className="flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-[12px] text-muted transition-colors hover:text-text"
            >
              {copied ? <Check size={12} className="text-ok" /> : <Copy size={12} />}
              {copied ? t("скопировано") : t("копировать")}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="h-8 rounded-lg border border-line px-3 text-[12px] text-muted transition-colors hover:text-text"
            >
              {t(" Закрыть ")}</button>
          </>
        }
      >
        <div className="max-h-[58vh] space-y-3 overflow-y-auto rounded-xl border border-line bg-black/30 p-3">
          {texts.map((part, index) => (
            <pre
              key={index}
              className="whitespace-pre-wrap break-words font-mono text-[11.5px] leading-relaxed text-muted"
            >
              {part}
            </pre>
          ))}
        </div>
      </Dialog>
    </>
  )
}

/** Detail view for a single call: input, output, error, timing. */
export function ToolDetail({ tool, onClose }: { tool: RenderTool | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const fullBody = tool ? toolOutput(tool) : ""
  // Very large outputs stay readable and cannot freeze the window while rendering.
  const body =
    fullBody.length > 60_000
      ? `${fullBody.slice(0, 60_000)}\n… ${t("вывод обрезан для показа, всего {n} символов", { n: fullBody.length })}`
      : fullBody
  const media = tool ? mediaFromContent(tool.content) : []
  const duration = tool ? toolDuration(tool) : undefined
  const Icon = tool ? toolMeta(tool.name).icon : Wrench

  return (
    <Dialog
      open={Boolean(tool)}
      title={tool?.name ?? t("инструмент")}
      description={tool ? toolSummary(tool) : undefined}
      onClose={onClose}
      footer={
        <button
          type="button"
          onClick={onClose}
          className="h-8 rounded-lg border border-line px-3 text-[12px] text-muted transition-colors hover:text-text"
        >
          {t(" Закрыть ")}</button>
      }
    >
      {tool && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1.5 rounded-md border border-line bg-white/[0.04] px-2 py-1 font-mono text-[11px] text-muted">
              <Icon size={11} />
              {tool.name}
            </span>
            <span className={`flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.12em] ${TONE[tool.status]}`}>
              <span className="size-1 rounded-full bg-current" />
              {LABEL[tool.status]}
            </span>
            {duration !== undefined && (
              <span className="font-mono text-[11px] text-faint">{(duration / 1000).toFixed(2)} {t(" с")}</span>
            )}
            {tool.detail && (
              <span className="min-w-0 max-w-[280px] truncate font-mono text-[11px] text-warn/80" title={tool.detail}>
                {tool.detail}
              </span>
            )}
            {body && (
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(body).then(() => {
                    setCopied(true)
                    window.setTimeout(() => setCopied(false), 1400)
                  })
                }}
                className="ml-auto flex items-center gap-1 rounded-md border border-line px-1.5 py-1 font-mono text-[10.5px] text-faint transition-colors hover:text-text"
              >
                {copied ? <Check size={10} className="text-ok" /> : <Copy size={10} />}
                {copied ? t("скопировано") : t("копировать")}
              </button>
            )}
          </div>

          {tool.input && Object.keys(tool.input).length > 0 && (
            <div>
              <div className="mb-1 font-mono text-[10.5px] uppercase tracking-[0.14em] text-faint">{t("вход")}</div>
              <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-line bg-black/30 p-2.5 font-mono text-[11px] leading-relaxed text-muted">
                {JSON.stringify(tool.input, null, 2).slice(0, 20_000)}
              </pre>
            </div>
          )}

          {body && (
            <div>
              <div className="mb-1 font-mono text-[10.5px] uppercase tracking-[0.14em] text-faint">
                {tool.error ? t("ошибка") : t("вывод")}
              </div>
              <pre
                className={`max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl border p-2.5 font-mono text-[11px] leading-relaxed ${
                  tool.error ? "border-bad/30 bg-bad/[0.06] text-bad/90" : "border-line bg-black/30 text-text/80"
                }`}
              >
                {body}
              </pre>
            </div>
          )}

          {!body && !tool.input && media.length === 0 && (
            <p className="flex items-center gap-1.5 font-mono text-[11px] text-faint">
              <Braces size={11} /> {t(" данных нет ")}</p>
          )}

          {media.length > 0 && (
            <div>
              <div className="mb-1 font-mono text-[10.5px] uppercase tracking-[0.14em] text-faint">
                {t("вложения")}
              </div>
              <MediaStrip media={media} />
            </div>
          )}
        </div>
      )}
    </Dialog>
  )
}





