import { useEffect, useState, type ReactNode } from "react"
import qrcode from "qrcode-generator"
import {
  Bell,
  CircleAlert,
  CircleCheck,
  ChevronDown,
  Copy,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mic,
  Minimize2,
  Monitor,
  RefreshCw,
  Server,
  Square,
  Volume1,
  Volume2,
  X,
} from "lucide-react"
import type { Studio } from "../hooks/useStudio"
import { shortenPath, relativeTime } from "../lib/format"
import { local, windowStatus, type LocalState, type ScheduleJob, type UpdateInfo, type VoiceStatus } from "../lib/local"
import { getLang, plural, setLang, t } from "../lib/i18n"
import { capabilityList } from "../lib/caps"
import { buildReport } from "../lib/report"
import { useApiFailures } from "../hooks/useApiFailures"
import { applyPushToTalk, pushToTalkEnabled, rememberPushToTalk } from "../lib/ptt"
import { shortcut } from "../lib/keys"
import { AdminPanel } from "../components/AdminPanel"
import { FeedbackPanel } from "../components/FeedbackPanel"
import { Markdown } from "../components/Markdown"
import { useVoice } from "../lib/voice"
import {
  BROADCAST_KEY,
  NOTIFY_ATTENTION_KEY,
  NOTIFY_KEY,
  NOTIFY_PREVIEW_KEY,
  SOUND_KEY,
  VOICE_ALERTS_KEY,
  notify,
  playChime,
  readFlag,
  requestNotificationPermission,
  writeFlag,
} from "../lib/notify"


const WINDOW_STATUS: Record<ReturnType<typeof windowStatus>, { text: string; tone: string; dot: string }> = {
  open: { text: t("окно открыто"), tone: "text-ok", dot: "bg-ok" },
  minimized: { text: t("окно свёрнуто"), tone: "text-warn", dot: "bg-warn" },
  hidden: { text: t("окно скрыто"), tone: "text-muted", dot: "bg-white/40" },
  absent: { text: t("приложение не запущено"), tone: "text-bad", dot: "bg-bad" },
}

export function SettingsView({ studio }: { studio: Studio }) {
  const [directory, setDirectory] = useState(studio.directory)
  const [saved, setSaved] = useState(false)
  const [machine, setMachine] = useState<LocalState | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus | null>(null)
  const [update, setUpdate] = useState<UpdateInfo | null>(null)
  const [checking, setChecking] = useState(false)
  const [notesOpen, setNotesOpen] = useState(false)
  const [notes, setNotes] = useState<{ version: string; text: string } | null>(null)
  const [notesBusy, setNotesBusy] = useState(false)
  const [jobs, setJobs] = useState<ScheduleJob[]>([])
  const [jobPrompt, setJobPrompt] = useState("")
  const [jobMinutes, setJobMinutes] = useState("60")
  const [jobBusy, setJobBusy] = useState(false)
  const [jobNote, setJobNote] = useState<string | null>(null)
  const [jobMode, setJobMode] = useState<"same" | "new" | "worktree">("same")

  const loadJobs = async () => {
    try {
      const answer = await local.schedule()
      setJobs(answer.jobs ?? [])
    } catch {
      setJobs([])
    }
  }

  useEffect(() => {
    void loadJobs()
  }, [])
  const [adminOpen, setAdminOpen] = useState(false)
  const voice = useVoice()
  const [notifyOn, setNotifyOn] = useState(() => readFlag(NOTIFY_KEY, true))
  const [soundOn, setSoundOn] = useState(() => readFlag(SOUND_KEY, true))
  const [voiceAlerts, setVoiceAlerts] = useState(() => readFlag(VOICE_ALERTS_KEY, false))
  const [notifyAttention, setNotifyAttention] = useState(() => readFlag(NOTIFY_ATTENTION_KEY, false))
  const [remote, setRemote] = useState<{ enabled: boolean; urls?: string[]; error?: string } | null>(null)
  const [phoneNotify, setPhoneNotify] = useState(() => {
    try {
      return window.localStorage.getItem("ocstudio.phoneNotify") === "1"
    } catch {
      return false
    }
  })

  useEffect(() => {
    void local
      .remoteStatus()
      .then(setRemote)
      .catch(() => setRemote(null))
  }, [])

  const toggleRemote = async () => {
    setBusy("remote")
    try {
      const result = await local.remoteToggle(!remote?.enabled)
      setRemote(result)
    } catch {
      setRemote((current) => ({ ...(current ?? { enabled: false }), error: "remote-failed" }))
    } finally {
      setBusy(null)
    }
  }
  const [notifyPreview, setNotifyPreview] = useState(() => readFlag(NOTIFY_PREVIEW_KEY, true))
  const [broadcastOn, setBroadcastOn] = useState(() => readFlag(BROADCAST_KEY, false))
  const [autoHide, setAutoHide] = useState(() => {
    try {
      return window.localStorage.getItem("ocstudio.autohide") === "1"
    } catch {
      return false
    }
  })

  useEffect(() => setDirectory(studio.directory), [studio.directory])

  const failures = useApiFailures()
  const [copied, setCopied] = useState<"idle" | "done" | "failed">("idle")
  const [pttOn, setPttOn] = useState(pushToTalkEnabled)
  const [pttState, setPttState] = useState<"idle" | "ok" | "browser" | "taken" | "off">("idle")

  // The shell registers the key; the page keeps the choice.
  useEffect(() => {
    let alive = true
    void applyPushToTalk(pttOn).then((result) => {
      if (!alive) return
      if (!result) setPttState(pttOn ? "browser" : "off")
      else setPttState(result.ok ? (pttOn ? "ok" : "off") : "taken")
    })
    return () => {
      alive = false
    }
  }, [pttOn])

  const togglePtt = (value: boolean) => {
    setPttOn(value)
    rememberPushToTalk(value)
  }

  const pttHint =
    pttState === "taken"
      ? t("не удалось занять: клавиша занята другой программой")
      : pttState === "browser"
        ? t("в браузере работает только при открытом окне")
        : t("начать и закончить запись из любого окна")

  /** "What changed": the feed's own text for a new version, else the notes shipped with the app. */
  const openNotes = async () => {
    if (notesOpen) {
      setNotesOpen(false)
      return
    }
    setNotesOpen(true)
    if (notes) return
    if (update?.available && update.notes) {
      setNotes({ version: update.latest ?? "", text: update.notes })
      return
    }
    setNotesBusy(true)
    try {
      const answer = await local.changelog()
      const current = (update?.current ?? machine?.appVersion ?? "").replace(/^v/, "")
      const entry = answer.versions.find((item) => item.version === current) ?? answer.versions[0] ?? null
      setNotes(entry ? { version: entry.version, text: entry.notes } : null)
    } catch {
      setNotes(null)
    } finally {
      setNotesBusy(false)
    }
  }

  /** One text block instead of "it broke": versions, paths and the last refusals. */
  const copyReport = async () => {
    const text = buildReport({
      app: machine?.appVersion,
      platform: machine?.platform,
      machine,
      caps: studio.caps,
      failures,
    })
    try {
      await navigator.clipboard.writeText(text)
      setCopied("done")
    } catch {
      setCopied("failed")
    }
    window.setTimeout(() => setCopied("idle"), 2500)
  }

  const refreshMachine = async () => {
    try {
      setMachine(await local.state())
    } catch {
      setMachine(null)
    }
  }

  const checkUpdate = async () => {
    setChecking(true)
    try {
      setUpdate(await local.update())
    } catch {
      setUpdate({ configured: false, current: "" })
    } finally {
      setChecking(false)
    }
  }

  const refreshAll = async () => {    setBusy("diagnostics")
    try {
      await Promise.all([
        refreshMachine(),
        studio.bootstrap(),
        local
          .voiceState()
          .then(setVoiceStatus)
          .catch(() => setVoiceStatus(null)),
      ])
      await checkUpdate()
    } finally {
      setBusy(null)
    }
  }

  useEffect(() => {
    void checkUpdate()
  }, [])

  useEffect(() => {
    void refreshMachine()
  }, [])

  useEffect(() => {
    let alive = true
    const read = async () => {
      try {
        const state = await local.voiceState()
        if (alive) setVoiceStatus(state)
      } catch {
        if (alive) setVoiceStatus(null)
      }
    }
    void read()
    const timer = window.setInterval(read, 4000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [])

  const act = async (action: "minimize" | "hide" | "show") => {
    setBusy(action)
    try {
      await local.action(action)
    } catch {
      /* the status line reports the result */
    } finally {
      setBusy(null)
      await refreshMachine()
    }
  }

  const startService = async () => {
    setBusy("service")
    try {
      await local.ensureService()
    } catch {
      /* the diagnostics row reports the outcome */
    } finally {
      setBusy(null)
      await refreshMachine()
    }
  }

  const toggleAutoHide = () => {
    const next = !autoHide
    setAutoHide(next)
    try {
      window.localStorage.setItem("ocstudio.autohide", next ? "1" : "0")
    } catch {
      /* private mode */
    }
    if (next) void act("minimize")
  }

  const online = studio.connection === "online"
  const windows = machine?.windows ?? []
  const status = WINDOW_STATUS[windowStatus(windows)]

  return (
    <div tabIndex={0} role="region" aria-label={t("Настройки")} className="scroll-area min-h-0 flex-1 overflow-y-auto px-6 pb-6 outline-none xl:px-8">
      <div className="mb-3 flex items-center justify-end gap-2">
        <span className="eyebrow">{t("язык / language")}</span>
        {(["ru", "en"] as const).map((code) => (
          <button
            key={code}
            type="button"
            onClick={() => setLang(code)}
            aria-pressed={getLang() === code}
            className={`h-7 rounded-lg border px-2.5 font-mono text-[11px] uppercase tracking-[0.1em] transition-colors ${
              getLang() === code
                ? "border-accent/40 bg-accent/10 text-accent"
                : "border-line text-faint hover:text-text"
            }`}
          >
            {code}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setAdminOpen(true)}
          aria-label={t("Админ-панель")}
          title={t("Админ-панель")}
          className="flex h-7 items-center gap-1.5 rounded-lg border border-line px-2 text-faint transition-colors hover:text-text"
        >
          <Lock size={12} />
          <span className="hidden font-mono text-[10.5px] uppercase tracking-[0.1em] sm:inline">{t("админ")}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <section className="glass rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <div className="eyebrow">{t("подключение")}</div>
            <Server size={14} className="text-faint" />
          </div>

          <div className="mt-3 flex items-center gap-2">
            <span
              className={`size-2 rounded-full ${online ? "bg-ok" : studio.connection === "connecting" ? "bg-warn" : "bg-bad"} ${
                online ? "pulse-dot" : ""
              }`}
            />
            <span className="text-[13px] text-text">
              {online ? t("Сервис OpenCode на связи") : studio.connection === "connecting" ? t("Переподключение…") : t("Нет соединения")}
            </span>
          </div>
          <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
            {t(" Приложение говорит с фоновым сервисом OpenCode через локальный мост. Пароль сервиса в браузер не попадает — его подставляет прокси. ")}</p>

          <div className="mt-4 space-y-1.5 font-mono text-[11px]">
            <div className="flex justify-between gap-3">
              <span className="text-faint">{t("версия")}</span>
              <span className="text-text/85">{studio.server?.version ?? "—"}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-faint">pid</span>
              <span className="text-text/85">{studio.server?.pid ?? "—"}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-faint">{t("хост")}</span>
              <span className="text-text/85">{studio.server?.hostname ?? "—"}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void studio.bootstrap()}
            className="mt-4 flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white/[0.03] px-3 text-[12px] text-muted transition-colors hover:border-white/25 hover:text-text"
          >
            <RefreshCw size={12} />
            {t(" Переподключиться ")}</button>
        </section>

        <section className="glass rounded-2xl p-5">
          <div className="eyebrow">{t("рабочая папка")}</div>
          <p className="mt-2 text-[12px] leading-relaxed text-muted">
            {t(" Новые сессии создаются в этой папке. Существующие сессии сохраняют свою. ")}</p>
          <div className="mt-3 flex items-center gap-2">
            <input
              value={directory}
              onChange={(event) => setDirectory(event.target.value)}
              spellCheck={false}
              aria-label={t("Рабочая папка")}
              className="h-9 min-w-0 flex-1 rounded-lg border border-line-field bg-black/25 px-3 font-mono text-[11.5px] text-text outline-none transition-colors focus:border-accent/70"
            />
            <button
              type="button"
              onClick={() => {
                studio.setDirectory(directory.trim())
                setSaved(true)
                window.setTimeout(() => setSaved(false), 1600)
              }}
              className="h-9 shrink-0 rounded-lg bg-accent px-3 text-[12px] font-medium text-on-accent transition-opacity hover:opacity-90"
            >
              {saved ? t("Сохранено") : t("Сохранить")}
            </button>
          </div>
          <div className="mt-2 font-mono text-[11px] text-faint">
            <span className="block truncate" title={directory}>
              {shortenPath(directory, 58)}
            </span>
          </div>
        </section>

        <section className="glass mt-3 rounded-2xl p-5">
          <div className="eyebrow">{t("горячие клавиши")}</div>
          <div className="mt-2 space-y-1.5 font-mono text-[11px] text-muted">
            <div className="flex justify-between">
              <span className="text-faint">{t("разделы")}</span>
              <span>Ctrl 1…9</span>
            </div>
            <div className="flex justify-between">
              <span className="text-faint">{t("палитра")}</span>
              <span>{shortcut("K")}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-faint">{t("отправить")}</span>
              <span>Enter</span>
            </div>
            <div className="flex justify-between">
              <span className="text-faint">{t("новая строка")}</span>
              <span>Shift Enter</span>
            </div>
            <div className="flex justify-between">
              <span className="text-faint">{t("диктовка")}</span>
              <span>Ctrl Shift M</span>
            </div>
            <div className="flex justify-between">
              <span className="text-faint">{t("озвучить")}</span>
              <span>Ctrl Shift L</span>
            </div>
            <div className="flex justify-between">
              <span className="text-faint">{t("быстрая задача (из любого приложения)")}</span>
              <span>Ctrl Alt Q</span>
            </div>
            <div className="flex justify-between">
              <span className="text-faint">{t("глобальная диктовка")}</span>
              <span>Ctrl Alt Space</span>
            </div>
            <div className="flex justify-between">
              <span className="text-faint">{t("режим трансляции (скрыть тексты)")}</span>
              <span>Ctrl Shift B</span>
            </div>
            <div className="flex justify-between">
              <span className="text-faint">{t("блокнот поверх окон")}</span>
              <span>Ctrl Alt N</span>
            </div>
            <div className="flex justify-between">
              <span className="text-faint">{t("вернуть закрытую вкладку чата")}</span>
              <span>Ctrl Shift T</span>
            </div>
            <div className="flex justify-between">
              <span className="text-faint">{t("переключить вторую панель")}</span>
              <span>Ctrl `</span>
            </div>
            <div className="flex justify-between">
              <span className="text-faint">{t("настройки")}</span>
              <span>Ctrl ,</span>
            </div>
          </div>
        </section>
      </div>

      <section className="glass mt-3 rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="eyebrow">{t("голос")}</div>
            <p className="mt-2 max-w-[74ch] text-[12px] leading-relaxed text-muted">
              {t(" Озвучка — Gemini Live (нужен интернет), запасной локальный ")}<span className="text-text/80">Piper</span>
              {t(". Распознавание речи — ")}<span className="text-text/80">whisper.cpp</span>{t(", работает офлайн. ")}</p>
          </div>
          <button
            type="button"
            onClick={() =>
              voice.speaking
                ? void voice.stop()
                : void voice.speak(t("Привет! Я Байт. Озвучка и голосовой ввод на месте, можно проверить и подключить микрофон."))
            }
            className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-white/[0.04] px-3 text-[12px] text-muted transition-colors hover:border-white/25 hover:text-text"
          >
            {voice.speaking ? <Square size={10} fill="currentColor" /> : <Volume2 size={12} />}
            {voice.speaking ? t("Остановить") : t("Послушать голос")}
          </button>
        </div>

        <div className="mt-4 border-t border-line pt-3">
          <div className="eyebrow">{t("Движок озвучки")}</div>
          <div role="radiogroup" aria-label={t("Движок озвучки")} className="mt-2 grid gap-1.5 sm:grid-cols-3">
            {(
              [
                {
                  id: "live-fallback" as const,
                  label: t("Gemini Live → Piper"),
                  hint: t("Сначала Live, если облако недоступно — Piper"),
                },
                {
                  id: "live" as const,
                  label: "Gemini Live",
                  hint: t("Только облако, нужен VPN/прокси"),
                },
                {
                  id: "piper" as const,
                  label: "Piper",
                  hint: t("Локально, без интернета"),
                },
              ]
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={voice.engine === option.id}
                onClick={() => voice.setEngine(option.id)}
                className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                  voice.engine === option.id
                    ? "border-accent/45 bg-accent/10"
                    : "border-line bg-white/[0.03] hover:border-white/25"
                }`}
              >
                <span className={`block text-[12px] ${voice.engine === option.id ? "text-accent" : "text-text"}`}>
                  {option.label}
                </span>
                <span className="mt-0.5 block text-[10.5px] leading-snug text-faint">{option.hint}</span>
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-faint">
            {t("Gemini Live работает через интернет. В регионах с ограничениями (например, Россия) нужен включённый VPN или прокси, иначе озвучка уйдёт на Piper.")}
          </p>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
          <div className="flex items-center gap-2.5 text-[12.5px] text-muted">
            <button
              type="button"
              role="switch"
              aria-checked={voice.auto}
              aria-label={t("Читать каждый готовый ответ вслух")}
              onClick={() => voice.setAuto(!voice.auto)}
              className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors ${
                voice.auto ? "border-accent/50 bg-accent/70" : "border-line bg-white/[0.08]"
              }`}
            >
              <span
                className={`absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow transition-transform duration-150 ${
                  voice.auto ? "translate-x-[22px]" : "translate-x-0"
                }`}
              />
            </button>
            {t(" Озвучивать каждый готовый ответ ")}</div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-faint">
            <span className="flex items-center gap-1">
              <Volume2 size={10} className={voiceStatus?.tts ? "text-ok" : "text-bad"} />
              piper {voiceStatus?.tts ? t("готов") : t("нет")}
            </span>
            <span className="flex items-center gap-1">
              <Mic size={10} className={voiceStatus?.stt ? "text-ok" : "text-bad"} />
              whisper.cpp {voiceStatus?.stt ? t("готов") : t("нет")}
            </span>
            <span>{t("Ctrl+Shift+M — диктовка")}</span>
            <span>{t("Ctrl+Shift+L — озвучить")}</span>
          </div>
        </div>

        <div className="mt-4 space-y-3 border-t border-line pt-3">
          <ToggleRow
            checked={voice.mode === "summary"}
            onChange={(value) => voice.setMode(value ? "summary" : "full")}
            label={t("Читать только итог")}
            hint={t("Около 600 символов без кода, таблиц и ссылок. В конце прозвучит «дальше на экране». Выключено — читается весь ответ.")}
          />
          <ToggleRow
            checked={pttOn}
            onChange={togglePtt}
            label={t("Глобальная клавиша диктовки")}
            hint={`Ctrl+Alt+Space · ${pttHint}`}
          />
        </div>
      </section>

      <section className="glass mt-3 rounded-2xl p-5" data-testid="phone-section">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="eyebrow">{t("Доступ с телефона")}</div>
            <p className="mt-2 max-w-[74ch] text-[12px] leading-relaxed text-muted">
              {t("Открывает Студию в браузере телефона по локальной сети или Tailscale: можно смотреть сессии, отвечать на вопросы и разрешения, отправлять сообщения. По умолчанию выключено.")}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(remote?.enabled)}
            aria-label={t("Доступ с телефона")}
            disabled={busy !== null}
            onClick={() => void toggleRemote()}
            className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors ${
              remote?.enabled ? "border-accent/50 bg-accent/70" : "border-line bg-white/[0.08]"
            } disabled:opacity-50`}
          >
            <span
              className={`absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow transition-transform duration-150 ${
                remote?.enabled ? "translate-x-[22px]" : "translate-x-0"
              }`}
            />
          </button>
        </div>
        {remote?.enabled && (remote.urls?.length ?? 0) > 0 && (
          <div className="mt-3 space-y-1.5 border-t border-line pt-3">
            <div className="flex flex-wrap items-start gap-4">
              <QrCode value={remote.urls![0]} />
              <div className="min-w-0 flex-1 space-y-1.5">
            <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-faint">{t("Ссылка для телефона (открой в браузере или отсканируй QR)")}</div>
            {remote.urls!.map((link) => (
              <div key={link} className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-md border border-line bg-black/25 px-2 py-1 font-mono text-[10.5px] text-text/85" title={link}>
                  {link}
                </code>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard?.writeText(link)}
                  className="h-7 shrink-0 rounded-md border border-line px-2 text-[10.5px] text-muted transition-colors hover:text-text"
                >
                  {t("копировать")}
                </button>
              </div>
            ))}
            <label className="mt-2 flex items-start gap-2 text-[11px] leading-relaxed text-muted">
              <input
                type="checkbox"
                data-testid="phone-notify"
                checked={phoneNotify}
                onChange={(event) => {
                  const next = event.target.checked
                  setPhoneNotify(next)
                  try {
                    if (next) window.localStorage.setItem("ocstudio.phoneNotify", "1")
                    else window.localStorage.removeItem("ocstudio.phoneNotify")
                  } catch {
                    /* private mode */
                  }
                  if (next && typeof Notification !== "undefined" && Notification.permission === "default") {
                    void Notification.requestPermission().catch(() => undefined)
                  }
                  void local.savePhone({ notify: next }).catch(() => undefined)
                }}
              />
              <span>
                {t("Уведомления в браузере телефона, пока страница открыта (PWA: Добавить на главный экран). На компьютере они не нужны.")}
              </span>
            </label>
              </div>
            </div>
            <p className="text-[11px] leading-relaxed text-faint">
              {t("Ссылка содержит секретный токен — не отправляй её посторонним. Для доступа извне используй Tailscale или VPN, не открывай порт в интернет.")}
            </p>
          </div>
        )}
        {remote?.error && <p className="mt-2 font-mono text-[10.5px] text-bad">{remote.error}</p>}
      </section>

      <section className="glass mt-3 rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="eyebrow">{t("уведомления")}</div>
            <p className="mt-2 max-w-[74ch] text-[12px] leading-relaxed text-muted">
              {t(" Когда сессия просит разрешение или заканчивает работу, студия показывает системное уведомление и ставит счётчик в трее и заголовке окна. Внутренняя очередь «требуют ответа» остаётся главной: уведомление лишь ведёт к ней. ")}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              notify({ title: t("Проверка уведомлений"), body: t("Так студия позовёт тебя, когда понадобится ответ."), tag: `test:${Date.now()}` })
              playChime("ask")
            }}
            className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-white/[0.04] px-3 text-[12px] text-muted transition-colors hover:border-white/25 hover:text-text"
          >
            <Bell size={12} />
            {t("Проверить")}
          </button>
        </div>

        <div className="mt-4 space-y-3 border-t border-line pt-3">
          <ToggleRow
            checked={notifyOn}
            label={t("Системные уведомления")}
            hint={t("Тост Windows, счётчик в трее, мигание значка на панели задач. Клик открывает нужную сессию.")}
            onChange={async (next) => {
              if (next) await requestNotificationPermission()
              writeFlag(NOTIFY_KEY, next)
              setNotifyOn(next)
            }}
          />
          <ToggleRow
            checked={soundOn}
            label={t("Звуковой сигнал")}
            hint={t("Короткий тихий аккорд: два тона на запрос, два пониже на готовый ответ.")}
            onChange={(next) => {
              writeFlag(SOUND_KEY, next)
              setSoundOn(next)
              if (next) playChime("done")
            }}
          />
          <ToggleRow
            checked={voiceAlerts}
            label={t("Проговаривать голосом")}
            hint={t("Короткая фраза о запросе разрешения или ошибке. Нужен включённый голос Piper.")}
            onChange={(next) => {
              writeFlag(VOICE_ALERTS_KEY, next)
              setVoiceAlerts(next)
              if (next) void voice.speak(t("Голосовые оповещения включены"))
            }}
          />
          <ToggleRow
            checked={notifyAttention}
            label={t("Только когда нужно внимание")}
            hint={t("Не уведомлять о каждом завершённом ходе — только о вопросах, разрешениях и ошибках.")}
            onChange={(next) => {
              writeFlag(NOTIFY_ATTENTION_KEY, next)
              setNotifyAttention(next)
            }}
          />
          <ToggleRow
            checked={notifyPreview}
            label={t("Показывать текст в уведомлениях")}
            hint={t("Если выключить, в системных уведомлениях не будет текста ответа — удобно при демонстрации экрана.")}
            onChange={(next) => {
              writeFlag(NOTIFY_PREVIEW_KEY, next)
              setNotifyPreview(next)
            }}
          />
          <ToggleRow
            checked={broadcastOn}
            label={t("Режим трансляции экрана")}
            hint={t("Скрывает текст чатов и названия сессий размытием. Быстро включить: Ctrl+Shift+B.")}
            onChange={(next) => {
              writeFlag(BROADCAST_KEY, next)
              setBroadcastOn(next)
              window.dispatchEvent(new CustomEvent("studio:broadcast", { detail: { on: next } }))
            }}
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[10.5px] text-faint">
          <span className="flex items-center gap-1">
            <Volume1 size={10} />
            {typeof window !== "undefined" && window.studio ? t("канал: Windows") : t("канал: браузер")}
          </span>
          <span>{t("Ctrl+K — палитра команд")}</span>
        </div>
      </section>

      <section className="glass mt-3 rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="eyebrow">{t("обновления")}</div>
            <p className="mt-2 max-w-[74ch] text-[12px] leading-relaxed text-muted">
              {t(" Текущая версия и проверка канала. Ничего не скачивается само: приложение показывает, что вышло новее, решение — за вами. ")}</p>
          </div>
          <button
            type="button"
            onClick={() => void checkUpdate()}
            disabled={checking}
            className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-white/[0.04] px-3 text-[12px] text-muted transition-colors hover:border-white/25 hover:text-text disabled:opacity-50"
          >
            {checking ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
            {t(" Проверить обновление ")}</button>
        </div>

        <div className="mt-4 grid gap-2 md:grid-cols-2">
          <DiagRow
            label={t("Текущая версия")}
            ok
            value={`v${(update?.current ?? machine?.appVersion ?? "—").replace(/^v/, "")}`}
          />
          <DiagRow
            label={t("Статус")}
            ok={!update?.available && !update?.error}
            value={
              !update
                ? t("не проверялось")
                : update.error
                  ? t("ошибка: {error}", { error: update.error })
                  : !update.configured
                    ? t("канал не настроен — проверка недоступна")
                    : update.available
                      ? t("доступна {version}", { version: update.latest ?? "" })
                      : t("последняя версия")
            }
            action={
              update?.available && update.url ? (
                <a
                  href={update.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1 rounded-md border border-accent/35 px-1.5 py-0.5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-accent transition-colors hover:bg-accent/10"
                >
                  <Download size={10} />
                  {t(" скачать ")}</a>
              ) : undefined
            }
          />
        </div>

        <div className="mt-3 border-t border-line pt-3">
          <button
            type="button"
            onClick={() => void openNotes()}
            aria-expanded={notesOpen}
            className="flex items-center gap-1.5 text-[12px] text-muted transition-colors hover:text-text"
          >
            <ChevronDown size={12} className={`transition-transform ${notesOpen ? "rotate-180" : ""}`} />
            {update?.available
              ? t("что изменилось в {version}", { version: update.latest ?? "" })
              : t("что изменилось в этой версии")}
          </button>
          {notesOpen && (
            <div className="mt-2 rounded-xl border border-line bg-white/[0.02] px-3 py-2.5 text-[12px] leading-relaxed text-muted">
              {notesBusy ? (
                <span className="font-mono text-[11px] text-faint">{t("читаю…")}</span>
              ) : notes ? (
                <Markdown>{notes.text}</Markdown>
              ) : (
                <span className="font-mono text-[11px] text-faint">{t("список изменений не найден")}</span>
              )}
            </div>
          )}
        </div>
      </section>

      <section className="glass mt-3 rounded-2xl p-5">
        <div className="min-w-0">
          <div className="eyebrow">{t("расписание")}</div>
          <p className="mt-2 max-w-[74ch] text-[12px] leading-relaxed text-muted">
            {t(" Повторяющиеся задачи: приложение само отправит этот текст агенту раз в N минут. Работает, пока открыта студия; первая сессия создаётся автоматически, дальше задача продолжает её. ")}</p>
        </div>

        {jobs.length === 0 && (
          <p className="mt-3 font-mono text-[11px] text-faint">{t("Пока ничего не запланировано.")}</p>
        )}

        {jobs.length > 0 && (
          <ul className="mt-3 divide-y divide-line/50">
            {jobs.map((job) => (
              <li key={job.id} className="flex flex-wrap items-center gap-2 py-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={job.enabled}
                  aria-label={t("Включить задачу: {title}", { title: job.title })}
                  onClick={async () => {
                    await local.toggleSchedule(job.id, !job.enabled).catch(() => undefined)
                    await loadJobs()
                  }}
                  className={`relative h-5 w-9 shrink-0 rounded-full border transition-colors ${
                    job.enabled ? "border-accent/50 bg-accent/70" : "border-line bg-white/[0.08]"
                  }`}
                >
                  <span
                    className={`absolute left-0.5 top-0.5 size-4 rounded-full bg-white transition-transform duration-150 ${
                      job.enabled ? "translate-x-4" : "translate-x-0"
                    }`}
                  />
                </button>
                <span className="min-w-0 flex-1 truncate text-[12px] text-text/85" title={job.prompt}>
                  {job.title}
                </span>
                <span className="shrink-0 font-mono text-[10.5px] text-faint">
                  {job.onceAt ? t("один раз") : t("каждые {n} мин", { n: job.everyMinutes })}
                  {job.mode === "new" ? ` · ${t("новая сессия")}` : job.mode === "worktree" ? ` · ${t("копия")}` : ""}
                  {job.lastResult
                    ? ` · ${job.lastResult.ok ? t("ок") : t("ошибка")} ${relativeTime(job.lastResult.at)}`
                    : ""}
                </span>
                <button
                  type="button"
                  disabled={jobBusy}
                  onClick={async () => {
                    setJobBusy(true)
                    setJobNote(null)
                    try {
                      const result = await local.runSchedule(job.id)
                      setJobNote(result.ok ? t("задача запущена") : result.error || t("не удалось запустить"))
                      await loadJobs()
                    } catch {
                      setJobNote(t("не удалось запустить"))
                    } finally {
                      setJobBusy(false)
                    }
                  }}
                  className="flex h-7 shrink-0 items-center rounded-lg border border-line px-2 text-[10.5px] text-muted transition-colors hover:border-white/25 hover:text-text disabled:opacity-40"
                >
                  {t("запустить сейчас")}
                </button>
                <button
                  type="button"
                  aria-label={t("Удалить задачу: {title}", { title: job.title })}
                  onClick={async () => {
                    await local.removeSchedule(job.id).catch(() => undefined)
                    await loadJobs()
                  }}
                  className="grid size-7 shrink-0 place-items-center rounded-lg text-faint transition-colors hover:text-bad"
                >
                  <X size={12} />
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            value={jobPrompt}
            onChange={(event) => setJobPrompt(event.target.value)}
            placeholder={t("Что делать каждый раз?")}
            aria-label={t("Текст задачи по расписанию")}
            className="h-8 min-w-0 flex-1 rounded-lg border border-line-field bg-black/20 px-2 text-[11.5px] text-text outline-none transition-colors placeholder:text-faint focus:border-accent/60"
          />
          <input
            value={jobMinutes}
            onChange={(event) => setJobMinutes(event.target.value)}
            inputMode="numeric"
            aria-label={t("Интервал в минутах")}
            className="h-8 w-16 shrink-0 rounded-lg border border-line-field bg-black/20 px-2 font-mono text-[11.5px] text-text outline-none focus:border-accent/60"
          />
          <select
            value={jobMode}
            onChange={(event) => setJobMode(event.target.value as typeof jobMode)}
            aria-label={t("Где запускать")}
            className="h-8 shrink-0 rounded-lg border border-line-field bg-black/20 px-2 text-[11px] text-muted outline-none focus:border-accent/60"
          >
            <option value="same">{t("та же сессия")}</option>
            <option value="new">{t("новая сессия")}</option>
            <option value="worktree">{t("новая копия")}</option>
          </select>
          <button
            type="button"
            disabled={jobBusy || !jobPrompt.trim()}
            onClick={async () => {
              setJobBusy(true)
              setJobNote(null)
              try {
                const result = await local.saveSchedule({
                  prompt: jobPrompt.trim(),
                  everyMinutes: Number(jobMinutes) || 60,
                  mode: jobMode,
                  directory: studio.directory || null,
                })
                setJobNote(result.ok ? t("добавлено") : result.error || t("не удалось сохранить"))
                if (result.ok) setJobPrompt("")
                await loadJobs()
              } catch {
                setJobNote(t("не удалось сохранить"))
              } finally {
                setJobBusy(false)
              }
            }}
            className="h-8 shrink-0 rounded-lg bg-accent px-3 text-[11.5px] font-medium text-on-accent disabled:opacity-40"
          >
            {t("Добавить")}
          </button>
        </div>
        {jobNote && <p className="mt-2 font-mono text-[10.5px] text-faint">{jobNote}</p>}
      </section>

      <FeedbackPanel
        appVersion={machine?.appVersion}
        platform={machine?.platform}
        serviceVersion={studio.server?.version ?? studio.caps?.version ?? undefined}
      />
      <section className="glass mt-3 rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="eyebrow">{t("совместимость")}</div>
            <p className="mt-2 max-w-[74ch] text-[12px] leading-relaxed text-muted">
              {t(
                " Какие функции OpenCode отвечают этой сборке. Studio проверена до {version}: если сервис новее, часть экранов может отставать на один релиз.",
                { version: studio.caps?.tested ?? "—" },
              )}</p>
          </div>
          <button
            type="button"
            onClick={() => void studio.refreshCaps()}
            className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-white/[0.04] px-3 text-[12px] text-muted transition-colors hover:border-white/25 hover:text-text"
          >
            <RefreshCw size={12} />
            {t(" Проверить снова ")}</button>
        </div>

        <div className="mt-4 grid gap-2 md:grid-cols-2">
          <DiagRow
            label={t("Сервис")}
            ok={Boolean(studio.caps?.online)}
            value={
              studio.caps?.version
                ? `v${studio.caps.version}`
                : studio.caps?.online
                  ? t("версия неизвестна")
                  : t("не подключён")
            }
          />
          <DiagRow
            label={t("Проверено до")}
            ok={Boolean(studio.caps) && !studio.caps?.ahead}
            value={studio.caps ? `v${studio.caps.tested}${studio.caps.ahead ? ` · ${t("сервис новее")}` : ""}` : "—"}
          />
        </div>

        {studio.caps && studio.caps.missing.length > 0 && (
          <p className="mt-3 rounded-lg border border-warn/35 bg-warn/[0.08] px-3 py-2 text-[11.5px] text-warn">
            {t("Недоступно на этом сервисе: {list}. Эти кнопки скрыты, остальное работает.", {
              list: capabilityList(studio.caps.missing),
            })}
          </p>
        )}
        {studio.caps && studio.caps.unknown.length > 0 && studio.caps.missing.length === 0 && (
          <p className="mt-3 text-[11.5px] text-faint">
            {t("Часть проверок не ответила — такие функции считаются доступными, пока не доказано обратное.")}
          </p>
        )}
      </section>

      <section className="glass mt-3 rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="eyebrow">{t("диагностика")}</div>
            <p className="mt-2 max-w-[74ch] text-[12px] leading-relaxed text-muted">
              {t(" Проверка окружения: приложение, OpenCode, сервис, голос и обновления. Если что-то не работает на новом компьютере — начни отсюда. ")}</p>
          </div>
          <button
            type="button"
            onClick={() => void refreshAll()}
            disabled={busy !== null}
            className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-white/[0.04] px-3 text-[12px] text-muted transition-colors hover:border-white/25 hover:text-text disabled:opacity-50"
          >
            {busy === "diagnostics" ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
            {t(" Проверить снова ")}</button>
        </div>

        <div className="mt-4 grid gap-2 md:grid-cols-2">
          <DiagRow
            label={t("Приложение")}
            ok
            value={machine?.appVersion ? t("версия {version}", { version: machine.appVersion }) : t("версия dev")}
          />
          <DiagRow
            label="OpenCode CLI"
            ok={Boolean(machine?.cli) && !machine?.issues?.some((issue) => issue.code === "cli-version-mismatch")}
            value={
              machine?.cli
                ? `${shortenPath(machine.cli, 42)}${machine.cliVersion ? ` · v${machine.cliVersion}` : ""}${machine.cliSource === "bundled" ? ` · ${t("встроенный движок")}` : machine.cliSource === "path" ? ` · ${t("из PATH")}` : ""}`
                : t("не найден в системе")
            }
          />
          <DiagRow
            label={t("Сервис OpenCode")}
            ok={online}
            value={
              studio.server
                ? `v${studio.server.version} · ${online ? t("на связи") : t("нет связи")}`
                : online
                  ? t("на связи")
                  : t("не подключён")
            }
          />
          <DiagRow
            label={t("Каталог")}
            ok={online}
            value={[
              `${studio.models.length} ${plural(studio.models.length, ["модель", "модели", "моделей"], ["model", "models"])}`,
              `${studio.skills.length} ${plural(studio.skills.length, ["скилл", "скилла", "скиллов"], ["skill", "skills"])}`,
              `${studio.sessions.length} ${plural(studio.sessions.length, ["сессия", "сессии", "сессий"], ["session", "sessions"])}`,
            ].join(" · ")}
          />
          <DiagRow
            label={t("Голос")}
            ok={Boolean(voiceStatus?.tts && voiceStatus?.stt)}
            value={`piper ${voiceStatus?.tts ? t("готов") : t("нет")} · whisper.cpp ${voiceStatus?.stt ? t("готов") : t("нет")}`}
          />
        </div>

        {machine?.issues && machine.issues.length > 0 && (
          <div className="mt-3 flex flex-col gap-1.5">
            {machine.issues.map((issue) => (
              <div
                key={issue.code}
                className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-[11.5px] leading-relaxed ${
                  issue.level === "error"
                    ? "border-bad/30 bg-bad/[0.06] text-bad/90"
                    : "border-warn/30 bg-warn/[0.06] text-warn/90"
                }`}
              >
                <CircleAlert size={12} className="mt-0.5 shrink-0" />
                <span className="min-w-0 flex-1">{issue.message}</span>
                {issue.code === "service-down" && (
                  <button
                    type="button"
                    onClick={() => void startService()}
                    disabled={busy !== null}
                    className="shrink-0 rounded-md border border-current/40 px-1.5 py-0.5 font-mono text-[10.5px] uppercase tracking-[0.1em] transition-opacity hover:opacity-80 disabled:opacity-50"
                  >
                    {busy === "service" ? t("запускаю") : t("запустить")}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-3">
          <span className="eyebrow">{t("последние ошибки API")}</span>
          <div className="flex items-center gap-2">
            {copied !== "idle" && (
              <span
                role="status"
                className={`font-mono text-[10.5px] uppercase tracking-[0.1em] ${copied === "done" ? "text-ok" : "text-bad"}`}
              >
                {copied === "done" ? t("отчёт скопирован") : t("не удалось скопировать")}
              </span>
            )}
            <button
              type="button"
              onClick={() => void copyReport()}
              className="flex h-7 items-center gap-1.5 rounded-md border border-line px-2 text-[11px] text-muted transition-colors hover:border-white/25 hover:text-text"
            >
              <Copy size={11} />
              {t("Скопировать отчёт")}
            </button>
          </div>
        </div>

        {failures.length === 0 ? (
          <p className="mt-2 text-[11.5px] text-faint">
            {t("Пусто: запросы к сервису проходят без ошибок.")}
          </p>
        ) : (
          <ul className="mt-2 space-y-1">
            {failures.map((failure) => (
              <li
                key={`${failure.path}-${failure.status}-${failure.at}`}
                className="flex items-baseline gap-2 rounded-lg bg-white/[0.03] px-2 py-1 font-mono text-[10.5px] text-muted"
              >
                <span className="shrink-0 text-faint">
                  {new Date(failure.at).toLocaleTimeString("ru-RU", { hour12: false })}
                </span>
                <span className="min-w-0 flex-1 truncate text-text/80" title={failure.message}>
                  {failure.path}
                </span>
                <span className={`shrink-0 ${failure.status === 0 ? "text-warn" : "text-bad"}`}>
                  {failure.status === 0 ? t("нет ответа") : `HTTP ${failure.status}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="glass mt-3 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="eyebrow">{t("окно opencode")}</div>
            <div className="mt-2 flex items-center gap-2">
              <span className={`size-2 rounded-full ${status.dot} ${windowStatus(windows) === "open" ? "pulse-dot" : ""}`} />
              <span className={`text-[13px] ${status.tone}`}>{status.text}</span>
              {windows.length > 1 && (
                <span className="font-mono text-[11px] text-faint">
                  · {windows.length} {plural(windows.length, ["окно", "окна", "окон"], ["window", "windows"])}
                </span>
              )}
            </div>
            <p className="mt-1.5 max-w-[70ch] text-[12px] leading-relaxed text-muted">
              {t(" Сервис OpenCode — отдельный процесс, поэтому окно можно свернуть или убрать целиком: сессии, инструменты и история продолжат работать здесь. ")}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void act("minimize")}
              disabled={windows.length === 0 || busy !== null}
              className="flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white/[0.04] px-3 text-[12px] text-muted transition-colors hover:border-white/25 hover:text-text disabled:opacity-40"
            >
              <Minimize2 size={12} />
              {t(" Свернуть ")}</button>
            <button
              type="button"
              onClick={() => void act("hide")}
              disabled={windows.length === 0 || busy !== null}
              className="flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white/[0.04] px-3 text-[12px] text-muted transition-colors hover:border-white/25 hover:text-text disabled:opacity-40"
            >
              <EyeOff size={12} />
              {t(" Скрыть ")}</button>
            <button
              type="button"
              onClick={() => void act("show")}
              disabled={windows.length === 0 || busy !== null}
              className="flex h-8 items-center gap-1.5 rounded-lg border border-accent/35 bg-accent/10 px-3 text-[12px] text-accent transition-colors hover:bg-accent/20 disabled:opacity-40"
            >
              <Eye size={12} />
              {t(" Показать ")}</button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
          <div className="flex items-center gap-2.5 text-[12.5px] text-muted">
            <button
              type="button"
              role="switch"
              aria-checked={autoHide}
              aria-label={t("Сворачивать окно OpenCode во время работы")}
              onClick={toggleAutoHide}
              className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors ${
                autoHide ? "border-accent/50 bg-accent/70" : "border-line bg-white/[0.08]"
              }`}
            >
              <span
                className={`absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow transition-transform duration-150 ${
                  autoHide ? "translate-x-[22px]" : "translate-x-0"
                }`}
              />
            </button>
            {t(" Сворачивать окно OpenCode при запуске приложения ")}</div>

          <div className="flex items-center gap-1.5 font-mono text-[11px] text-faint" title={machine?.cli ?? ""}>
            <Monitor size={11} />
            <span className="max-w-[380px] truncate">{machine?.cli ? shortenPath(machine.cli, 54) : t("CLI не найден")}</span>
          </div>
        </div>
      </section>

      <p className="mt-3 px-1 font-mono text-[11px] leading-relaxed text-faint">
        {t(" Локальный клиент к сервису OpenCode · интерфейс повторяет структуру дашборда из референса, но без заглушек: всё, что на экране, приходит из живого API. ")}</p>

      <AdminPanel open={adminOpen} onClose={() => setAdminOpen(false)} />
    </div>
  )
}


function DiagRow({ label, value, ok, action }: { label: string; value: string; ok: boolean; action?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-line bg-white/[0.02] px-3 py-2">
      {ok ? (
        <CircleCheck size={13} className="shrink-0 text-ok" />
      ) : (
        <CircleAlert size={13} className="shrink-0 text-warn" />
      )}
      <div className="min-w-0 flex-1">
        <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-faint">{label}</div>
        <div className="mt-0.5 truncate text-[11.5px] text-text/85" title={value}>
          {value}
        </div>
      </div>
      {action}
    </div>
  )
}


function ToggleRow({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  label: string
  hint?: string
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <div className="text-[12.5px] text-text/85">{label}</div>
        {hint && <div className="mt-0.5 text-[11px] leading-relaxed text-faint">{hint}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors ${
          checked ? "border-accent/50 bg-accent/70" : "border-line bg-white/[0.08]"
        }`}
      >
        <span
          className={`absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow transition-transform duration-150 ${
            checked ? "translate-x-[22px]" : "translate-x-0"
          }`}
        />
      </button>
    </div>
  )
}

/** Phone pairing QR: an SVG generated locally, nothing is sent to a QR service. */
function QrCode({ value }: { value: string }) {
  let svg = ""
  try {
    const qr = qrcode(0, "M")
    qr.addData(value)
    qr.make()
    svg = qr.createSvgTag(3, 2)
  } catch {
    svg = ""
  }
  if (!svg) return null
  return (
    <div
      data-testid="phone-qr"
      aria-label="QR"
      className="size-32 shrink-0 overflow-hidden rounded-xl bg-white p-1.5 [&>svg]:size-full"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}
