import { useEffect, useState, type ReactNode } from "react"
import {
  CircleAlert,
  CircleCheck,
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
  Volume2,
} from "lucide-react"
import type { Studio } from "../hooks/useStudio"
import { baseName, shortenPath } from "../lib/format"
import { local, windowStatus, type LocalState, type UpdateInfo, type VoiceStatus } from "../lib/local"
import { getLang, plural, setLang, t } from "../lib/i18n"
import { AdminPanel } from "../components/AdminPanel"
import { useVoice } from "../lib/voice"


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
  const [adminOpen, setAdminOpen] = useState(false)
  const voice = useVoice()
  const [autoHide, setAutoHide] = useState(() => {
    try {
      return window.localStorage.getItem("ocstudio.autohide") === "1"
    } catch {
      return false
    }
  })

  useEffect(() => setDirectory(studio.directory), [studio.directory])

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

  const refreshAll = async () => {
    setBusy("diagnostics")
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
    <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 xl:px-8">
      <div className="mb-3 flex items-center justify-end gap-2">
        <span className="eyebrow">язык / language</span>
        {(["ru", "en"] as const).map((code) => (
          <button
            key={code}
            type="button"
            onClick={() => setLang(code)}
            aria-pressed={getLang() === code}
            className={`h-7 rounded-lg border px-2.5 font-mono text-[10px] uppercase tracking-[0.1em] transition-colors ${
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
          className="grid h-7 w-7 place-items-center rounded-lg border border-line text-faint transition-colors hover:text-text"
        >
          <Lock size={12} />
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
              className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-black/25 px-3 font-mono text-[11.5px] text-text outline-none transition-colors focus:border-white/25"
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
          <div className="mt-2 flex items-center gap-1.5 font-mono text-[10px] text-faint">
            <span className="truncate" title={directory}>
              {shortenPath(directory, 58)}
            </span>
            <span>·</span>
            <span className="shrink-0">{baseName(directory)}</span>
          </div>

          <div className="my-4 hairline" />

          <div className="eyebrow">{t("горячие клавиши")}</div>
          <div className="mt-2 space-y-1.5 font-mono text-[11px] text-muted">
            <div className="flex justify-between">
              <span className="text-faint">{t("поиск")}</span>
              <span>Ctrl K</span>
            </div>
            <div className="flex justify-between">
              <span className="text-faint">{t("отправить")}</span>
              <span>Enter</span>
            </div>
            <div className="flex justify-between">
              <span className="text-faint">{t("новая строка")}</span>
              <span>Shift Enter</span>
            </div>
          </div>
        </section>
      </div>

      <section className="glass mt-3 rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="eyebrow">{t("голос")}</div>
            <p className="mt-2 max-w-[74ch] text-[12px] leading-relaxed text-muted">
              {t(" Всё встроено в приложение и работает без интернета: озвучка — ")}<span className="text-text/80">Piper</span>{" "}
              {t(" с русским голосом, распознавание — ")}<span className="text-text/80">whisper.cpp</span>{t(". Ни Python, ни Node, ни ffmpeg, ни облака не нужны. ")}</p>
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

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
          <label className="flex cursor-pointer items-center gap-2.5 text-[12.5px] text-muted">
            <button
              type="button"
              role="switch"
              aria-checked={voice.auto}
              onClick={() => voice.setAuto(!voice.auto)}
              className={`relative h-5 w-9 shrink-0 rounded-full border transition-colors ${
                voice.auto ? "border-accent/50 bg-accent/70" : "border-line bg-white/[0.08]"
              }`}
            >
              <span
                className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-all ${
                  voice.auto ? "left-[18px]" : "left-0.5"
                }`}
              />
            </button>
            {t(" Озвучивать каждый готовый ответ ")}</label>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-faint">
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
                ? `${shortenPath(machine.cli, 42)}${machine.cliVersion ? ` · v${machine.cliVersion}` : machine.cliSource === "path" ? " · из PATH" : ""}`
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
          <DiagRow
            label={t("Обновления")}
            ok={update?.configured ? !update.error && !update.available : true}
            value={
              !update
                ? t("не проверялись")
                : !update.configured
                  ? t("не настроены · STUDIO_UPDATE_FEED")
                  : update.error
                    ? t("ошибка: {error}", { error: update.error })
                    : update.available
                      ? t("доступна {version}", { version: update.latest ?? "" })
                      : t("последняя версия ({version})", { version: update.current })
            }
            action={
              update?.available && update.url ? (
                <a
                  href={update.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1 rounded-md border border-accent/35 px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.1em] text-accent transition-colors hover:bg-accent/10"
                >
                  <Download size={10} />
                  {t(" скачать ")}</a>
              ) : (
                <button
                  type="button"
                  onClick={() => void checkUpdate()}
                  disabled={checking}
                  className="rounded-md border border-line px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.1em] text-faint transition-colors hover:text-text disabled:opacity-50"
                >
                  {checking ? t("проверяю") : t("проверить")}
                </button>
              )
            }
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
                    className="shrink-0 rounded-md border border-current/40 px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.1em] transition-opacity hover:opacity-80 disabled:opacity-50"
                  >
                    {busy === "service" ? t("запускаю") : t("запустить")}
                  </button>
                )}
              </div>
            ))}
          </div>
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
                <span className="font-mono text-[10px] text-faint">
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
          <label className="flex cursor-pointer items-center gap-2.5 text-[12.5px] text-muted">
            <button
              type="button"
              role="switch"
              aria-checked={autoHide}
              onClick={toggleAutoHide}
              className={`relative h-5 w-9 shrink-0 rounded-full border transition-colors ${
                autoHide ? "border-accent/50 bg-accent/70" : "border-line bg-white/[0.08]"
              }`}
            >
              <span
                className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-all ${
                  autoHide ? "left-[18px]" : "left-0.5"
                }`}
              />
            </button>
            {t(" Сворачивать окно OpenCode при запуске приложения ")}</label>

          <div className="flex items-center gap-1.5 font-mono text-[10px] text-faint" title={machine?.cli ?? ""}>
            <Monitor size={11} />
            <span className="max-w-[380px] truncate">{machine?.cli ? shortenPath(machine.cli, 54) : t("CLI не найден")}</span>
          </div>
        </div>
      </section>

      <p className="mt-3 px-1 font-mono text-[10px] leading-relaxed text-faint">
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
        <div className="font-mono text-[9px] uppercase tracking-[0.12em] text-faint">{label}</div>
        <div className="mt-0.5 truncate text-[11.5px] text-text/85" title={value}>
          {value}
        </div>
      </div>
      {action}
    </div>
  )
}

