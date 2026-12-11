import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react"
import { speechChunks, speechText } from "./format"
import { local } from "./local"
import { t } from "./i18n"


const AUTO_KEY = "ocstudio.autospeak"
const ENGINE_KEY = "ocstudio.voiceEngine"
const MODE_KEY = "ocstudio.speechMode"

export type VoiceEngine = "piper" | "live" | "live-fallback"
/** Read the whole answer, or the opening thought with a note that the rest is on screen. */
export type SpeechMode = "full" | "summary"

interface VoiceContextValue {
  /** A message is being read out loud right now. */
  speaking: boolean
  /** Plain text of the message being read, to highlight its own button. */
  spoken: string | null
  /** Read every finished answer automatically. */
  auto: boolean
  setAuto: (value: boolean) => void
  /** Which narrator to use: local Piper, Gemini Live, or Live with Piper as a fallback. */
  engine: VoiceEngine
  setEngine: (value: VoiceEngine) => void
  /** Full text or the gist; long technical answers are unreadable in full. */
  mode: SpeechMode
  setMode: (value: SpeechMode) => void
  error: string | null
  clearError: () => void
  speak: (text: string) => Promise<boolean>
  /** A short status line, skipped while a longer answer is being read. */
  announce: (text: string) => void
  stop: () => Promise<void>
}

const VoiceContext = createContext<VoiceContextValue | null>(null)

function describe(cause: unknown): string {
  const text = cause instanceof Error ? cause.message : String(cause)
  if (text.includes("HTTP 503")) return t("Встроенный голос не отвечает — переустанови приложение")
  return text.replace(/^local \/local\/voice\/\w+: /, "")
}

export function VoiceProvider({ children }: { children: React.ReactNode }) {
  const [speaking, setSpeaking] = useState(false)
  const [spoken, setSpoken] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [auto, setAutoState] = useState(() => {
    try {
      return window.localStorage.getItem(AUTO_KEY) === "1"
    } catch {
      return false
    }
  })
  const [engine, setEngineState] = useState<VoiceEngine>(() => {
    try {
      const saved = window.localStorage.getItem(ENGINE_KEY)
      if (saved === "piper" || saved === "live" || saved === "live-fallback") return saved
    } catch {
      /* private mode */
    }
    return "live-fallback"
  })
  const [mode, setModeState] = useState<SpeechMode>(() => {
    try {
      // Reading a two-thousand-word answer aloud is useless, so the gist wins by default.
      return window.localStorage.getItem(MODE_KEY) === "full" ? "full" : "summary"
    } catch {
      return "summary"
    }
  })
  const modeRef = useRef(mode)
  modeRef.current = mode

  const audio = useRef<HTMLAudioElement | null>(null)
  const playbackDone = useRef<(() => void) | null>(null)
  const session = useRef(0)
  const mounted = useRef(true)
  const speakingRef = useRef(false)
  speakingRef.current = speaking

  useEffect(
    () => () => {
      mounted.current = false
      session.current += 1
      playbackDone.current?.()
      playbackDone.current = null
      const player = audio.current
      audio.current = null
      if (player) {
        try {
          player.pause()
          player.src = ""
        } catch {
          /* already stopped */
        }
      }
    },
    [],
  )

  const stop = useCallback(async () => {
    session.current += 1
    playbackDone.current?.()
    playbackDone.current = null
    const player = audio.current
    audio.current = null
    if (player) {
      try {
        player.pause()
        player.src = ""
      } catch {
        /* already stopped */
      }
    }
    setSpeaking(false)
    setSpoken(null)
    void local.voiceStop().catch(() => undefined)
  }, [])

  // Typing means the user is engaging with the screen: the reading stops instead
  // of talking over them. Pausing a server-side stream is not possible, and a
  // half-paused sentence is worse than a clean stop — the answer can be replayed.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!speakingRef.current) return
      const target = event.target as HTMLElement | null
      if (!target) return
      const typing = target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable === true
      if (!typing) return
      if (event.key.length !== 1 && event.key !== "Backspace" && event.key !== "Delete" && event.key !== "Enter") return
      void stop()
    }
    document.addEventListener("keydown", onKey, true)
    return () => document.removeEventListener("keydown", onKey, true)
  }, [stop])

  const play = useCallback(
    (url: string) =>
      new Promise<void>((resolve) => {
        const player = new Audio(url)
        audio.current = player
        const finish = () => {
          if (audio.current === player) audio.current = null
          if (playbackDone.current === finish) playbackDone.current = null
          resolve()
        }
        playbackDone.current = finish
        player.onended = finish
        player.onerror = finish
        void player.play().catch(finish)
      }),
    [],
  )

  const speak = useCallback(
    async (text: string) => {
      // The server owns the "read only the summary" rule: it strips code and
      // tables. The closing phrase is ours, because the interface language is ours.
      const prepared = await local
        .voicePrepare(text, modeRef.current)
        .catch(() => null)
      const clean = speechText(
        prepared ? `${prepared.text}${prepared.truncated ? ` ${t("Дальше на экране.")}` : ""}` : text,
      )
      const chunks = speechChunks(clean)
      if (!chunks.length) return false

      const run = ++session.current
      const player = audio.current
      audio.current = null
      if (player) {
        try {
          player.pause()
          player.src = ""
        } catch {
          /* already stopped */
        }
      }

      setSpoken(clean)
      setSpeaking(true)
      setError(null)

      const synthesize = (part: string) => local.voiceSpeak(part).then((result) => result.url)

      try {
        if (engine !== "piper") {
          // Gemini Live reads the answer verbatim and does not spend the cloud
          // TTS quota. "live" wants the cloud only; the fallback mode drops to
          // Piper when the proxy or network is unavailable.
          const live = await local.voiceLive(clean).catch(() => null)
          if (run !== session.current) return true
          if (live?.ok) return true
          if (engine === "live") {
            if (mounted.current && run === session.current) {
              setError(
                t("Gemini Live недоступен. Включи VPN или прокси, либо выбери другой движок озвучки."),
              )
            }
            return false
          }
        }

        // Pipeline: play the current chunk while the next one is being synthesised.
        let next = synthesize(chunks[0])
        for (let index = 0; index < chunks.length; index += 1) {
          const url = await next
          if (run !== session.current) return true
          if (index + 1 < chunks.length) next = synthesize(chunks[index + 1])
          await play(url)
          if (run !== session.current) return true
        }
        return true
      } catch (cause) {
        if (mounted.current && run === session.current) setError(describe(cause))
        return false
      } finally {
        if (mounted.current && run === session.current) {
          setSpeaking(false)
          setSpoken(null)
        }
      }
    },
    [play],
  )

  const announce = useCallback(
    (text: string) => {
      // Never cut a full answer off with a status line.
      if (speakingRef.current || !text.trim()) return
      void speak(text)
    },
    [speak],
  )

  const setAuto = useCallback(
    (value: boolean) => {
      setAutoState(value)
      try {
        window.localStorage.setItem(AUTO_KEY, value ? "1" : "0")
      } catch {
        /* private mode */
      }
      if (!value) void stop()
    },
    [stop],
  )

  const setEngine = useCallback(
    (value: VoiceEngine) => {
      setEngineState(value)
      try {
        window.localStorage.setItem(ENGINE_KEY, value)
      } catch {
        /* private mode */
      }
      void stop()
    },
    [stop],
  )

  const setMode = useCallback(
    (value: SpeechMode) => {
      setModeState(value)
      try {
        window.localStorage.setItem(MODE_KEY, value)
      } catch {
        /* private mode */
      }
      // The rule changes what gets said, so a sentence already playing is stale.
      void stop()
    },
    [stop],
  )

  const clearError = useCallback(() => setError(null), [])

  return (
    <VoiceContext.Provider
      value={{ speaking, spoken, auto, setAuto, engine, setEngine, mode, setMode, error, clearError, speak, announce, stop }}
    >
      {children}
    </VoiceContext.Provider>
  )
}

export function useVoice(): VoiceContextValue {
  const value = useContext(VoiceContext)
  if (!value) throw new Error("useVoice must be used inside VoiceProvider")
  return value
}
