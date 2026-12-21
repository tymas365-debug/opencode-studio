import { Fragment, useEffect } from "react"
import { motion } from "motion/react"
import {
  Activity,
  BrainCircuit,
  Compass,
  Cpu,
  FolderTree,
  Gauge,
  GitPullRequest,
  Inbox,
  LayoutDashboard,
  MessageSquare,
  MonitorPlay,
  Palette,
  Settings,
  Terminal,
} from "lucide-react"
import type { Connection } from "../lib/types"
import { t, useLang } from "../lib/i18n"


export type ViewID =
  | "chats"
  | "inbox"
  | "overview"
  | "models"
  | "machine"
  | "skills"
  | "usage"
  | "files"
  | "github"
  | "preview"
  | "autonomy"
  | "themes"
  | "settings"

const NAV: { id: ViewID; label: string; hint: string; icon: typeof MessageSquare; group: number }[] = [
  { id: "chats", label: "Чаты", hint: "агент, поток, инструменты", icon: MessageSquare, group: 0 },
  { id: "inbox", label: "Ждут ответа", hint: "разрешения, вопросы, итоги", icon: Inbox, group: 0 },
  { id: "overview", label: "Обзор", hint: "сводка по сессиям", icon: LayoutDashboard, group: 0 },
  { id: "models", label: "Модели", hint: "провайдеры, цены, контекст", icon: Cpu, group: 1 },
  { id: "machine", label: "Машина", hint: "видеопамять и скорость", icon: Gauge, group: 1 },
  { id: "skills", label: "Скиллы", hint: "что умеет OpenCode", icon: BrainCircuit, group: 1 },
  { id: "usage", label: "Расход", hint: "токены и кэш", icon: Activity, group: 1 },
  { id: "files", label: "Файлы", hint: "проект: просмотр и поиск", icon: FolderTree, group: 1 },
  { id: "github", label: "GitHub", hint: "репозиторий, PR, проверки", icon: GitPullRequest, group: 2 },
  { id: "preview", label: "Предпросмотр", hint: "сайт внутри окна", icon: MonitorPlay, group: 2 },
  { id: "autonomy", label: "Автономия", hint: "память, очередь, доктор, Go API", icon: Compass, group: 3 },
  { id: "themes", label: "Темы", hint: "палитры", icon: Palette, group: 3 },
  { id: "settings", label: "Настройки", hint: "подключение, папка, голос", icon: Settings, group: 3 },
]

const DOT: Record<Connection, string> = {
  online: "bg-ok shadow-[0_0_10px_2px_rgba(52,211,153,0.55)]",
  connecting: "bg-warn shadow-[0_0_10px_2px_rgba(251,191,36,0.45)]",
  offline: "bg-bad shadow-[0_0_10px_2px_rgba(251,113,133,0.5)]",
}

interface RailProps {
  view: ViewID
  connection: Connection
  pending: number
  working: number
  onChange: (view: ViewID) => void
}

export function Rail({ view, connection, pending, working, onChange }: RailProps) {
  // Labels are translated at render time, so switching the language needs no reload.
  useLang()

  // Ctrl+1…9 jumps between sections, Ctrl+, opens settings (the tenth); digits
  // typed into a field keep their meaning.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return
      const index = event.key === "," ? NAV.length : Number(event.key)
      if (!Number.isInteger(index) || index < 1 || index > NAV.length) return
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return
      event.preventDefault()
      onChange(NAV[index - 1].id)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onChange])

  return (
    <nav
      aria-label={t("Разделы")}
      className="relative z-20 flex w-[76px] shrink-0 flex-col items-center gap-1 border-r border-line bg-white/[0.015] py-5 backdrop-blur-2xl"
    >
      <div className="relative mb-5 grid size-11 place-items-center rounded-[15px] bg-gradient-to-br from-accent to-accent-soft text-on-accent shadow-[0_10px_30px_-12px_rgba(255,61,110,0.9)]">
        <Terminal size={19} strokeWidth={2.2} />
      </div>

      {NAV.map((item, index) => {
        const active = item.id === view
        const Icon = item.icon
        const separated = index > 0 && NAV[index - 1].group !== item.group
        return (
          <Fragment key={item.id}>
            {separated && <div aria-hidden="true" className="my-1 h-px w-6 bg-line" />}
          <button
            type="button"
            data-view={item.id}
            onClick={() => onChange(item.id)}
            aria-current={active ? "page" : undefined}
            aria-label={t(item.label)}
            className={`group relative grid size-11 place-items-center rounded-xl transition-colors duration-200 ${
              active ? "text-white" : "text-faint hover:text-white/85"
            }`}
          >
            {active && (
              <motion.span
                layoutId="rail-active"
                transition={{ type: "spring", stiffness: 420, damping: 34 }}
                className="absolute inset-0 rounded-xl border border-white/10 bg-white/[0.075]"
              />
            )}
            <Icon size={19} strokeWidth={active ? 2.1 : 1.7} className="relative" />
            <span className="pointer-events-none absolute left-full z-40 ml-3 hidden whitespace-nowrap rounded-lg border border-line bg-ink-800/95 px-2.5 py-1.5 text-left shadow-xl backdrop-blur-xl group-hover:block group-focus-visible:block">
              <span className="block text-[11.5px] text-text">{t(item.label)}</span>
              <span className="block font-mono text-[10px] text-faint">
                {t(item.hint)} <span className="ml-2 text-muted">{index === NAV.length - 1 ? "Ctrl+," : `Ctrl+${index + 1}`}</span>
              </span>
            </span>
            {item.id === "chats" && pending > 0 && (
              <span
                aria-hidden="true"
                className="absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 font-mono text-[10.5px] font-semibold leading-none text-on-accent"
              >
                {pending}
              </span>
            )}
            {item.id === "inbox" && pending > 0 && (
              <span
                aria-hidden="true"
                className="absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-warn px-1 font-mono text-[10.5px] font-semibold leading-none text-black"
              >
                {pending}
              </span>
            )}
            {item.id === "chats" && pending > 0 && <span className="sr-only">{t("Ждут разрешения: {n}", { n: pending })}</span>}
            {item.id === "chats" && working > 0 && (
              <span
                className="pulse-dot absolute bottom-1.5 right-1.5 size-1.5 rounded-full bg-warn shadow-[0_0_8px_1px_rgba(251,191,36,0.7)]"
                title={t("Выполняется работ: {n}", { n: working })}
              />
            )}
          </button>
          </Fragment>
        )
      })}

      <div className="mt-auto flex flex-col items-center gap-3">
        <div className="hairline w-8" />
        <div
          role="status"
          aria-label={
            connection === "online"
              ? t("Сервис OpenCode подключён")
              : connection === "connecting"
                ? t("Переподключение…")
                : t("Сервис OpenCode недоступен")
          }
          className="grid size-9 place-items-center"
        >
          <span className={`size-2 rounded-full ${DOT[connection]} ${connection !== "offline" ? "pulse-dot" : ""}`} />
        </div>
      </div>
    </nav>
  )
}

