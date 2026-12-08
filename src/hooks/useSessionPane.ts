import { useCallback, useEffect, useRef, useState } from "react"
import { api } from "../lib/api"
import type { Attachment, LiveMessage, MessageInfo, ToolContent } from "../lib/types"
import type { Studio } from "./useStudio"

function toolText(content: ToolContent[] | undefined): string {
  if (!content?.length) return ""
  return content
    .map((part) => (part.type === "text" ? String((part as { text?: string }).text ?? "") : `[${part.type}]`))
    .join("\n")
    .trim()
}

/**
 * A second session shown beside the main chat: same event stream, its own
 * history and live turn. It never steals the main pane's state.
 */
export function useSessionPane(sessionID: string | null, onStudioEvent: Studio["onStudioEvent"]) {
  const [messages, setMessages] = useState<MessageInfo[]>([])
  const [live, setLive] = useState<LiveMessage | null>(null)
  const [loading, setLoading] = useState(false)
  const liveRef = useRef<LiveMessage | null>(null)
  const frame = useRef<number | null>(null)
  const mounted = useRef(true)

  useEffect(
    () => () => {
      mounted.current = false
      if (frame.current != null) cancelAnimationFrame(frame.current)
    },
    [],
  )

  const load = useCallback(async () => {
    if (!sessionID) return
    setLoading(true)
    try {
      const result = await api.messages(sessionID)
      if (!mounted.current) return
      setMessages([...(result.data ?? [])].reverse())
    } catch {
      /* the main connection banner already reports outages */
    } finally {
      if (mounted.current) setLoading(false)
    }
  }, [sessionID])

  useEffect(() => {
    setMessages([])
    setLive(null)
    liveRef.current = null
    void load()
  }, [load])

  useEffect(() => {
    return onStudioEvent(({ type, data }) => {
      if (!sessionID || data.sessionID !== sessionID) return

      const merge = (assistantID: string, update: (draft: LiveMessage) => void) => {
        const draft: LiveMessage =
          liveRef.current && liveRef.current.id === assistantID
            ? liveRef.current
            : { id: assistantID, texts: {}, reasoning: {}, tools: [], sequence: [], started: Date.now() }
        update(draft)
        liveRef.current = draft
        if (frame.current == null) {
          frame.current = requestAnimationFrame(() => {
            frame.current = null
            if (mounted.current) setLive(liveRef.current ? { ...liveRef.current } : null)
          })
        }
      }

      switch (type) {
        case "session.step.started": {
          merge(data.assistantMessageID as string, (draft) => {
            draft.agent = data.agent as string | undefined
            draft.model = data.model as LiveMessage["model"]
          })
          return
        }
        case "session.text.delta": {
          const ordinal = Number(data.ordinal ?? 0)
          merge(data.assistantMessageID as string, (draft) => {
            const key = `t${ordinal}`
            if (!draft.sequence.includes(key)) draft.sequence.push(key)
            draft.texts[ordinal] = (draft.texts[ordinal] ?? "") + String(data.delta ?? "")
          })
          return
        }
        case "session.reasoning.delta": {
          const ordinal = Number(data.ordinal ?? 0)
          merge(data.assistantMessageID as string, (draft) => {
            const key = `r${ordinal}`
            if (!draft.sequence.includes(key)) draft.sequence.push(key)
            draft.reasoning[ordinal] = (draft.reasoning[ordinal] ?? "") + String(data.delta ?? "")
          })
          return
        }
        case "session.tool.input.started": {
          const id = data.id as string
          merge(data.assistantMessageID as string, (draft) => {
            const key = `x${id}`
            if (!draft.sequence.includes(key)) draft.sequence.push(key)
            if (!draft.tools.some((tool) => tool.id === id)) {
              draft.tools.push({ id, name: String(data.name ?? "tool"), status: "streaming" })
            }
          })
          return
        }
        case "session.tool.called": {
          const id = data.id as string
          merge(data.assistantMessageID as string, (draft) => {
            const tool = draft.tools.find((item) => item.id === id)
            const name = String((data.native as { name?: string } | undefined)?.name ?? "tool")
            if (tool) {
              tool.status = "running"
              tool.input = data.input as Record<string, unknown>
            } else {
              draft.tools.push({ id, name, status: "running", input: data.input as Record<string, unknown> })
            }
          })
          return
        }
        case "session.tool.success": {
          const id = data.id as string
          merge(data.assistantMessageID as string, (draft) => {
            const tool = draft.tools.find((item) => item.id === id)
            if (tool) {
              tool.status = "completed"
              tool.content = data.content as ToolContent[]
            }
          })
          return
        }
        case "session.tool.failed": {
          const id = data.id as string
          merge(data.assistantMessageID as string, (draft) => {
            const tool = draft.tools.find((item) => item.id === id)
            if (tool) {
              tool.status = "error"
              tool.error = toolText(data.content as ToolContent[]) || "tool error"
            }
          })
          return
        }
        case "session.execution.succeeded":
        case "session.execution.interrupted":
        case "session.idle": {
          liveRef.current = null
          if (frame.current != null) {
            cancelAnimationFrame(frame.current)
            frame.current = null
          }
          setLive(null)
          window.setTimeout(() => void load(), 150)
          return
        }
      }
    })
  }, [load, onStudioEvent, sessionID])

  const send = useCallback(
    async (text: string, attachments: Attachment[] = []) => {
      if (!sessionID) return
      const trimmed = text.trim()
      if (!trimmed && attachments.length === 0) return
      const optimistic: MessageInfo = {
        id: `pane_${Date.now()}`,
        type: "user",
        text: trimmed || attachments.map((item) => item.name).join(", "),
        time: { created: Date.now() },
      }
      setMessages((current) => [...current, optimistic])
      await api.prompt(sessionID, trimmed, attachments)
    },
    [sessionID],
  )

  return { messages, live, loading, send, reload: load }
}
