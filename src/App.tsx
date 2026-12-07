import { useEffect, useRef, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { TriangleAlert, X } from "lucide-react"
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
import type { SkillInfo } from "./lib/types"
import { queueSkill } from "./lib/skillQueue"
import { t } from "./lib/i18n"


const HEADERS: Record<ViewIdKey, { index: string; eyebrow: string; title: string; subtitle: string; placeholder: string }> = {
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
    subtitle: t("Токены и стоимость по каждой сессии. Кэш показан отдельно — именно он чаще всего определяет счёт."),
    placeholder: t("Поиск по сессиям"),
  },
  themes: {
    index: "// 06",
    eyebrow: t("темы"),
    title: t("Темы"),
    subtitle: t("Палитры интерфейса. Акцент, фон и аврора меняются сразу; выбор запоминается."),
    placeholder: t("Поиск"),
  },
  settings: {
    index: "// 07",
    eyebrow: t("настройки"),
    title: t("Настройки"),
    subtitle: t("Подключение к сервису и рабочая папка для новых сессий."),
    placeholder: t("Поиск"),
  },
}

type ViewIdKey = ViewID

export default function App() {
  const studio = useStudio()
  const { theme } = useTheme()
  const voice = useVoice()
  const voiceError = voice.error
  const clearVoiceError = voice.clearError
  const [view, setView] = useState<ViewIdKey>("chats")
  const [query, setQuery] = useState("")
  const [onboarding, setOnboarding] = useState(() => {
    try {
      return window.localStorage.getItem("ocstudio.onboarded") !== "1"
    } catch {
      return false
    }
  })
  const autoPicked = useRef(false)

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

  useEffect(() => {
    if (!studio.actionError) return
    const timer = window.setTimeout(() => studio.dismissError(), 7000)
    return () => window.clearTimeout(timer)
  }, [studio.actionError, studio.dismissError])

  useEffect(() => {
    if (!voiceError) return
    const timer = window.setTimeout(clearVoiceError, 8000)
    return () => window.clearTimeout(timer)
  }, [voiceError, clearVoiceError])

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

  const header = HEADERS[view]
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
      <WinterScene />
      <Aurora />
      {theme === "newyear" && <Snow />}
      {theme === "newyear" && <SnowTops />}
      <Rail view={view} connection={studio.connection} pending={studio.permissions.length} working={studio.working} onChange={setView} />

      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <motion.div
          key={`header-${view}`}
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        >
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
            onAction={view === "chats" ? () => void studio.createSession() : undefined}
          />
        </motion.div>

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

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={view}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
            className="flex min-h-0 flex-1 flex-col"
          >
            {view === "chats" && <ChatsView studio={studio} query={query} festive={theme === "newyear"} />}
            {view === "overview" && <OverviewView studio={studio} onOpen={openSession} festive={theme === "newyear"} />}
            {view === "models" && (
              <ModelsView
                studio={studio}
                query={query}
                onUse={async (model) => {
                  if (!studio.activeID) await studio.createSession()
                  await studio.switchModel(model)
                  setView("chats")
                }}
              />
            )}
            {view === "skills" && <SkillsView studio={studio} query={query} onAttach={attachSkill} />}
            {view === "usage" && <UsageView studio={studio} query={query} onOpen={openSession} />}
            {view === "themes" && <ThemesView />}
            {view === "settings" && <SettingsView studio={studio} />}
          </motion.div>
        </AnimatePresence>
      </div>

      {studio.actionError && (
        <div
          role="alert"
          className="pointer-events-auto fixed bottom-5 left-1/2 z-50 flex max-w-[560px] -translate-x-1/2 items-start gap-2.5 rounded-xl border border-bad/35 bg-[#1a0d12]/95 px-3.5 py-2.5 text-[12.5px] text-bad shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl"
        >
          <TriangleAlert size={15} className="mt-0.5 shrink-0" />
          <span className="min-w-0 flex-1">{studio.actionError}</span>
          <button
            type="button"
            onClick={studio.dismissError}
            aria-label={t("Закрыть уведомление")}
            className="shrink-0 rounded p-0.5 text-bad/70 transition-colors hover:text-bad"
          >
            <X size={13} />
          </button>
        </div>
      )}
      {voiceError && (
        <div
          role="alert"
          className="pointer-events-auto fixed bottom-5 right-5 z-50 flex max-w-[420px] items-start gap-2.5 rounded-xl border border-bad/35 bg-[#1a0d12]/95 px-3.5 py-2.5 text-[12.5px] text-bad shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl"
        >
          <TriangleAlert size={15} className="mt-0.5 shrink-0" />
          <span className="min-w-0 flex-1">{voiceError}</span>
          <button
            type="button"
            onClick={clearVoiceError}
            aria-label={t("Закрыть уведомление")}
            className="shrink-0 rounded p-0.5 text-bad/70 transition-colors hover:text-bad"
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
    </div>
  )
}

