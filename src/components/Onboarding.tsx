import { useEffect, useState } from "react"
import { ArrowRight, Check, CircleAlert, Mic, Sparkles, Terminal, Volume2, X } from "lucide-react"
import type { Studio } from "../hooks/useStudio"
import type { VoiceStatus } from "../lib/local"
import { local } from "../lib/local"
import { getLang, setLang, t } from "../lib/i18n"
import { useDialog } from "../lib/useDialog"
import { useVoice } from "../lib/voice"


interface OnboardingProps {
  open: boolean
  studio: Studio
  onFinish: () => void
  onOpenSettings: () => void
}

const STEPS = [t("Знакомство"), "OpenCode", t("Голос")] as const

/** First-run tour: what the app is, whether OpenCode is reachable, how voice works. */
export function Onboarding({ open, studio, onFinish, onOpenSettings }: OnboardingProps) {
  const [step, setStep] = useState(0)
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const voice = useVoice()
  const panel = useDialog<HTMLDivElement>(open, onFinish)

  useEffect(() => {
    if (!open) return
    setStep(0)
    void local
      .voiceState()
      .then(setVoiceStatus)
      .catch(() => setVoiceStatus(null))
  }, [open])

  if (!open) return null

  const online = studio.connection === "online"
  const last = step === STEPS.length - 1

  const check = async () => {
    setBusy(true)
    try {
      await studio.bootstrap()
      setVoiceStatus(await local.voiceState().catch(() => null))
    } finally {
      setBusy(false)
    }
  }

  const startService = async () => {
    setBusy(true)
    try {
      await local.ensureService().catch(() => undefined)
      await studio.bootstrap()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/60 p-4 backdrop-blur-sm">
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={t("Знакомство с OpenCode Studio")}
        tabIndex={-1}
        className="glass-pop relative w-[min(580px,100%)] overflow-hidden rounded-2xl outline-none"
      >
        <button
          type="button"
          onClick={onFinish}
          aria-label={t("Пропустить знакомство")}
          className="absolute right-3 top-3 grid size-8 place-items-center rounded-lg text-faint transition-colors hover:bg-white/[0.06] hover:text-text"
        >
          <X size={14} />
        </button>

        <div className="flex items-center gap-2 border-b border-line px-5 py-3">
          <span className="grid size-7 place-items-center rounded-lg bg-gradient-to-br from-accent to-accent-soft text-on-accent">
            <Terminal size={14} />
          </span>
          <div>
            <div className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-faint">{t("первый запуск")}</div>
            <div className="text-[13px] font-medium text-text">OpenCode Studio</div>
          </div>
          <div className="ml-auto flex items-center gap-1.5" aria-hidden="true">
            {STEPS.map((label, index) => (
              <span
                key={label}
                className={`h-1 rounded-full transition-[width,background-color] duration-300 ${
                  index === step ? "w-5 bg-accent" : index < step ? "w-2 bg-accent/50" : "w-2 bg-white/15"
                }`}
              />
            ))}
          </div>
          <span className="sr-only">
            {t("Шаг")} {step + 1} {t("из")} {STEPS.length}
          </span>
        </div>

        <div className="px-5 py-5">
          {step === 0 && (
            <div>
              <h2 className="font-display text-[20px] font-semibold tracking-tight text-text">{t("Рабочее окно вашего агента")}</h2>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
                {t(" Студия работает поверх OpenCode: сессии, инструменты и токены приходят из живого сервиса, а не из заглушек. ")}</p>
              <ul className="mt-4 space-y-2.5">
                {[
                  [Sparkles, t("Чаты и инструменты"), t("Стрим ответов, выпадающий журнал действий, дифы и расход")],
                  [Terminal, t("Свои команды и скиллы"), t("Слэш-команды, скиллы и агенты — всё из установленного OpenCode")],
                  [Volume2, t("Голос офлайн"), t("Piper читает ответы, whisper.cpp набирает текст с микрофона")],
                ].map(([Icon, title, text]) => {
                  const Glyph = Icon as typeof Sparkles
                  return (
                    <li key={String(title)} className="flex items-start gap-3">
                      <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg border border-line bg-white/[0.04]">
                        <Glyph size={13} className="text-accent" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[12.5px] text-text">{title as string}</span>
                        <span className="block text-[11.5px] leading-relaxed text-faint">{text as string}</span>
                      </span>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          {step === 1 && (
            <div>
              <h2 className="font-display text-[20px] font-semibold tracking-tight text-text">{t("Подключение к OpenCode")}</h2>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
                {t(" Нужен установленный OpenCode. Если он уже запущен, студия подхватит сервис сама; если нет — поднимет фон. ")}</p>
              <div className="mt-4 flex items-center gap-2 rounded-xl border border-line bg-white/[0.03] px-3 py-2.5">
                <span className={`size-2 rounded-full ${online ? "bg-ok" : studio.connection === "connecting" ? "bg-warn" : "bg-bad"}`} />
                <span className="text-[12.5px] text-text">
                  {online ? t("Сервис OpenCode на связи") : studio.connection === "connecting" ? t("Подключаюсь…") : t("Сервис не найден")}
                </span>
                {online && <Check size={14} className="ml-auto text-ok" />}
              </div>
              {!online && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void check()}
                    disabled={busy}
                    className="h-8 rounded-lg border border-line px-3 text-[12px] text-muted transition-colors hover:text-text disabled:opacity-50"
                  >
                    {t(" Проверить ")}</button>
                  <button
                    type="button"
                    onClick={() => void startService()}
                    disabled={busy}
                    className="flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-[12px] font-medium text-on-accent disabled:opacity-50"
                  >
                    {t(" Запустить сервис ")}</button>
                </div>
              )}
              <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-faint">
                <CircleAlert size={12} className="mt-0.5 shrink-0" />
                {t(" Если OpenCode не установлен, приложение не сможет работать — это единственная внешняя зависимость. ")}</p>
            </div>
          )}

          {step === 2 && (
            <div>
              <h2 className="font-display text-[20px] font-semibold tracking-tight text-text">{t("Голос уже внутри")}</h2>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
                {t(" Ничего доустанавливать не нужно: русский голос и распознавание речи лежат в приложении и работают без интернета. ")}</p>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                <div className="rounded-xl border border-line bg-white/[0.03] p-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-muted">
                    <Volume2 size={12} className={voiceStatus?.tts ? "text-ok" : "text-bad"} />
                    {t(" озвучка ")}</div>
                  <div className="mt-1 text-[12.5px] text-text">
                    {voiceStatus?.tts ? t("Piper · готов") : t("Piper не найден")}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-faint">Ctrl+Shift+L</div>
                </div>
                <div className="rounded-xl border border-line bg-white/[0.03] p-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-muted">
                    <Mic size={12} className={voiceStatus?.stt ? "text-ok" : "text-bad"} />
                    {t(" диктовка ")}</div>
                  <div className="mt-1 text-[12.5px] text-text">
                    {voiceStatus?.stt ? t("whisper.cpp · готов") : t("whisper.cpp не найден")}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-faint">Ctrl+Shift+M</div>
                </div>
              </div>
              <div className="mt-3 flex items-center gap-2.5 text-[12.5px] text-muted">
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
                <button
                  type="button"
                  onClick={() => voice.setAuto(!voice.auto)}
                  className="text-left transition-colors hover:text-text"
                >
                  {t(" Читать каждый готовый ответ вслух ")}
                </button>
              </div>
              <button
                type="button"
                onClick={() => void voice.speak(t("Голос на месте. Можно начинать работу."))}
                className="mt-3 flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-[12px] text-muted transition-colors hover:text-text"
              >
                <Volume2 size={12} />
                {voice.speaking ? t("Стоп") : t("Послушать голос")}
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 border-t border-line px-5 py-3">
          <button type="button" onClick={onFinish} className="h-8 rounded-lg px-2 text-[12px] text-faint transition-colors hover:bg-white/[0.04] hover:text-text">
            {t(" Пропустить ")}</button>
          <button
            type="button"
            onClick={() => setLang(getLang() === "ru" ? "en" : "ru")}
            aria-label={t("Сменить язык")}
            className="grid h-7 min-w-8 place-items-center rounded-md border border-line px-1.5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-faint transition-colors hover:text-text"
          >
            {getLang() === "ru" ? "EN" : "RU"}
          </button>
          <div className="ml-auto flex items-center gap-2">
            {step === STEPS.length - 1 && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="h-8 rounded-lg border border-line px-3 text-[12px] text-muted transition-colors hover:text-text"
              >
                {t(" Настройки ")}</button>
            )}
            {step > 0 && (
              <button
                type="button"
                onClick={() => setStep((value) => value - 1)}
                className="h-8 rounded-lg border border-line px-3 text-[12px] text-muted transition-colors hover:text-text"
              >
                {t(" Назад ")}</button>
            )}
            <button
              type="button"
              onClick={() => (last ? onFinish() : setStep((value) => value + 1))}
              className="flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-[12px] font-medium text-on-accent transition-opacity hover:opacity-90"
            >
              {last ? t("Начать") : t("Дальше")}
              {!last && <ArrowRight size={13} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
