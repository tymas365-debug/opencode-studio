import { memo, useMemo, useState } from "react"
import { Check, Copy, Sparkles, Square, TriangleAlert, Volume2 } from "lucide-react"
import { clock, money, speechText } from "../lib/format"
import { useVoice } from "../lib/voice"
import type { AssistantPart, LiveMessage, MessageInfo } from "../lib/types"
import { ActivityMenu, ThoughtChip, ToolDetail, type RenderTool } from "./Activity"
import { Markdown } from "./Markdown"
import { t, useLang } from "../lib/i18n"


type Part =
  | { kind: "text"; key: string; text: string }
  | { kind: "reasoning"; key: string; text: string }
  | { kind: "tool"; key: string; tool: RenderTool }

function partsFromMessage(message: MessageInfo): Part[] {
  const parts: Part[] = []
  const prefix = message.id
  for (const [index, part] of (message.content ?? []).entries()) {
    const item = part as AssistantPart
    if (item.type === "text" && item.text) {
      parts.push({ kind: "text", key: `${prefix}:t${index}`, text: item.text })
    } else if (item.type === "reasoning" && item.text) {
      parts.push({ kind: "reasoning", key: `${prefix}:r${index}`, text: item.text })
    } else if (item.type === "tool" && item.id) {
      const state = item.state ?? { status: "completed" as const }
      parts.push({
        kind: "tool",
        key: `${prefix}:x${item.id}`,
        tool: {
          id: item.id,
          name: item.name ?? "tool",
          status: (state.status ?? "completed") as RenderTool["status"],
          input: state.input,
          content: state.content,
          error: state.error ? String((state.error as { message?: string }).message ?? t("ошибка")) : undefined,
          time: (item as { time?: RenderTool["time"] }).time,
        },
      })
    }
  }
  return parts
}

function partsFromLive(live: LiveMessage): Part[] {
  const parts: Part[] = []
  for (const key of live.sequence ?? []) {
    if (key.startsWith("r")) {
      const text = live.reasoning[Number(key.slice(1))]
      if (text) parts.push({ kind: "reasoning", key, text })
    } else if (key.startsWith("t")) {
      const text = live.texts[Number(key.slice(1))]
      if (text) parts.push({ kind: "text", key, text })
    } else if (key.startsWith("x")) {
      const tool = live.tools.find((item) => `x${item.id}` === key)
      if (tool) parts.push({ kind: "tool", key, tool: tool as RenderTool })
    }
  }
  // Events that arrive without a sequence entry still deserve to be shown.
  for (const [ordinal, text] of Object.entries(live.texts)) {
    if (!parts.some((part) => part.key === `t${ordinal}`)) parts.push({ kind: "text", key: `t${ordinal}`, text })
  }
  for (const tool of live.tools) {
    if (!parts.some((part) => part.key === `x${tool.id}`)) parts.push({ kind: "tool", key: `x${tool.id}`, tool })
  }
  return parts
}

function SpeakButton({ text }: { text: string }) {
  const { speaking, spoken, speak, stop } = useVoice()
  const active = speaking && spoken === speechText(text)
  return (
    <button
      type="button"
      onClick={() => (active ? void stop() : void speak(text))}
      aria-label={active ? t("Остановить озвучку") : t("Озвучить ответ")}
      title={active ? t("Остановить озвучку · Ctrl+Shift+L") : t("Озвучить ответ · Ctrl+Shift+L")}
      className={`grid size-7 place-items-center rounded-md border transition-[color,background-color,border-color,opacity] duration-200 focus-visible:opacity-100 ${
        active
          ? "border-accent/45 bg-accent/12 text-accent opacity-100"
          : "border-line bg-white/[0.03] text-faint opacity-0 hover:text-text group-hover/msg:opacity-100"
      }`}
    >
      {active ? <Square size={9} fill="currentColor" /> : <Volume2 size={12} />}
    </button>
  )
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setCopied(true)
          window.setTimeout(() => setCopied(false), 1400)
        })
      }}
      aria-label={t("Скопировать ответ")}
      className="grid size-7 place-items-center rounded-md border border-line bg-white/[0.03] text-faint opacity-0 transition-[color,background-color,border-color,opacity] duration-200 hover:text-text group-hover/msg:opacity-100 focus-visible:opacity-100"
    >
      {copied ? <Check size={12} className="text-ok" /> : <Copy size={12} />}
    </button>
  )
}

function SegmentList({ parts, streaming }: { parts: Part[]; streaming: boolean }) {
  const [detail, setDetail] = useState<RenderTool | null>(null)

  const segments = useMemo(() => {
    const tools = parts.filter((part) => part.kind === "tool").map((part) => part.tool)
    // Every reasoning part of the message collapses into one pill: a long session
    // would otherwise stack dozens of identical chips above the answer.
    const reasoning = parts
      .filter((part): part is Extract<Part, { kind: "reasoning" }> => part.kind === "reasoning")
      .map((part) => part.text)
    const result: (
      | { kind: "text"; key: string; text: string }
      | { kind: "reasoning"; key: string; texts: string[] }
      | { kind: "tools"; key: string; tools: RenderTool[] }
    )[] = []
    let toolsPlaced = false
    let reasoningPlaced = false
    for (const part of parts) {
      if (part.kind === "tool") {
        if (toolsPlaced) continue
        toolsPlaced = true
        result.push({ kind: "tools", key: part.key, tools })
      } else if (part.kind === "reasoning") {
        if (reasoningPlaced) continue
        reasoningPlaced = true
        result.push({ kind: "reasoning", key: part.key, texts: reasoning })
      } else {
        result.push({ kind: "text", key: part.key, text: part.text })
      }
    }
    return result
  }, [parts])

  return (
    <>
      <div className="flex flex-wrap items-start gap-x-1.5 gap-y-2.5">
        {segments.map((segment, index) => {
          if (segment.kind === "tools") {
            return <ActivityMenu key={segment.key} tools={segment.tools} onOpen={setDetail} streaming={streaming} />
          }
          if (segment.kind === "reasoning") {
            return (
              <ThoughtChip
                key={segment.key}
                texts={segment.texts}
                streaming={streaming && index === segments.length - 1}
              />
            )
          }
          const keepCaret = streaming && index === segments.length - 1
          return (
            <div key={segment.key} className="w-full">
              <Markdown>{segment.text}</Markdown>
              {keepCaret && <span className="caret ml-0.5" aria-hidden="true" />}
            </div>
          )
        })}
      </div>
      <ToolDetail tool={detail} onClose={() => setDetail(null)} />
    </>
  )
}

function AssistantFrame({
  parts,
  model,
  agent,
  time,
  cost,
  streaming,
  error,
}: {
  parts: Part[]
  model?: string
  agent?: string
  time?: number
  cost?: number
  streaming?: boolean
  error?: string
}) {
  const plain = parts
    .filter((part): part is Extract<Part, { kind: "text" }> => part.kind === "text")
    .map((part) => part.text)
    .join("\n\n")

  return (
    <article className="group/msg flex gap-3.5">
      <div className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-[9px] bg-gradient-to-br from-accent/85 to-accent-soft/55 text-on-accent shadow-[0_6px_18px_-8px_rgba(255,61,110,0.9)]">
        <Sparkles size={13} strokeWidth={2.1} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="text-[12.5px] font-medium text-text">OpenCode</span>
          {model && <span className="font-mono text-[11px] tracking-[0.04em] text-faint">{model}</span>}
          {agent && agent !== "build" && (
            <span className="rounded-md border border-line bg-white/[0.04] px-1.5 py-px font-mono text-[10.5px] uppercase tracking-[0.1em] text-muted">
              {agent}
            </span>
          )}
          {time ? <span className="font-mono text-[11px] text-faint">{clock(time)}</span> : null}
          {typeof cost === "number" && cost > 0 && (
            <span className="font-mono text-[11px] text-faint">{money(cost)}</span>
          )}
          <span className="ml-auto flex items-center gap-1.5">
            {streaming && (
              <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-accent/80">{t("печатает")}</span>
            )}
            {plain && <SpeakButton text={plain} />}
            {plain && <CopyButton text={plain} />}
          </span>
        </div>

        {error && (
          <div className="mb-3 flex items-start gap-2 rounded-xl border border-bad/35 bg-bad/[0.08] px-3 py-2.5 text-[12.5px] text-bad">
            <TriangleAlert size={14} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {parts.length > 0 ? (
          <SegmentList parts={parts} streaming={Boolean(streaming)} />
        ) : (
          <div className="flex items-center gap-2 text-[12.5px] text-faint">
            <span className="pulse-dot size-1.5 rounded-full bg-accent" />
            {t(" думает… ")}</div>
        )}
      </div>
    </article>
  )
}

function MessageItemInner({ message }: { message: MessageInfo }) {
  useLang()
  if (message.type === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[82%] rounded-2xl rounded-br-md border border-white/10 bg-gradient-to-br from-accent/[0.19] to-accent-soft/[0.09] px-4 py-2.5 shadow-[0_10px_30px_-22px_rgba(255,61,110,0.9)]">
          <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-text">{message.text}</p>
          <div className="mt-1 text-right font-mono text-[10.5px] text-faint">{clock(message.time?.created)}</div>
        </div>
      </div>
    )
  }

  if (message.type === "assistant") {
    return (
      <AssistantFrame
        parts={partsFromMessage(message)}
        model={message.model?.id}
        agent={message.agent}
        time={message.time?.created}
        cost={message.cost}
        error={message.error?.message}
      />
    )
  }

  const label =
    message.type === "system"
      ? t("система")
      : message.type === "skill"
        ? t("скилл")
        : message.type === "synthetic"
          ? t("служебное")
          : message.type === "compaction"
            ? t("сжатие контекста")
            : null

  if (!label) return null

  return (
    <div className="flex items-center gap-2 py-0.5">
      <span className="hairline flex-1" />
      <span className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-faint">{label}</span>
      <span className="hairline flex-1" />
    </div>
  )
}

function MessageGroupInner({ messages }: { messages: MessageInfo[] }) {
  useLang()
  const first = messages[0]
  const last = messages[messages.length - 1]
  const parts = messages.flatMap(partsFromMessage)
  const cost = messages.reduce((sum, message) => sum + (message.cost ?? 0), 0)
  const error = [...messages].reverse().find((message) => message.error?.message)?.error?.message

  return (
    <AssistantFrame
      parts={parts}
      model={last.model?.id ?? first.model?.id}
      agent={first.agent}
      time={first.time?.created}
      cost={cost}
      error={error}
    />
  )
}

function LiveMessageViewInner({ live }: { live: LiveMessage }) {
  return (
    <AssistantFrame
      parts={partsFromLive(live)}
      model={live.model?.id}
      agent={live.agent}
      time={live.started}
      streaming
    />
  )
}





export const MessageItem = memo(MessageItemInner)
export const MessageGroup = memo(MessageGroupInner)
export const LiveMessageView = memo(LiveMessageViewInner)

