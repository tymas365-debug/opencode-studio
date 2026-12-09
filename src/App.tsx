import { useEffect, useRef, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { Archive, ShieldQuestion, TriangleAlert, X, Sparkles } from "lucide-react"
import { Aurora } from "./components/Aurora"
import { Header } from "./components/Header"
import { Rail, type ViewID } from "./components/Rail"
import { useStudio } from "./hooks/useStudio"
import { useTheme } from "./lib/theme"
import { useVoice } from "./lib/voice"
import { ThemesView } from "./views/ThemesView"
import { WinterScene } from "./components/WinterScene"
import { Snow } from "./components/Snow"
import { SnowTops } from "./components/SnowTops"
import { Onboarding } from "./components/Onboarding"
import { local } from "./lib/local"
import { ChatsView } from "./views/ChatsView"
import { ModelsView } from "./views/ModelsView"
import { OverviewView } from "./views/OverviewView"
import { SettingsView } from "./views/SettingsView"
import { SkillsView } from "./views/SkillsView"
import { UsageView } from "./views/UsageView"
import { GithubView } from "./views/GithubView"
import { PreviewView } from "./views/PreviewView"
import type { SkillInfo } from "./lib/types"
import { queueSkill } from "./lib/skillQueue"
import { queueCompose } from "./lib/composeQueue"
import { useAutoDismiss } from "./lib/useAutoDismiss"
import { t, useLang } from "./lib/i18n"
import { CommandPalette } from "./components/CommandPalette"
import { MultiRunBar } from "./components/MultiRunBar"
import { hasPricing } from "./lib/cost"
import { useAttention } from "./hooks/useAttention"


// Built per render: the language switch re-renders the tree without a reload.
const headers = (): Record<ViewIdKey, { index: string; eyebrow: string; title: string; subtitle: string; placeholder: string }> => ({
  chats: {
    index: "// 01",
    eyebrow: t("чаты"),
    title: t("Чаты"),
    subtitle: t("Один поток к агенту OpenCode: сообщение уходит в сессию, ответ, вызовы инструментов и токены возвращаются сюда же."),
    placeholder: t("Поиск по сессиям"),
  },
  overview: {
    index: "// 02",
    eyebrow: t("обзор"),
    title: t("Обзор"),
    subtitle: t("Сводка по всем сессиям рабочей папки: объём, стоимость, распределение выхода по диалогам."),
    placeholder: t("Фильтр"),
  },
  models: {
    index: "// 03",
    eyebrow: t("модели"),
    title: t("Модели"),
    subtitle: t("Провайдеры и модели, подключённые в OpenCode. Выбранная модель применяется к активной сессии."),
    placeholder: t("Найти модель"),
  },
  skills: {
    index: "// 04",
    eyebrow: t("скиллы"),
    title: t("Скиллы"),
    subtitle: t("Всё, что умеет установленный OpenCode: скиллы подключаются к следующему сообщению одним кликом."),
    placeholder: t("Найти скилл"),
  },
  usage: {
    index: "// 05",
    eyebrow: t("расход"),
    title: t("Расход"),
    subtitle: t("Токены и кэш по каждой сессии. Если провайдер не выставляет цену, показываем объём, а не деньги."),
    placeholder: t("Поиск по сессиям"),
  },
  github: {
    index: "// 06",
    eyebrow: t("github"),
    title: t("GitHub"),
    subtitle: t("Репозиторий, ветка, пул-реквесты и проверки через gh. Упавшие проверки уходят агенту одним нажатием."),
    placeholder: t("Поиск"),
  },
  preview: {
    index: "// 07",
    eyebrow: t("предпросмотр"),
    title: t("Предпросмотр"),
    subtitle: t("Локальная страница рядом с чатом: выбери элемент, получи его селектор и стили, отправь агенту вместе с ошибками консоли."),
    placeholder: t("Поиск"),
  },
  themes: {
    index: "// 08",
    eyebrow: t("темы"),
    title: t("Темы"),
    subtitle: t("Палитры интерфейса. Акцент, фон и аврора меняются сразу; выбор запоминается."),
    placeholder: t("Поиск"),
  },
  settings: {
    index: "// 09",
    eyebrow: t("настройки"),
    title: t("Настройки"),
    subtitle: t("Подключение, рабочая папка, голос, диагностика и обновления."),
    placeholder: t("Поиск"),
  },
})

type ViewIdKey = ViewID

export default function App() {
  useLang()
  const studio = useStudio()
  const { theme } = useTheme()
  const voice = useVoice()
  const voiceError = voice.error
  const clearVoiceError = voice.clearError
  const [view, setView] = useState<ViewIdKey>("chats")
  const [query, setQuery] = useState("")
  const [palette, setPalette] = useState(false)
  const [diffSignal, setDiffSignal] = useState(0)
  const [splitSignal, setSplitSignal] = useState(0)
  const [runSignal, setRunSignal] = useState(0)
  const [goalSignal, setGoalSignal] = useState(0)
  const [onboarding, setOnboarding] = useState(() => {
    try {
      return window.localStorage.getItem("ocstudio.onboarded") !== "1"
    } catch {
      return false
    }
  })
  const autoPicked = useRef(false)

  useAttention(studio, voice.speak)

  // One shortcut for everything: Ctrl/Cmd+K (Alt+K in the browser) opens the palette.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey || event.altKey) && !event.shiftKey && event.key.toLowerCase() === "k") {
        event.preventDefault()
        setPalette((current) => !current)
      } else if (event.key === "Escape") {
        setPalette(false)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const finishOnboarding = () => {
    setOnboarding(false)
    try {
      window.localStorage.setItem("ocstudio.onboarded", "1")
    } catch {
      /* private mode */
    }
  }

  useEffect(() => setQuery(""), [view])

  useEffect(() => {
    if (autoPicked.current || studio.activeID) return
    if (studio.sessions.length === 0) return
    autoPicked.current = true
    studio.selectSession(studio.sessions[0].id)
  }, [studio.activeID, studio.sessions, studio.selectSession])

  const errorTimer = useAutoDismiss(Boolean(studio.actionError), studio.dismissError, 7000)
  const switchTimer = useAutoDismiss(Boolean(studio.modelSwitch), studio.dismissModelSwitch, 12_000)
  const archiveTimer = useAutoDismiss(Boolean(studio.archiveUndo), studio.dismissArchive, 12_000)
  const voiceTimer = useAutoDismiss(Boolean(voiceError), clearVoiceError, 8000)

  // Optional: get the desktop window out of the way as soon as this app opens.
  useEffect(() => {
    let cancelled = false
    try {
      if (window.localStorage.getItem("ocstudio.autohide") !== "1") return
    } catch {
      return
    }
    const timer = window.setTimeout(() => {
      if (!cancelled) void local.action("minimize").catch(() => undefined)
    }, 1500)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [])

  const header = headers()[view]
  const searchable = view === "chats" || view === "models" || view === "usage" || view === "skills"
  const openSession = (id: string) => {
    studio.selectSession(id)
    setView("chats")
  }

  const attachSkill = (skill: SkillInfo) => {
    queueSkill(skill)
    setView("chats")
  }

  return (
    <div className="relative flex h-dvh overflow-hidden">
      <a
        href="#view"
        className="sr-only rounded-lg border border-line bg-[#12101a] px-3 py-2 text-[12px] text-text focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[95]"
      >
        {t("Перейти к содержимому")}
      </a>
      <WinterScene />
      <Aurora />
      {theme === "newyear" && <Snow />}
      {theme === "newyear" && <SnowTops />}
      <Rail view={view} connection={studio.connection} pending={studio.permissions.length} working={studio.working} onChange={setView} />

      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <div>
          <Header
            index={header.index}
            eyebrow={header.eyebrow}
            title={header.title}
            subtitle={header.subtitle}
            connection={studio.connection}
            query={searchable ? query : ""}
            onQuery={setQuery}
            searchPlaceholder={header.placeholder}
            searchable={searchable}
            actionLabel={view === "chats" ? t("Новый чат") : undefined}
            onPalette={() => setPalette(true)}
            onAction={
              view === "chats"
                ? () => {
                    void studio.createSession().then(() => {
                      window.setTimeout(() => document.getElementById("composer-input")?.focus(), 120)
                    })
                  }
                : undefined
            }
          />
        </div>

        {studio.connection === "offline" && view !== "settings" && (
          <div className="mx-6 mb-3 flex items-center gap-2.5 rounded-xl border border-bad/30 bg-bad/[0.07] px-3.5 py-2.5 text-[12px] text-bad xl:mx-8">
            <TriangleAlert size={14} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">
              {studio.notice || t("Сервис OpenCode недоступен.")} {t(" Открой приложение OpenCode — соединение вернётся само. ")}</span>
            <button
              type="button"
              onClick={() => void studio.bootstrap()}
              className="shrink-0 rounded-md border border-bad/40 px-2 py-1 text-[11px] transition-colors hover:bg-bad/15"
            >
              {t(" Проверить ")}</button>
            <button
              type="button"
              onClick={async () => {
                try {
                  await local.ensureService()
                } catch {
                  /* bootstrap below reports the outcome */
                }
                await studio.bootstrap()
              }}
              className="shrink-0 rounded-md border border-bad/40 bg-bad/10 px-2 py-1 text-[11px] transition-colors hover:bg-bad/20"
            >
              {t(" Запустить сервис ")}</button>
          </div>
        )}

        {/* A permission asked outside the chat is the one thing the rail badge cannot explain. */}
        {view !== "chats" && studio.permissions.length > 0 && (
          <button
            type="button"
            onClick={() => openSession(studio.permissions[0].sessionID)}
            className="mx-6 mb-3 flex items-center gap-2.5 rounded-xl border border-warn/35 bg-warn/[0.08] px-3.5 py-2.5 text-left text-[12px] text-warn transition-colors hover:bg-warn/[0.14] xl:mx-8"
          >
            <ShieldQuestion size={14} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">
              {t("Агент ждёт разрешения: {n}", { n: studio.permissions.length })}
            </span>
            <span className="shrink-0 rounded-md border border-warn/40 px-2 py-0.5 text-[11px]">
              {t("Перейти")}
            </span>
          </button>
        )}

        {studio.runs.length > 0 && (
          <div className="mx-6 mb-3 xl:mx-8">
            <MultiRunBar
              runs={studio.runs}
              sessions={studio.sessions}
              activity={studio.activity}
              priced={hasPricing(studio.sessions, studio.totals?.cost)}
              onOpen={openSession}
              onStop={(runID) => void studio.stopRun(runID)}
              onClear={studio.clearRun}
              onKeep={studio.keepRun}
            />
          </div>
        )}

        <AnimatePresence mode="popLayout" initial={false}>
          <motion.main
            id="view"
            tabIndex={-1}
            key={view}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="flex min-h-0 flex-1 flex-col outline-none"
          >
            {view === "chats" && <ChatsView
              studio={studio}
              query={query}
              onQuery={setQuery}
              openDiffSignal={diffSignal}
              openSplitSignal={splitSignal}
              openRunSignal={runSignal}
              openGoalSignal={goalSignal}
            />}
            {view === "overview" && <OverviewView studio={studio} onOpen={openSession} />}
            {view === "models" && (
              <ModelsView
                studio={studio}
                query={query}
                onUse={(model) => void studio.switchModel(model)}
              />
            )}
            {view === "skills" && <SkillsView studio={studio} query={query} onAttach={attachSkill} />}
            {view === "usage" && <UsageView studio={studio} query={query} onOpen={openSession} />}
            {view === "github" && (
              <GithubView
                studio={studio}
                onSendToAgent={(text) => {
                  queueCompose(text)
                  setView("chats")
                }}
              />
            )}
            {view === "preview" && (
              <PreviewView
                onSendToAgent={(text) => {
                  queueCompose(text)
                  setView("chats")
                }}
              />
            )}
            {view === "themes" && <ThemesView />}
            {view === "settings" && <SettingsView studio={studio} onOpenGithub={() => setView("github")} />}
          </motion.main>
        </AnimatePresence>
      </div>

      {studio.actionError && (
        <div
          role="alert"
          {...errorTimer}
          className="pointer-events-auto fixed bottom-5 left-1/2 z-50 flex max-w-[560px] -translate-x-1/2 items-start gap-2.5 rounded-xl border border-bad/35 bg-[#1a0d12]/95 px-3.5 py-2.5 text-[12.5px] text-bad shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl"
        >
          <TriangleAlert size={15} className="mt-0.5 shrink-0" />
          <span className="min-w-0 flex-1">{studio.actionError}</span>
          <button
            type="button"
            onClick={studio.dismissError}
            aria-label={t("Закрыть уведомление")}
            className="grid size-6 shrink-0 place-items-center rounded text-bad/70 transition-colors hover:text-bad"
          >
            <X size={13} />
          </button>
        </div>
      )}
      {studio.modelSwitch && (
        <div
          role="status"
          aria-live="polite"
          {...switchTimer}
          className="pointer-events-auto fixed bottom-5 left-[88px] right-4 z-50 flex max-w-[420px] items-center gap-2.5 rounded-xl border border-accent/35 bg-[#12101a]/95 px-3.5 py-2.5 text-[12.5px] text-text/90 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl sm:right-auto"
        >
          <Sparkles size={14} className="shrink-0 text-accent" />
          <span className="min-w-0 flex-1">
            {t("Активная сессия теперь на {model}", { model: studio.modelSwitch.toName })}
          </span>
          {studio.modelSwitch.from && (
            <button
              type="button"
              onClick={() => void studio.undoModelSwitch()}
              title={t("Вернуть {model}", { model: studio.modelSwitch.fromName })}
              className="shrink-0 rounded-lg border border-accent/45 px-2.5 py-1 text-[11.5px] text-accent transition-colors hover:bg-accent/10"
            >
              {t("Вернуть прежнюю")}
            </button>
          )}
          <button
            type="button"
            onClick={studio.dismissModelSwitch}
            aria-label={t("Закрыть уведомление")}
            className="grid size-6 shrink-0 place-items-center rounded text-muted transition-colors hover:text-text"
          >
            <X size={13} />
          </button>
        </div>
      )}
      {studio.archiveUndo && (
        <div
          role="status"
          aria-live="polite"
          {...archiveTimer}
          className={`pointer-events-auto fixed left-[88px] right-4 z-50 flex max-w-[420px] items-center gap-2.5 rounded-xl border border-line bg-[#12101a]/95 px-3.5 py-2.5 text-[12.5px] text-text/90 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl sm:right-auto ${
            studio.modelSwitch ? "bottom-[72px]" : "bottom-5"
          }`}
        >
          <Archive size={14} className="shrink-0 text-muted" />
          <span className="min-w-0 flex-1 truncate">
            {studio.archiveUndo.title
              ? t("Сессия «{title}» в архиве", { title: studio.archiveUndo.title })
              : t("Сессия в архиве")}
          </span>
          <button
            type="button"
            onClick={() => void studio.undoArchive()}
            className="shrink-0 rounded-lg border border-line px-2.5 py-1 text-[11.5px] text-text transition-colors hover:border-white/25"
          >
            {t("Вернуть")}
          </button>
          <button
            type="button"
            onClick={studio.dismissArchive}
            aria-label={t("Закрыть уведомление")}
            className="grid size-6 shrink-0 place-items-center rounded text-muted transition-colors hover:text-text"
          >
            <X size={13} />
          </button>
        </div>
      )}
      {voiceError && (
        <div
          role="alert"
          {...voiceTimer}
          className="pointer-events-auto fixed bottom-5 right-5 z-50 flex max-w-[420px] items-start gap-2.5 rounded-xl border border-bad/35 bg-[#1a0d12]/95 px-3.5 py-2.5 text-[12.5px] text-bad shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl"
        >
          <TriangleAlert size={15} className="mt-0.5 shrink-0" />
          <span className="min-w-0 flex-1">{voiceError}</span>
          <button
            type="button"
            onClick={clearVoiceError}
            aria-label={t("Закрыть уведомление")}
            className="grid size-6 shrink-0 place-items-center rounded text-bad/70 transition-colors hover:text-bad"
          >
            <X size={13} />
          </button>
        </div>
      )}
      <Onboarding
        open={onboarding}
        studio={studio}
        onFinish={finishOnboarding}
        onOpenSettings={() => {
          finishOnboarding()
          setView("settings")
        }}
      />

      <CommandPalette
        open={palette}
        onClose={() => setPalette(false)}
        studio={studio}
        onView={setView}
        onDiff={() => setDiffSignal((current) => current + 1)}
        onSplit={() => setSplitSignal((current) => current + 1)}
        onRun={() => setRunSignal((current) => current + 1)}
        onGoal={() => setGoalSignal((current) => current + 1)}
        onComposeFocus={() => document.getElementById("composer-input")?.focus()}
      />
    </div>
  )
}

