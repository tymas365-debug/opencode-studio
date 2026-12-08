import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react"
import { Bot, Check, ChevronDown, Search, Sparkles } from "lucide-react"
import type { AgentInfo, ModelInfo, ModelRef } from "../lib/types"
import { compact } from "../lib/format"
import { t } from "../lib/i18n"
import { claimPopover, releasePopover } from "../lib/popover"

function label(model: ModelInfo) {
  return model.name || model.modelID || model.id
}

/** Model list with a real combobox contract: arrows move the active option, Enter picks. */
export function ModelPicker({ models, value, onChange }: { models: ModelInfo[]; value: ModelRef | null; onChange: (model: ModelRef) => void }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [cursor, setCursor] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const base = useId()

  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    claimPopover(close)
    const onDown = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    return () => {
      releasePopover(close)
      document.removeEventListener("mousedown", onDown)
    }
  }, [open])

  const grouped = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const filtered = models.filter((model) => {
      if (!needle) return true
      return `${model.name} ${model.modelID} ${model.providerID}`.toLowerCase().includes(needle)
    })
    const groups = new Map<string, ModelInfo[]>()
    for (const model of filtered) {
      const bucket = groups.get(model.providerID) ?? []
      bucket.push(model)
      groups.set(model.providerID, bucket)
    }
    return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [models, query])

  const flat = useMemo(() => grouped.flatMap(([, items]) => items), [grouped])

  useEffect(() => {
    setCursor(0)
  }, [query, open])

  useEffect(() => {
    if (!open) return
    list.current?.querySelector<HTMLElement>(`[data-idx="${cursor}"]`)?.scrollIntoView({ block: "nearest" })
  }, [cursor, open])

  const close = (restoreFocus = true) => {
    setOpen(false)
    setQuery("")
    if (restoreFocus) trigger.current?.focus()
  }

  const choose = (model: ModelInfo) => {
    onChange({ id: model.id, providerID: model.providerID, variant: value?.variant })
    close()
  }

  const onSearchKey = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault()
      close()
      return
    }
    if (event.key === "ArrowDown") {
      event.preventDefault()
      setCursor((index) => Math.min(flat.length - 1, index + 1))
      return
    }
    if (event.key === "ArrowUp") {
      event.preventDefault()
      setCursor((index) => Math.max(0, index - 1))
      return
    }
    if (event.key === "Home") {
      event.preventDefault()
      setCursor(0)
      return
    }
    if (event.key === "End") {
      event.preventDefault()
      setCursor(flat.length - 1)
      return
    }
    if (event.key === "Enter") {
      event.preventDefault()
      const pick = flat[cursor]
      if (pick) choose(pick)
    }
  }

  const selected = models.find((model) => model.id === value?.id && model.providerID === value?.providerID)
  const current = selected ? label(selected) : value?.id ?? t("модель")
  const activeID = open && flat[cursor] ? `${base}-opt-${cursor}` : undefined

  return (
    <div ref={box} className="relative">
      <button
        ref={trigger}
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${base}-list` : undefined}
        aria-label={`${t("Модель")}: ${current}`}
        className="flex h-8 max-w-[210px] items-center gap-1.5 rounded-lg border border-line bg-white/[0.04] px-2.5 text-[11.5px] text-muted transition-colors hover:border-white/20 hover:text-text"
      >
        <Sparkles size={12} className="shrink-0 text-accent/80" />
        <span className="truncate">{current}</span>
        <ChevronDown size={12} className={`shrink-0 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="glass-pop absolute bottom-full left-0 z-40 mb-2 w-[330px] overflow-hidden rounded-xl">
          <div className="flex items-center gap-2 border-b border-line px-3 py-2">
            <Search size={13} className="text-faint" />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onSearchKey}
              placeholder={t("Найти модель")}
              role="combobox"
              aria-label={t("Найти модель")}
              aria-expanded
              aria-controls={`${base}-list`}
              aria-autocomplete="list"
              aria-activedescendant={activeID}
              className="h-6 w-full bg-transparent text-[12px] outline-none placeholder:text-faint"
            />
          </div>
          <div ref={list} id={`${base}-list`} role="listbox" aria-label={t("Модели")} className="max-h-[290px] overflow-y-auto p-1.5">
            {grouped.length === 0 && <p className="px-2 py-6 text-center text-[12px] text-faint">{t("Ничего не нашлось")}</p>}
            {grouped.map(([provider, items], groupIndex) => {
              const offset = grouped.slice(0, groupIndex).reduce((sum, [, bucket]) => sum + Math.min(40, bucket.length), 0)
              return (
                <div key={provider} className="mb-1" role="group" aria-label={provider}>
                  <div className="px-2 py-1 font-mono text-[10.5px] uppercase tracking-[0.16em] text-faint">{provider}</div>
                  {items.slice(0, 40).map((model, index) => {
                    const position = offset + index
                    const chosen = model.id === value?.id && model.providerID === value.providerID
                    const active = position === cursor
                    return (
                      <button
                        key={`${model.providerID}:${model.id}`}
                        type="button"
                        id={`${base}-opt-${position}`}
                        data-idx={position}
                        role="option"
                        aria-selected={chosen}
                        tabIndex={-1}
                        onMouseEnter={() => setCursor(position)}
                        onClick={() => choose(model)}
                        className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] transition-colors ${
                          active ? "bg-white/[0.08] text-text" : chosen ? "text-text" : "text-muted"
                        }`}
                      >
                        <span className="min-w-0 flex-1 truncate">{label(model)}</span>
                        {model.limit?.context ? (
                          <span className="shrink-0 font-mono text-[10.5px] text-faint">{compact(model.limit.context)} ctx</span>
                        ) : null}
                        {chosen && <Check size={12} className="shrink-0 text-accent" />}
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

/** Agent list: focus travels into the options, Escape returns it to the trigger. */
export function AgentPicker({ agents, value, onChange }: { agents: AgentInfo[]; value: string; onChange: (agent: string) => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const options = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    claimPopover(close)
    const onDown = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    return () => {
      releasePopover(close)
      document.removeEventListener("mousedown", onDown)
    }
  }, [open])

  if (agents.length === 0) return null

  const focusAt = (index: number) => {
    const items = options.current.filter((item): item is HTMLButtonElement => Boolean(item))
    if (items.length === 0) return
    items[(index + items.length) % items.length].focus()
  }

  const openWith = (edge: "first" | "last") => {
    setOpen(true)
    window.setTimeout(() => {
      const items = options.current.filter((item): item is HTMLButtonElement => Boolean(item))
      if (items.length === 0) return
      ;(edge === "first" ? items[0] : items[items.length - 1]).focus()
    }, 30)
  }

  const onOptionKey = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "Escape") {
      event.preventDefault()
      setOpen(false)
      trigger.current?.focus()
      return
    }
    if (event.key === "ArrowDown") {
      event.preventDefault()
      focusAt(index + 1)
      return
    }
    if (event.key === "ArrowUp") {
      event.preventDefault()
      focusAt(index - 1)
      return
    }
    if (event.key === "Home") {
      event.preventDefault()
      focusAt(0)
      return
    }
    if (event.key === "End") {
      event.preventDefault()
      focusAt(agents.length - 1)
    }
  }

  return (
    <div ref={box} className="relative">
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen((state) => !state)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault()
            openWith("first")
          } else if (event.key === "ArrowUp") {
            event.preventDefault()
            openWith("last")
          }
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${t("Агент")}: ${value || "agent"}`}
        className="flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white/[0.04] px-2.5 text-[11.5px] text-muted transition-colors hover:border-white/20 hover:text-text"
      >
        <Bot size={12} className="shrink-0 text-accent-soft/80" />
        <span className="max-w-[110px] truncate">{value || "agent"}</span>
        <ChevronDown size={11} className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div role="listbox" aria-label={t("Агенты")} className="glass-pop absolute bottom-full left-0 z-40 mb-2 w-[220px] rounded-xl p-1.5">
          {agents.map((agent, index) => (
            <button
              key={agent.id}
              ref={(node) => {
                options.current[index] = node
              }}
              type="button"
              role="option"
              aria-selected={agent.id === value}
              tabIndex={-1}
              onKeyDown={(event) => onOptionKey(event, index)}
              onClick={() => {
                onChange(agent.id)
                setOpen(false)
                trigger.current?.focus()
              }}
              className={`flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] transition-colors focus:bg-white/[0.08] ${
                agent.id === value ? "bg-white/[0.08] text-text" : "text-muted hover:bg-white/[0.05] hover:text-text"
              }`}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate">{agent.name || agent.id}</span>
                {agent.description && (
                  <span className="block truncate text-[10.5px] leading-snug text-faint">{agent.description}</span>
                )}
              </span>
              {agent.id === value && <Check size={12} className="shrink-0 text-accent" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
