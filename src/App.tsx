import { useEffect, useRef, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { Archive, Clock, FileInput, ShieldQuestion, TriangleAlert, X, Sparkles } from "lucide-react"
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
import { startBrowserBridge } from "./lib/browserBridge"
import { ChatsView } from "./views/ChatsView"
import { ModelsView } from "./views/ModelsView"
import { MachineView } from "./views/MachineView"
import { FilesView } from "./views/FilesView"
import { OverviewView } from "./views/OverviewView"
import { SettingsView } from "./views/SettingsView"
import { SkillsView } from "./views/SkillsView"
import { UsageView } from "./views/UsageView"
import { GithubView } from "./views/GithubView"
import { PreviewView } from "./views/PreviewView"
import { InboxView } from "./views/InboxView"
import { AutonomyView } from "./views/AutonomyView"
import type { Attachment, SkillInfo } from "./lib/types"
import { queueSkill } from "./lib/skillQueue"
import { queueCompose } from "./lib/composeQueue"
import { useAutoDismiss } from "./lib/useAutoDismiss"
import { t, useLang } from "./lib/i18n"
import { capabilityList } from "./lib/caps"
import { applyPushToTalk, pushToTalkEnabled, onPushToTalk } from "./lib/ptt"
import { requestDictation } from "./lib/dictationQueue"
import { CommandPalette } from "./components/CommandPalette"
import { MultiRunBar } from "./components/MultiRunBar"
import { ConfirmDialog } from "./components/ConfirmDialog"
import { NotePad } from "./components/NotePad"
import { ApplyCopyDialog } from "./components/ApplyCopyDialog"
import { hasPricing } from "./lib/cost"
import { useAttention } from "./hooks/useAttention"
import { BROADCAST_KEY, readFlag, writeFlag } from "./lib/notify"


// Built per render: the language switch re-renders the tree without a reload.
const headers = (): Record<ViewIdKey, { index: string; eyebrow: string; title: string; subtitle: string; placeholder: string }> => ({
  inbox: {
    index: "// 00",
    eyebrow: t("ждут ответа"),
    title: t("Ждут ответа"),
    subtitle: t("Разрешения, вопросы агента, завершённые ходы и остановленные цели — всё в одном месте."),
    placeholder: t("Фильтр"),
  },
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
  usage: {
    index: "// 06",
    eyebrow: t("расход"),
    title: t("Расход"),
    subtitle: t("Токены и кэш по каждой сессии. Если провайдер не выставляет цену, показываем объём, а не деньги."),
    placeholder: t("Поиск по сессиям"),
  },
  machine: {
    index: "// 04",
    eyebrow: t("машина"),
    title: t("Машина"),
    subtitle: t("Видеопамять, модели Ollama и скорость моделей по вашим задачам: токены в секунду от первого до последнего."),
    placeholder: t("Поиск"),
  },
  skills: {
    index: "// 05",
    eyebrow: t("скиллы"),
    title: t("Скиллы"),
    subtitle: t("Всё, что умеет установленный OpenCode: скиллы подключаются к следующему сообщению одним кликом."),
    placeholder: t("Найти скилл"),
  },
  files: {
    index: "// 07",
    eyebrow: t("файлы"),
    title: t("Файлы"),
    subtitle: t("Проект целиком: папки, чтение файлов и поиск по имени и содержимому. Прочитанное можно отправить агенту."),
    placeholder: t("Найти файл"),
  },
  github: {
    index: "// 08",
    eyebrow: t("github"),
    title: t("GitHub"),
    subtitle: t("Репозиторий, ветка, пул-реквесты и проверки через gh. Упавшие проверки уходят агенту одним нажатием."),
    placeholder: t("Поиск"),
  },
  preview: {
    index: "// 09",
    eyebrow: t("предпросмотр"),
    title: t("Предпросмотр"),
    subtitle: t("Локальная страница рядом с чатом: выбери элемент, получи его селектор и стили, отправь агенту вместе с ошибками консоли."),
    placeholder: t("Поиск"),
  },
  autonomy: {
    index: "// 12",
    eyebrow: t("автономия"),
    title: t("Автономия"),
    subtitle: t("Память проекта, ночная смена, артефакты, проекты, доктор, прямой режим Go API и ACP-агенты — всё, что делает Студию самостоятельной."),
    placeholder: t("Поиск"),
  },
  themes: {
    index: "// 10",
    eyebrow: t("темы"),
    title: t("Темы"),
    subtitle: t("Палитры интерфейса. Акцент, фон и аврора меняются сразу; выбор запоминается."),
    placeholder: t("Поиск"),
  },
  settings: {
    index: "// 11",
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
  const [discard, setDiscard] = useState<{ runID: string; sessionID: string; label: string } | null>(null)
  const [noteOpen, setNoteOpen] = useState(false)
  const [toolAsk, setToolAsk] = useState<string | null>(null)
  const [toolAnswer, setToolAnswer] = useState("")
  const [quickOpen, setQuickOpen] = useState(false)
  const [quickText, setQuickText] = useState("")
  const toolCursorRef = useRef(-1)
  const [take, setTake] = useState<{ worktreeID: string; label: string } | null>(null)
  const [applied, setApplied] = useState<number | null>(null)
  const [onboarding, setOnboarding] = useState(() => {
    try {
      return window.localStorage.getItem("ocstudio.onboarded") !== "1"
    } catch {
      return false
    }
  })
  const autoPicked = useRef(false)
  const studioRef = useRef(studio)
  studioRef.current = studio

  useAttention(studio, voice.speak)

  // The notepad is one key away: it exists for "write it down before it is gone".
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !event.altKey || event.shiftKey) return
      if (event.key.toLowerCase() !== "n") return
      event.preventDefault()
      setNoteOpen((current) => !current)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  // The agent's browser tools speak to this window; the stream must live as long
  // as the app does, not only while the pane happens to be open.
  useEffect(() => startBrowserBridge(), [])

  // Studio tool plugin (studio_ui): open Preview, write a note, ask the person.
  useEffect(() => {
    let alive = true
    const tick = async () => {
      try {
        const answer = await local.toolEvents(toolCursorRef.current)
        if (!alive) return
        toolCursorRef.current = answer.cursor
        for (const event of answer.events ?? []) {
          if (event.type === "open_preview" && event.url) {
            window.dispatchEvent(new CustomEvent("studio:preview-url", { detail: event.url }))
            setView("preview")
          } else if (event.type === "note" && event.text) {
            try {
              const current = JSON.parse(window.localStorage.getItem("ocstudio.note") || "{}") || {}
              const next = { ...current, text: `${current.text ? `${current.text}\n` : ""}${event.text}` }
              window.localStorage.setItem("ocstudio.note", JSON.stringify(next))
              window.dispatchEvent(new CustomEvent("studio:note-updated"))
            } catch {
              /* private mode */
            }
          } else if (event.type === "ask" && event.question) {
            setToolAsk(event.question)
            setToolAnswer("")
          }
        }
      } catch {
        /* server without the route */
      }
    }
    void tick()
    const timer = window.setInterval(tick, 2500)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [])

  // Quick task from anywhere: Ctrl+Alt+Q (or the Electron global key).
  useEffect(() => {
    const openQuick = async () => {
      let clip = ""
      try {
        clip = (await window.studio?.readClipboard?.()) || ""
      } catch {
        clip = ""
      }
      if (!clip) {
        try {
          clip = await navigator.clipboard.readText()
        } catch {
          clip = ""
        }
      }
      setQuickText(clip || "")
      setQuickOpen(true)
    }
    const off = window.studio?.onQuickTask?.(() => void openQuick())
    // Electron sends the text from the separate Quick Task window here. The
    // main window may stay minimised: the task is sent, the answer notifies.
    const offSubmit = window.studio?.onQuickTaskSubmit?.((payload) => {
      const text = String(payload?.text ?? "").trim()
      const attachments = (payload?.attachments ?? [])
        .filter((item) => item && typeof item.uri === "string" && item.uri.startsWith("data:image/"))
        .map((item) => ({ uri: item.uri, name: item.name || "screenshot.png", size: item.size, kind: "upload" as const }))
      if (!text && attachments.length === 0) return
      setView("chats")
      void studioRef.current.send(text, attachments as Attachment[])
    })
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.altKey && !event.shiftKey && event.key.toLowerCase() === "q") {
        event.preventDefault()
        void openQuick()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => {
      off?.()
      offSubmit?.()
      window.removeEventListener("keydown", onKey)
    }
  }, [])

  // Phone browser notifications (the remote page has no Electron bridge).
  const attentionCount = studio.permissions.length + studio.forms.length
  const prevAttention = useRef(attentionCount)
  useEffect(() => {
    const previous = prevAttention.current
    prevAttention.current = attentionCount
    if (window.studio || attentionCount <= previous || attentionCount === 0) return
    try {
      if (window.localStorage.getItem("ocstudio.phoneNotify") === "1" && typeof Notification !== "undefined" && Notification.permission === "granted") {
        new Notification("OpenCode Studio", { body: `Ждут ответа: ${attentionCount}` })
      }
    } catch {
      /* notifications are not supported here */
    }
  }, [attentionCount])

  // The global dictation key is registered once, not when settings happen to be open.
  useEffect(() => {
    void applyPushToTalk(pushToTalkEnabled()).catch(() => undefined)
    // The composer lives in the chat section, so the key brings it forward first.
    return onPushToTalk(() => {
      setView("chats")
      requestDictation()
    })
  }, [])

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

  const finishOnboarding = () => {    setOnboarding(false)
    try {
      window.localStorage.setItem("ocstudio.onboarded", "1")
    } catch {
      /* private mode */
    }
  }

  useEffect(() => setQuery(""), [view])

  useEffect(() => {
    if (autoPicked.current || studio.activeID) return
    const requested = new URLSearchParams(window.location.search).get("session")
    if (requested && studio.sessions.some((session) => session.id === requested)) {
      autoPicked.current = true
      studio.selectSession(requested)
      return
    }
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

  const [broadcast, setBroadcast] = useState(() => readFlag(BROADCAST_KEY, false))

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !event.shiftKey || event.key.toLowerCase() !== "b") return
      event.preventDefault()
      setBroadcast((value) => {
        const next = !value
        writeFlag(BROADCAST_KEY, next)
        return next
      })
    }
    const onBroadcast = (event: Event) => setBroadcast(Boolean((event as CustomEvent<{ on?: boolean }>).detail?.on))
    window.addEventListener("keydown", onKey)
    window.addEventListener("studio:broadcast", onBroadcast)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("studio:broadcast", onBroadcast)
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
    <div className="relative flex h-dvh overflow-hidden" data-broadcast={broadcast ? "1" : undefined}>
      {broadcast && (
        <button
          type="button"
          onClick={() => {
            setBroadcast(false)
            writeFlag(BROADCAST_KEY, false)
          }}
          className="fixed right-4 top-4 z-[70] rounded-lg border border-warn/40 bg-[#1a1408]/95 px-3 py-1.5 font-mono text-[10.5px] text-warn shadow-xl backdrop-blur"
        >
          {t("Режим трансляции: тексты скрыты · Ctrl+Shift+B")}
        </button>
      )}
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
      <Rail view={view} connection={studio.connection} pending={studio.permissions.length + studio.forms.length} working={studio.working} onChange={setView} />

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
            onNote={() => setNoteOpen((current) => !current)}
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
              {studio.notice || t("Сервис OpenCode недоступен.")} {t(" Studio поднимает его сама. Проверь, что OpenCode установлен, или нажми «Запустить сервис». ")}</span>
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

        {studio.autoResume && (
          <div className="mx-6 mb-3 flex items-center gap-2.5 rounded-xl border border-warn/35 bg-warn/[0.08] px-3.5 py-2.5 text-[12px] text-warn xl:mx-8">
            <Clock size={14} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">
              {t("Лимит исчерпан — задача продолжится автоматически в {time}.", {
                time: new Date(studio.autoResume.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
              })}
            </span>
            <button
              type="button"
              onClick={studio.cancelAutoResume}
              className="shrink-0 rounded-md border border-warn/40 px-2 py-1 text-[11px] transition-colors hover:bg-warn/15"
            >
              {t("Отменить автопродолжение")}
            </button>
          </div>
        )}

        {studio.connection !== "offline" && (studio.caps?.requiredMissing.length ?? 0) > 0 && (
          <div className="mx-6 mb-3 flex items-center gap-2.5 rounded-xl border border-bad/30 bg-bad/[0.07] px-3.5 py-2.5 text-[12px] text-bad xl:mx-8">
            <TriangleAlert size={14} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">
              {t("OpenCode не отдаёт обязательные запросы: {list}. Без них Studio работать не может.", {
                list: capabilityList(studio.caps?.requiredMissing ?? []),
              })}
            </span>
            <button
              type="button"
              onClick={() => void studio.refreshCaps()}
              className="shrink-0 rounded-md border border-bad/40 px-2 py-1 text-[11px] transition-colors hover:bg-bad/15"
            >
              {t("Проверить")}
            </button>
          </div>
        )}

        {studio.staleCopies.length > 0 && (
          <div className="mx-6 mb-3 flex items-center gap-2.5 rounded-xl border border-line bg-white/[0.03] px-3.5 py-2.5 text-[12px] text-muted xl:mx-8">
            <Archive size={14} className="shrink-0 text-faint" />
            <span className="min-w-0 flex-1 truncate">
              {t("Копии от прошлых прогонов: {n}. Проект в них не менялся, папка проекта не тронется.", {
                n: studio.staleCopies.length,
              })}
            </span>
            <button
              type="button"
              onClick={() => void studio.sweepCopies()}
              className="shrink-0 rounded-md border border-line px-2 py-1 text-[11px] transition-colors hover:border-white/25 hover:text-text"
            >
              {t("Удалить")}
            </button>
            <button
              type="button"
              onClick={studio.dismissCopies}
              aria-label={t("Скрыть")}
              className="grid size-6 shrink-0 place-items-center rounded text-faint transition-colors hover:text-text"
            >
              <X size={13} />
            </button>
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
              onRevealCopy={(id) => void studio.revealCopy(id)}
              onDiscardCopy={(runID, sessionID) => {
                const item = studio.runs.find((run) => run.id === runID)?.items.find((entry) => entry.sessionID === sessionID)
                setDiscard({ runID, sessionID, label: item?.label ?? "" })
              }}
              onTakeChanges={(runID, sessionID) => {
                const item = studio.runs.find((run) => run.id === runID)?.items.find((entry) => entry.sessionID === sessionID)
                if (!item?.worktree) return
                setTake({ worktreeID: item.worktree.id, label: item.label })
              }}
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
            {view === "inbox" && <InboxView studio={studio} onOpen={openSession} />}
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
            {view === "machine" && <MachineView />}
            {view === "files" && (
              <FilesView
                studio={studio}
                onSendToAgent={(text) => {
                  queueCompose(text)
                  setView("chats")
                }}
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
                studio={studio}
                onSendToAgent={(text) => {
                  queueCompose(text)
                  setView("chats")
                }}
              />
            )}
            {view === "autonomy" && (
              <AutonomyView
                studio={studio}
                onSendToAgent={(text) => {
                  queueCompose(text)
                  setView("chats")
                }}
                onOpenSession={openSession}
                onOpenPreview={(url) => {
                  window.dispatchEvent(new CustomEvent("studio:preview-url", { detail: url }))
                  setView("preview")
                }}
              />
            )}
            {view === "themes" && <ThemesView />}
            {view === "settings" && <SettingsView studio={studio} />}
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
      <NotePad open={noteOpen} onClose={() => setNoteOpen(false)} />

      {quickOpen && (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-black/55 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={t("Быстрая задача")}>
          <div className="glass w-full max-w-[560px] rounded-2xl p-4">
            <div className="eyebrow">{t("Быстрая задача")}</div>
            <p className="mt-1 text-[11px] leading-relaxed text-faint">
              {t("Ctrl+Alt+Q из любого места: текст из буфера уже внутри. Можно добавить скриншот или описать задачу.")}
            </p>
            <textarea
              autoFocus
              data-testid="quick-task-input"
              value={quickText}
              onChange={(event) => setQuickText(event.target.value)}
              rows={4}
              placeholder={t("Что сделать?")}
              className="mt-2 w-full rounded-xl border border-line-field bg-white/[0.04] px-3 py-2 text-[12.5px] text-text outline-none placeholder:text-faint focus:border-accent/50"
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="quick-screenshot"
                disabled={!window.studio?.captureScreen}
                onClick={() =>
                  void (async () => {
                    try {
                      const dataUrl = await window.studio?.captureScreen?.()
                      if (!dataUrl) return
                      const uploaded = await local.uploadMedia(dataUrl, "screenshot.png")
                      if (uploaded.ok && uploaded.file) {
                        setQuickText((current) => `${current ? `${current}\n` : ""}Скриншот: ${uploaded.file}`)
                      }
                    } catch {
                      /* screenshot unavailable */
                    }
                  })()
                }
                className="h-8 shrink-0 rounded-lg border border-line px-2.5 text-[11.5px] text-muted transition-colors hover:border-white/25 hover:text-text disabled:opacity-40"
              >
                {t("Скриншот экрана")}
              </button>
              <span className="min-w-0 flex-1" />
              <button type="button" onClick={() => setQuickOpen(false)} className="h-8 shrink-0 rounded-lg border border-line px-2.5 text-[11.5px] text-muted hover:text-text">
                {t("Отмена")}
              </button>
              <button
                type="button"
                data-testid="quick-task-send"
                disabled={!quickText.trim()}
                onClick={() => {
                  const text = quickText.trim()
                  setQuickOpen(false)
                  setQuickText("")
                  setView("chats")
                  void studio.send(text)
                }}
                className="h-8 shrink-0 rounded-lg bg-accent px-3 text-[11.5px] font-medium text-on-accent disabled:opacity-40"
              >
                {t("Отправить")}
              </button>
            </div>
          </div>
        </div>
      )}

      {toolAsk && (
        <div className="fixed inset-x-0 bottom-5 z-[80] mx-auto max-w-[560px] px-4" role="dialog" aria-label={t("Вопрос от агента")}>
          <div className="glass rounded-2xl border-accent/35 p-3.5 shadow-2xl">
            <div className="eyebrow">{t("Агент спрашивает")}</div>
            <p data-testid="tool-ask-question" className="mt-1.5 text-[12.5px] text-text/90">
              {toolAsk}
            </p>
            <div className="mt-2 flex gap-2">
              <input
                data-testid="tool-ask-input"
                value={toolAnswer}
                onChange={(event) => setToolAnswer(event.target.value)}
                placeholder={t("Ответ")}
                className="h-8 min-w-0 flex-1 rounded-lg border border-line-field bg-white/[0.04] px-2.5 text-[12px] text-text outline-none placeholder:text-faint focus:border-accent/50"
              />
              <button
                type="button"
                data-testid="tool-ask-send"
                disabled={!toolAnswer.trim()}
                onClick={() => {
                  void local.answerTool(toolAnswer.trim()).catch(() => undefined)
                  setToolAsk(null)
                  setToolAnswer("")
                }}
                className="h-8 shrink-0 rounded-lg bg-accent px-3 text-[11.5px] font-medium text-on-accent disabled:opacity-40"
              >
                {t("Ответить")}
              </button>
            </div>
          </div>
        </div>
      )}

      <ApplyCopyDialog
        open={Boolean(take)}
        worktreeID={take?.worktreeID ?? null}
        label={take?.label ?? ""}
        onClose={() => setTake(null)}
        onApplied={(count) => {
          setApplied(count)
          window.setTimeout(() => setApplied(null), 7000)
        }}
      />

      {applied !== null && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-auto fixed bottom-5 left-[88px] right-4 z-50 flex max-w-[420px] items-center gap-2.5 rounded-xl border border-ok/35 bg-[#0f1a16]/95 px-3.5 py-2.5 text-[12.5px] text-ok shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl sm:right-auto"
        >
          <FileInput size={14} className="shrink-0" />
          <span className="min-w-0 flex-1">{t("Перенесено файлов: {n}", { n: applied })}</span>
          <button
            type="button"
            onClick={() => setApplied(null)}
            aria-label={t("Закрыть уведомление")}
            className="grid size-6 shrink-0 place-items-center rounded text-ok/70 transition-colors hover:text-ok"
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

      <ConfirmDialog
        open={Boolean(discard)}
        onClose={() => setDiscard(null)}
        onConfirm={() => {
          if (discard) void studio.discardCopy(discard.runID, discard.sessionID)
        }}
        title={t("Удалить копию?")}
        hint={
          discard?.label
            ? t("Копия для «{label}» исчезнет вместе с правками агента. Папка проекта останется как была.", {
                label: discard.label,
              })
            : t("Копия исчезнет вместе с правками агента. Папка проекта останется как была.")
        }
        confirmLabel={t("Удалить")}
        icon={<Archive size={15} />}
        danger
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

