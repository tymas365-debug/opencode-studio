import { useEffect, useMemo, useRef, useState } from "react"
import {
  Bot,
  Check,
  ChevronDown,
  Command,
  FileText,
  Loader2,
  Mic,
  Search,
  Send,
  Sparkles,
  Square,
  TriangleAlert,
  Wand2,
  X,
} from "lucide-react"
import type { AgentInfo, Attachment, CommandInfo, ModelInfo, ModelRef, SkillInfo } from "../lib/types"
import { compact } from "../lib/format"
import { local } from "../lib/local"
import { blobToWav } from "../lib/audio"
import { onSkillQueued, takeQueuedSkill } from "../lib/skillQueue"
import { AttachMenu } from "./AttachMenu"
import { t } from "../lib/i18n"


interface ModelPickerProps {
  models: ModelInfo[]
  value: ModelRef | null
  onChange: (model: ModelRef) => void
}

function label(model: ModelInfo) {
  return model.name || model.modelID || model.id
}

function ModelPicker({ models, value, onChange }: ModelPickerProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("keydown", onKey)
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

  const selected = models.find((model) => model.id === value?.id && model.providerID === value?.providerID)
  const current = selected ? label(selected) : value?.id ?? t("модель")

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((state) => !state)}
        aria-haspopup="listbox"
        aria-expanded={open}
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
              placeholder={t("Найти модель")}
              className="h-6 w-full bg-transparent text-[12px] outline-none placeholder:text-faint"
            />
          </div>
          <div role="listbox" className="max-h-[290px] overflow-y-auto p-1.5">
            {grouped.length === 0 && <p className="px-2 py-6 text-center text-[12px] text-faint">{t("Ничего не нашлось")}</p>}
            {grouped.map(([provider, items]) => (
              <div key={provider} className="mb-1">
                <div className="px-2 py-1 font-mono text-[9px] uppercase tracking-[0.16em] text-faint">{provider}</div>
                {items.slice(0, 40).map((model) => {
                  const active = model.id === value?.id && model.providerID === value.providerID
                  return (
                    <button
                      key={`${model.providerID}:${model.id}`}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => {
                        onChange({ id: model.id, providerID: model.providerID, variant: value?.variant })
                        setOpen(false)
                        setQuery("")
                      }}
                      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] transition-colors ${
                        active ? "bg-white/[0.08] text-text" : "text-muted hover:bg-white/[0.05] hover:text-text"
                      }`}
                    >
                      <span className="min-w-0 flex-1 truncate">{label(model)}</span>
                      {model.limit?.context ? (
                        <span className="shrink-0 font-mono text-[9.5px] text-faint">{compact(model.limit.context)} ctx</span>
                      ) : null}
                      {active && <Check size={12} className="shrink-0 text-accent" />}
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function AgentPicker({ agents, value, onChange }: { agents: AgentInfo[]; value: string; onChange: (agent: string) => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    return () => document.removeEventListener("mousedown", onDown)
  }, [open])

  if (agents.length === 0) return null

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((state) => !state)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white/[0.04] px-2.5 text-[11.5px] text-muted transition-colors hover:border-white/20 hover:text-text"
      >
        <Bot size={12} className="shrink-0 text-accent-soft/80" />
        <span className="max-w-[110px] truncate">{value || "agent"}</span>
        <ChevronDown size={11} className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div role="listbox" className="glass-pop absolute bottom-full left-0 z-40 mb-2 w-[220px] rounded-xl p-1.5">
          {agents.map((agent) => (
            <button
              key={agent.id}
              type="button"
              role="option"
              aria-selected={agent.id === value}
              onClick={() => {
                onChange(agent.id)
                setOpen(false)
              }}
              className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] transition-colors ${
                agent.id === value ? "bg-white/[0.08] text-text" : "text-muted hover:bg-white/[0.05] hover:text-text"
              }`}
            >
              <span className="min-w-0 flex-1 truncate">{agent.name || agent.id}</span>
              {agent.id === value && <Check size={12} className="shrink-0 text-accent" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

interface ComposerProps {
  busy: boolean
  models: ModelInfo[]
  model: ModelRef | null
  onModel: (model: ModelRef) => void
  agents: AgentInfo[]
  agent: string
  onAgent: (agent: string) => void
  commands: CommandInfo[]
  skills: SkillInfo[]
  directory: string
  onSend: (text: string, attachments: Attachment[]) => void
  onStop: () => void
  disabled?: boolean
}

export function Composer({
  busy,
  models,
  model,
  onModel,
  agents,
  agent,
  onAgent,
  commands,
  skills,
  directory,
  onSend,
  onStop,
  disabled,
}: ComposerProps) {
  const [value, setValue] = useState("")
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [commandIndex, setCommandIndex] = useState(0)
  const [dictation, setDictation] = useState<"idle" | "starting" | "recording" | "transcribing">("idle")
  const [seconds, setSeconds] = useState(0)
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const stream = useRef<MediaStream | null>(null)
  const ticker = useRef<number | null>(null)

  useEffect(() => {
    const element = area.current
    if (!element) return
    element.style.height = "0px"
    element.style.height = `${Math.min(element.scrollHeight, 168)}px`
  }, [value, attachments.length])

  const release = () => {
    stream.current?.getTracks().forEach((track) => track.stop())
    stream.current = null
    if (ticker.current) {
      window.clearInterval(ticker.current)
      ticker.current = null
    }
  }

  // The Skills tab attaches a skill here without leaving the chat flow.
  useEffect(() => {
    const add = (skill: { id: string; name: string }) => {
      if (!skill?.id) return
      setAttachments((list) =>
        list.some((item) => item.kind === "skill" && item.skill?.id === skill.id)
          ? list
          : [...list, { uri: skill.id, name: skill.name, kind: "skill" as const, skill: { id: skill.id, name: skill.name } }],
      )
      window.requestAnimationFrame(() => area.current?.focus())
    }
    const stop = onSkillQueued(add)
    const pending = takeQueuedSkill()
    if (pending) add(pending)
    return stop
  }, [])

  // Whisper returns plain text: drop it at the caret, keeping the sentence readable.
  const insert = (text: string) => {
    const element = area.current
    const current = element?.value ?? value
    const from = element?.selectionStart ?? current.length
    const to = element?.selectionEnd ?? current.length
    const before = current.slice(0, from)
    const after = current.slice(to)
    const lead = before && !/\s$/.test(before) ? " " : ""
    const tail = after && !/^\s/.test(after) ? " " : ""
    const next = `${before}${lead}${text}${tail}${after}`
    setValue(next)
    const caret = before.length + lead.length + text.length + tail.length
    window.requestAnimationFrame(() => {
      element?.focus()
      element?.setSelectionRange(caret, caret)
    })
  }

  const finish = async (type: string) => {
    release()
    const blob = new Blob(chunks.current, { type })
    chunks.current = []
    if (blob.size < 900) {
      setDictation("idle")
      setVoiceError(t("Слишком короткая запись"))
      return
    }
    try {
      const wav = await blobToWav(blob)
      const result = await local.voiceTranscribe(wav)
      if (result.text) insert(result.text)
      else setVoiceError(t("Не расслышал — попробуй ещё раз"))
    } catch (cause) {
      const message = cause instanceof Error ? cause.message.replace(/^local \/local\/voice\/\w+: /, "") : ""
      setVoiceError(message || t("Распознавание не удалось"))
    } finally {
      setDictation("idle")
    }
  }

  const stop = () => {
    const active = recorder.current
    if (active && active.state === "recording") {
      setDictation("transcribing")
      active.stop()
    }
  }

  const cancel = () => {
    const active = recorder.current
    if (active && active.state !== "inactive") {
      active.onstop = null
      active.stop()
    }
    recorder.current = null
    chunks.current = []
    release()
    setDictation("idle")
  }

  const start = async () => {
    if (dictation !== "idle") return
    setVoiceError(null)
    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceError(t("Браузер не даёт доступ к микрофону"))
      return
    }
    setDictation("starting")
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
      stream.current = media
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find(
        (candidate) => MediaRecorder.isTypeSupported?.(candidate) ?? false,
      )
      const recorderInstance = new MediaRecorder(media, mime ? { mimeType: mime } : undefined)
      chunks.current = []
      recorderInstance.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.current.push(event.data)
      }
      recorderInstance.onstop = () => void finish(recorderInstance.mimeType || "audio/webm")
      recorderInstance.start(250)
      recorder.current = recorderInstance
      setSeconds(0)
      ticker.current = window.setInterval(() => {
        setSeconds((current) => {
          if (current >= 119) {
            stop()
            return current
          }
          return current + 1
        })
      }, 1000)
      setDictation("recording")
    } catch {
      release()
      setDictation("idle")
      setVoiceError(t("Микрофон недоступен — разреши доступ в браузере"))
    }
  }

  // Ctrl+Shift+M toggles dictation from anywhere, Escape throws the take away.
  const controls = useRef({ toggle: () => {}, cancel: () => {} })

  useEffect(() => {
    controls.current = {
      toggle: () => {
        if (dictation === "idle") void start()
        else if (dictation === "recording") stop()
      },
      cancel,
    }
  })

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "m") {
        event.preventDefault()
        controls.current.toggle()
        return
      }
      if (event.key === "Escape" && dictation === "recording") {
        event.preventDefault()
        controls.current.cancel()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [dictation])

  useEffect(
    () => () => {
      const active = recorder.current
      if (active && active.state !== "inactive") {
        active.onstop = null
        active.stop()
      }
      release()
    },
    [],
  )

  const slash = value.startsWith("/") && !value.slice(1).includes(" ") ? value.slice(1).toLowerCase() : null
  const commandList = useMemo(() => {
    if (slash === null) return []
    return commands.filter((command) => command.name.toLowerCase().includes(slash)).slice(0, 7)
  }, [commands, slash])

  const submit = () => {
    if ((!value.trim() && attachments.length === 0) || disabled) return
    onSend(value, attachments)
    setValue("")
    setAttachments([])
  }

  return (
    <div className="border-t border-line/80 bg-black/25 px-4 py-3.5 backdrop-blur-xl">
      <div className="glass-sunken relative rounded-2xl transition-colors duration-200 focus-within:border-white/20">
        {commandList.length > 0 && (
          <div className="glass-pop absolute bottom-full left-0 z-40 mb-2 w-full overflow-hidden rounded-xl p-1.5">
            <div className="flex items-center gap-1.5 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.14em] text-faint">
              <Command size={10} /> {t(" команды ")}</div>
            {commandList.map((command, index) => (
              <button
                key={command.name}
                type="button"
                onMouseEnter={() => setCommandIndex(index)}
                onClick={() => {
                  setValue(`/${command.name} `)
                  area.current?.focus()
                }}
                className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] ${
                  index === commandIndex ? "bg-white/[0.08] text-text" : "text-muted"
                }`}
              >
                <span className="max-w-[46%] shrink-0 truncate font-mono text-[11px] text-accent/85">/{command.name}</span>
                <span className="min-w-0 flex-1 truncate text-[11px] text-faint">{command.description ?? ""}</span>
              </button>
            ))}
          </div>
        )}

        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-3 pt-2.5">
            {attachments.map((item, index) => (
              <span
                key={`${item.uri}-${index}`}
                className="flex max-w-[220px] items-center gap-1.5 rounded-lg border border-line bg-white/[0.05] px-2 py-1 text-[11px] text-muted"
              >
                {item.kind === "skill" ? <Wand2 size={11} className="text-accent" /> : <FileText size={11} className="text-faint" />}
                <span className="truncate">{item.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachments((list) => list.filter((_, position) => position !== index))}
                  aria-label={t("Убрать {name}", { name: item.name })}
                  className="shrink-0 rounded text-faint transition-colors hover:text-bad"
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        )}

        <textarea
          ref={area}
          value={value}
          onChange={(event) => {
            setValue(event.target.value)
            setCommandIndex(0)
          }}
          onKeyDown={(event) => {
            if (commandList.length > 0) {
              if (event.key === "ArrowDown") {
                event.preventDefault()
                setCommandIndex((index) => (index + 1) % commandList.length)
                return
              }
              if (event.key === "ArrowUp") {
                event.preventDefault()
                setCommandIndex((index) => (index - 1 + commandList.length) % commandList.length)
                return
              }
              if (event.key === "Tab" || (event.key === "Enter" && slash !== null)) {
                event.preventDefault()
                setValue(`/${commandList[commandIndex].name} `)
                return
              }
            }
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault()
              submit()
            }
          }}
          rows={1}
          disabled={disabled}
          placeholder={disabled ? t("Сервис OpenCode недоступен — сообщение не отправить") : t("Напиши задачу агенту…  / — команды")}
          aria-label={t("Сообщение")}
          className="max-h-[168px] w-full resize-none bg-transparent px-4 pt-3 text-[13.5px] leading-relaxed outline-none disabled:cursor-not-allowed disabled:opacity-50"
        />

        {voiceError ? (
          <div className="flex items-center gap-1.5 px-3.5 pb-1 text-[11px] text-bad">
            <TriangleAlert size={11} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">{voiceError}</span>
            <button
              type="button"
              onClick={() => setVoiceError(null)}
              aria-label={t("Скрыть сообщение")}
              className="shrink-0 text-bad/60 transition-colors hover:text-bad"
            >
              <X size={11} />
            </button>
          </div>
        ) : dictation === "recording" ? (
          <div className="flex items-center gap-1.5 px-3.5 pb-1 text-[11px] text-muted">
            <span className="pulse-dot size-1.5 rounded-full bg-bad" />
            {t(" Слушаю… Esc — отменить, кнопка — распознать ")}</div>
        ) : dictation === "transcribing" ? (
          <div className="flex items-center gap-1.5 px-3.5 pb-1 text-[11px] text-muted">
            <Loader2 size={11} className="animate-spin" /> {t(" Распознаю локальным Whisper… ")}</div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2 px-2.5 pb-2">
          <ModelPicker models={models} value={model} onChange={onModel} />
          {agents.length > 1 && <AgentPicker agents={agents} value={agent} onChange={onAgent} />}
          <button
            type="button"
            onClick={() => (dictation === "idle" ? void start() : stop())}
            disabled={disabled || dictation === "starting" || dictation === "transcribing"}
            aria-label={dictation === "recording" ? t("Остановить запись") : t("Набрать текст голосом")}
            title={t("Голосовой ввод · Ctrl+Shift+M")}
            className={`relative flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] transition-colors ${
              dictation === "recording"
                ? "border-bad/50 bg-bad/15 text-bad"
                : "border-line bg-white/[0.04] text-muted hover:border-white/20 hover:text-text"
            } disabled:cursor-wait disabled:opacity-50`}
          >
            {dictation === "transcribing" || dictation === "starting" ? (
              <Loader2 size={13} className="animate-spin" />
            ) : dictation === "recording" ? (
              <Square size={9} fill="currentColor" />
            ) : (
              <Mic size={13} />
            )}
            <span className="hidden sm:inline">
              {dictation === "recording"
                ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
                : dictation === "transcribing"
                  ? t("распознаю")
                  : t("голос")}
            </span>
            {dictation === "recording" && (
              <span className="pulse-dot absolute -right-0.5 -top-0.5 size-2 rounded-full bg-bad ring-2 ring-[#0b0b12]" />
            )}
          </button>
          <AttachMenu
            directory={directory}
            skills={skills}
            onAdd={(items) => setAttachments((list) => [...list, ...items])}
          />
          <span className="ml-auto hidden font-mono text-[9.5px] text-faint lg:block">
            {t(" Enter — отправить · Shift+Enter — строка ")}</span>
          {busy ? (
            <button
              type="button"
              onClick={onStop}
              className="flex size-8 items-center justify-center rounded-lg border border-bad/40 bg-bad/15 text-bad transition-colors hover:bg-bad/25"
              aria-label={t("Остановить")}
              title={t("Остановить выполнение")}
            >
              <Square size={12} fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              onClick={submit}
              disabled={(!value.trim() && attachments.length === 0) || disabled}
              className="flex size-8 items-center justify-center rounded-lg bg-accent text-on-accent shadow-[0_8px_20px_-10px_rgba(255,61,110,0.9)] transition-all duration-200 hover:brightness-110 disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-faint disabled:shadow-none"
              aria-label={t("Отправить")}
            >
              <Send size={14} />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}


