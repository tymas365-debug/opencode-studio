import { useEffect, useMemo, useRef, useState } from "react"
import { Command, FileText, Loader2, Mic, Send, Square, TriangleAlert, Wand2, X } from "lucide-react"
import type { AgentInfo, Attachment, CommandInfo, ModelInfo, ModelRef, SkillInfo } from "../lib/types"
import { local } from "../lib/local"
import { blobToWav } from "../lib/audio"
import { onSkillQueued, takeQueuedSkill } from "../lib/skillQueue"
import { onCompose, takeCompose } from "../lib/composeQueue"
import { getActivePane, setActivePane } from "../lib/activePane"
import { onDictationRequest, takeDictationRequest } from "../lib/dictationQueue"
import { AttachMenu } from "./AttachMenu"
import { AgentPicker, ModelPicker } from "./Pickers"
import { t } from "../lib/i18n"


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
  /** Returning false means the message never left: the composer keeps the text. */
  onSend: (text: string, attachments: Attachment[]) => boolean | Promise<boolean | void> | void
  onStop: () => void
  disabled?: boolean
  /** Where the unsent draft belongs: survives a reload, a crash and a session switch. */
  draftKey?: string | null
  /** Split view renders two composers; only the one with attention takes the mic. */
  pane?: "main" | "secondary"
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
  draftKey,
  pane = "main",
}: ComposerProps) {
  const [value, setValue] = useState("")
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [commandIndex, setCommandIndex] = useState(0)
  const [dictation, setDictation] = useState<"idle" | "starting" | "recording" | "transcribing">("idle")
  const [seconds, setSeconds] = useState(0)
  const [level, setLevel] = useState(0)
  const [dictated, setDictated] = useState(false)
  const [noteSaved, setNoteSaved] = useState(false)
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const meter = useRef<{ ctx: AudioContext; raf: number } | null>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const insertRef = useRef<(text: string) => void>(() => {})
  const loadedDraft = useRef<string | null>(null)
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
    if (meter.current) {
      cancelAnimationFrame(meter.current.raf)
      void meter.current.ctx.close().catch(() => undefined)
      meter.current = null
    }
    setLevel(0)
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

  // A draft belongs to its session: a reload or a crash must not eat typed text.
  useEffect(() => {
    if (!draftKey) {
      loadedDraft.current = null
      return
    }
    let saved = ""
    try {
      saved = window.localStorage.getItem(`ocstudio.draft:${draftKey}`) ?? ""
    } catch {
      saved = ""
    }
    // The first session may be chosen after the person already started typing:
    // keep those words instead of replacing them with an empty draft.
    if (loadedDraft.current === null && (area.current?.value ?? "").trim()) {
      loadedDraft.current = draftKey
      return
    }
    setValue(saved)
    loadedDraft.current = draftKey
  }, [draftKey])

  useEffect(() => {
    if (!draftKey || loadedDraft.current !== draftKey) return
    const timer = window.setTimeout(() => {
      try {
        if (value) window.localStorage.setItem(`ocstudio.draft:${draftKey}`, value)
        else window.localStorage.removeItem(`ocstudio.draft:${draftKey}`)
      } catch {
        /* private mode */
      }
    }, 400)
    return () => window.clearTimeout(timer)
  }, [value, draftKey])

  // The debounce above is cancelled when the composer unmounts (leaving the tab),
  // so the last keystrokes have to be flushed synchronously on the way out.
  const latestDraft = useRef(value)
  latestDraft.current = value
  useEffect(() => {
    if (!draftKey) return
    const key = `ocstudio.draft:${draftKey}`
    return () => {
      try {
        if (latestDraft.current) window.localStorage.setItem(key, latestDraft.current)
        else window.localStorage.removeItem(key)
      } catch {
        /* private mode */
      }
    }
  }, [draftKey])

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

  // The palette and the diff review drop text here without re-mounting the chat.
  insertRef.current = insert

  useEffect(() => {
    const apply = (text: string) => insertRef.current(text)
    const stopListening = onCompose(apply)
    const pending = takeCompose()
    if (pending) apply(pending)
    return stopListening
  }, [])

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
      if (result.text) {
        insert(result.text)
        setDictated(true)
      } else setVoiceError(t("Не расслышал — попробуй ещё раз"))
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
      // Live microphone level: shows that the take is really being recorded.
      try {
        const ctx = new AudioContext()
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 256
        ctx.createMediaStreamSource(media).connect(analyser)
        const data = new Uint8Array(analyser.frequencyBinCount)
        const tick = () => {
          if (!meter.current) return
          analyser.getByteTimeDomainData(data)
          let sum = 0
          for (const value of data) sum += Math.abs(value - 128) / 128
          setLevel(Math.min(1, (sum / data.length) * 3))
          meter.current.raf = requestAnimationFrame(tick)
        }
        meter.current = { ctx, raf: requestAnimationFrame(tick) }
      } catch {
        /* level meter is a nicety */
      }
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
      // Split view has two composers; the shortcut belongs to the pane the user touched last.
      if (getActivePane() !== pane) return
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "m") {
        event.preventDefault()
        controls.current.toggle()
        return
      }
      // Same key as the global one, for the browser build and for a focused window.
      if ((event.ctrlKey || event.metaKey) && event.altKey && !event.shiftKey && event.code === "Space") {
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
  }, [dictation, pane])

  // The global key is registered by the shell and arrives as a request; a
  // request that came before this composer mounted is still honoured once.
  useEffect(() => {
    const run = () => controls.current.toggle()
    const off = onDictationRequest(run)
    if (takeDictationRequest()) run()
    return off
  }, [])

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

  const secretMatch = value.match(/\b(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/)
  const slash = value.startsWith("/") && !value.slice(1).includes(" ") ? value.slice(1).toLowerCase() : null
  const commandList = useMemo(() => {
    if (slash === null) return []
    return commands.filter((command) => command.name.toLowerCase().includes(slash)).slice(0, 7)
  }, [commands, slash])

  const sending = useRef(false)

  const submit = async () => {
    if ((!value.trim() && attachments.length === 0) || disabled || sending.current) return
    sending.current = true
    try {
      // Do not clear the field until the API accepts the message: a failed send
      // must not cost the user a prompt they spent minutes writing.
      const sent = await onSend(value, attachments)
      if (sent === false) return
      setValue("")
      setAttachments([])
      setDictated(false)
      if (draftKey) {
        try {
          window.localStorage.removeItem(`ocstudio.draft:${draftKey}`)
        } catch {
          /* private mode */
        }
      }
    } finally {
      sending.current = false
    }
  }

  const dropFiles = async (files: File[]) => {
    const added: Attachment[] = []
    for (const file of files.slice(0, 10)) {
      try {
        const uri = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result))
          reader.onerror = () => reject(reader.error)
          reader.readAsDataURL(file)
        })
        added.push({ uri, name: file.name, size: file.size, kind: "upload" })
      } catch {
        /* unreadable file */
      }
    }
    if (added.length) setAttachments((current) => [...current, ...added])
  }

  return (
    <div
      onPointerDownCapture={() => setActivePane(pane)}
      onFocusCapture={() => setActivePane(pane)}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) event.preventDefault()
      }}
      onDrop={(event) => {
        const files = Array.from(event.dataTransfer.files ?? [])
        if (!files.length) return
        event.preventDefault()
        void dropFiles(files)
      }}
      className="border-t border-line/80 bg-black/25 px-4 py-3.5 backdrop-blur-xl"
    >
      <div className="w-full">
        <div className="glass-sunken relative rounded-2xl transition-[border-color,box-shadow] duration-200 focus-within:border-accent/35 focus-within:shadow-[0_0_0_3px_color-mix(in_oklab,var(--color-accent)_16%,transparent)]">
        {commandList.length > 0 && (
          <div className="glass-pop absolute bottom-full left-0 z-40 mb-2 w-full overflow-hidden rounded-xl p-1.5">
            <div className="flex items-center gap-1.5 px-2 py-1 font-mono text-[10.5px] uppercase tracking-[0.14em] text-faint">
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
                  className="grid size-6 shrink-0 place-items-center rounded text-faint transition-colors hover:text-bad"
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
          id="composer-input"
          className="max-h-[168px] w-full resize-none bg-transparent px-4 pt-3 text-[13.5px] leading-relaxed outline-none disabled:cursor-not-allowed disabled:opacity-50"
        />

        {secretMatch && (
          <div className="flex items-center gap-1.5 px-3.5 pb-1 text-[10.5px] text-warn">
            <TriangleAlert size={10} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">{t("Похоже, в тексте API-ключ — он уйдёт в чат и модели.")}</span>
            <button
              type="button"
              onClick={() => setValue((current) => current.split(secretMatch[0]).join("[секрет]"))}
              className="shrink-0 rounded border border-warn/40 px-1.5 py-0.5 text-[10px] text-warn hover:bg-warn/10"
            >
              {t("Скрыть ключ")}
            </button>
          </div>
        )}

        {dictated && dictation === "idle" && (
          <div className="flex flex-wrap items-center gap-1.5 px-3.5 pb-1 text-[10.5px] text-accent/80">
            <Mic size={10} />
            {t("надиктовано голосом — проверь текст перед отправкой")}
            <button
              type="button"
              data-testid="voice-note-save"
              disabled={!value.trim()}
              onClick={() =>
                void local
                  .addMemory({ text: value.trim(), kind: "fact" })
                  .then(() => setNoteSaved(true))
                  .catch(() => undefined)
              }
              className="ml-auto rounded border border-accent/35 px-1.5 py-0.5 text-[10px] text-accent transition-colors hover:bg-accent/10 disabled:opacity-40"
            >
              {noteSaved ? t("сохранено в память") : t("В память")}
            </button>
          </div>
        )}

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
            {t(" Слушаю… Esc — отменить, кнопка — распознать ")}
            <span className="ml-1 inline-block h-1 w-16 overflow-hidden rounded-full bg-white/10">
              <span className="block h-full bg-bad transition-[width] duration-75" style={{ width: `${Math.round(level * 100)}%` }} />
            </span>
          </div>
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
            title={t("Голосовой ввод · Ctrl+Shift+M или Ctrl+Alt+Space")}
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
          <span className="ml-auto hidden font-mono text-[10.5px] text-faint lg:block">
            {t(" Enter — отправить · Shift+Enter — строка ")}</span>
          {busy ? (
            <span className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={submit}
                disabled={(!value.trim() && attachments.length === 0) || disabled}
                aria-label={t("В очередь")}
                title={t("Отправить в текущий ход: сообщение встанет в очередь")}
                className="flex size-8 items-center justify-center rounded-lg border border-accent/40 bg-accent/10 text-accent transition-colors hover:bg-accent/20 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Send size={12} />
              </button>
              <button
                type="button"
                onClick={onStop}
                className="flex size-8 items-center justify-center rounded-lg border border-bad/40 bg-bad/15 text-bad transition-colors hover:bg-bad/25"
                aria-label={t("Остановить")}
                title={t("Остановить выполнение")}
              >
                <Square size={12} fill="currentColor" />
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={submit}
              disabled={(!value.trim() && attachments.length === 0) || disabled}
              className="flex size-9 items-center justify-center rounded-lg bg-accent text-on-accent shadow-[0_8px_20px_-10px_rgba(255,61,110,0.9)] transition-[filter,background-color] duration-200 hover:brightness-110 disabled:cursor-not-allowed disabled:bg-accent/20 disabled:text-text/55 disabled:shadow-none"
              aria-label={t("Отправить")}
            >
              <Send size={14} />
            </button>
          )}
        </div>
      </div>
      </div>
    </div>
  )
}


