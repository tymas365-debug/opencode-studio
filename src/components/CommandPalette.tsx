import { useEffect, useMemo, useRef, useState } from "react"
import {
  ArrowRight,
  BrainCircuit,
  Cpu,
  FileDiff,
  LayoutDashboard,
  MessageSquare,
  Palette,
  Plus,
  Search,
  Settings,
  Activity,
  Columns2,
  Columns3,
  Minimize2,
  Pause,
  Play,
  Square,
  Target,
} from "lucide-react"
import type { Studio } from "../hooks/useStudio"
import type { ViewID } from "./Rail"
import { Overlay } from "./Overlay"
import { queueCompose } from "../lib/composeQueue"
import { setSplit, useSplit } from "../lib/split"
import { queueSkill } from "../lib/skillQueue"
import { local, type SearchHit } from "../lib/local"
import { relativeTime } from "../lib/format"
import { t } from "../lib/i18n"


interface CommandPaletteProps {
  open: boolean
  onClose: () => void
  studio: Studio
  onView: (view: ViewID) => void
  onDiff: () => void
  onComposeFocus: () => void
  onSplit: () => void
  onRun: () => void
  onGoal: () => void
}

interface Item {
  id: string
  section: string
  label: string
  hint?: string
  icon: typeof Search
  run: () => void
}

/** Cheap subsequence score: "нвч" finds "новый чат". */
function fit(text: string, query: string): number {
  if (!query) return 0
  const haystack = text.toLowerCase()
  const needle = query.toLowerCase()
  const direct = haystack.indexOf(needle)
  if (direct >= 0) {
    const wordStart = direct === 0 || /[\\s/:_-]/.test(haystack[direct - 1])
    return (wordStart ? 160 : 100) - direct
  }
  let at = 0
  let gaps = 0
  for (const char of needle) {
    const found = haystack.indexOf(char, at)
    if (found < 0) return -1
    gaps += found - at
    at = found + 1
  }
  // A subsequence spread over a whole line is noise, not a match.
  if (gaps > needle.length * 3) return -1
  return Math.max(1, 40 - gaps)
}

export function CommandPalette({
  open,
  onClose,
  studio,
  onView,
  onDiff,
  onComposeFocus,
  onSplit,
  onRun,
  onGoal,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("")
  const [index, setIndex] = useState(0)
  const [hits, setHits] = useState<SearchHit[]>([])
  const [indexing, setIndexing] = useState(false)
  const [role, setRole] = useState<"all" | "user" | "assistant">("all")
  const [scope, setScope] = useState<"all" | "project">("all")
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const { sessions, commands, skills, models, activeID, selectSession, createSession, switchModel } = studio

  // Palette actions follow the live state: a running goal offers pause, a running
  // run offers stop, and a nearly full context offers compaction — instead of
  // always launching the same dialog.
  const activeGoal = activeID ? studio.goals[activeID] : undefined
  const goalLive = activeGoal?.status === "active" || activeGoal?.status === "paused"
  const goalPaused = activeGoal?.status === "paused"
  const splitID = useSplit()
  const runBusy = studio.runs.some((run) =>
    run.items.some((item) => {
      const entry = studio.activity[item.sessionID]
      return entry?.status === "busy" || entry?.status === "retry"
    }),
  )
  const lastAssistant = [...studio.messages].reverse().find((message) => message.type === "assistant" && message.tokens)
  const contextUsed = lastAssistant?.tokens
    ? (lastAssistant.tokens.input ?? 0) + (lastAssistant.tokens.cache?.read ?? 0)
    : 0
  const modelRef = lastAssistant?.model ?? studio.activeSession?.model ?? studio.defaultModel
  const activeModel = modelRef
    ? studio.models.find((model) => model.id === modelRef.id && model.providerID === modelRef.providerID) ??
      studio.defaultModel
    : studio.defaultModel
  const contextRatio = activeModel?.limit?.context ? contextUsed / activeModel.limit.context : 0

  useEffect(() => {
    if (!open) return
    setQuery("")
    setIndex(0)
    setRole("all")
    setScope("all")
  }, [open])

  // Message history is searched on the server: the index may still be building on
  // the first query, so poll a few times instead of showing "nothing found".
  useEffect(() => {
    if (!open) return
    const needle = query.trim()
    if (needle.length < 2) {
      setHits([])
      setIndexing(false)
      return
    }
    let alive = true
    let attempts = 0
    let timer = 0
    const run = () => {
      void local
        .search(needle, 20, {
          role: role === "all" ? undefined : role,
          project: scope === "project" ? studio.activeSession?.location?.directory : undefined,
        })
        .then((result) => {
          if (!alive) return
          setHits(result.data)
          setIndexing(result.building)
          if (result.building && attempts < 6) {
            attempts += 1
            timer = window.setTimeout(run, 1200)
          }
        })
        .catch(() => {
          if (!alive) return
          setHits([])
          setIndexing(false)
        })
    }
    timer = window.setTimeout(run, 220)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [open, query, role, scope, studio.activeSession?.location?.directory])

  const items = useMemo<Item[]>(() => {
    const go = (next: ViewID) => () => {
      onView(next)
      onClose()
    }
    const actions: Item[] = [
      {
        id: "action-new",
        section: t("действия"),
        label: t("Новый чат"),
        hint: t("создать сессию и писать"),
        icon: Plus,
        run: () => {
          onView("chats")
          void createSession()
          onClose()
          window.setTimeout(onComposeFocus, 150)
        },
      },
      {
        id: "action-diff",
        section: t("действия"),
        label: t("Изменения файлов"),
        hint: t("диф активной сессии"),
        icon: FileDiff,
        run: () => {
          onView("chats")
          onClose()
          window.setTimeout(onDiff, 120)
        },
      },
      {
        id: "action-split",
        section: t("действия"),
        label: splitID ? t("Закрыть вторую сессию") : t("вторая сессия рядом"),
        hint: splitID ? t("вторая панель закроется") : t("сплит"),
        icon: Columns2,
        run: () => {
          onView("chats")
          onClose()
          if (splitID) {
            setSplit(null)
            return
          }
          window.setTimeout(onSplit, 120)
        },
      },
      {
        id: "action-run",
        section: t("действия"),
        label: runBusy ? t("Остановить прогон") : t("мультизапуск"),
        hint: runBusy ? t("все модели разом") : t("одна задача — несколько моделей"),
        icon: runBusy ? Square : Columns3,
        run: () => {
          onView("chats")
          onClose()
          if (runBusy) {
            for (const run of studio.runs) void studio.stopRun(run.id)
            return
          }
          window.setTimeout(onRun, 120)
        },
      },
      {
        id: "action-goal",
        section: t("действия"),
        label: goalLive ? (goalPaused ? t("Продолжить цель") : t("Пауза цели")) : t("цель сессии"),
        hint: t("цикл до готово"),
        icon: goalLive ? (goalPaused ? Play : Pause) : Target,
        run: () => {
          onView("chats")
          onClose()
          if (goalLive && activeID) {
            if (goalPaused) studio.resumeGoal(activeID)
            else studio.pauseGoal(activeID)
            return
          }
          window.setTimeout(onGoal, 120)
        },
      },
      ...(goalLive && activeID
        ? [
            {
              id: "action-goal-stop",
              section: t("действия"),
              label: t("Остановить цель"),
              hint: t("прервать цикл"),
              icon: Square,
              run: () => {
                studio.stopGoal(activeID)
                onView("chats")
                onClose()
              },
            } satisfies Item,
          ]
        : []),
      ...(activeID && contextRatio >= 0.8
        ? [
            {
              id: "action-compact",
              section: t("действия"),
              label: t("Сжать контекст"),
              hint: `${Math.round(contextRatio * 100)}%`,
              icon: Minimize2,
              run: () => {
                onView("chats")
                onClose()
                void studio.compactSession(activeID)
              },
            } satisfies Item,
          ]
        : []),
      { id: "view-overview", section: t("действия"), label: t("Обзор"), icon: LayoutDashboard, run: go("overview") },
      { id: "view-usage", section: t("действия"), label: t("Расход"), icon: Activity, run: go("usage") },
      { id: "view-models", section: t("действия"), label: t("Модели"), icon: Cpu, run: go("models") },
      { id: "view-skills", section: t("действия"), label: t("Скиллы"), icon: BrainCircuit, run: go("skills") },
      { id: "view-themes", section: t("действия"), label: t("Темы"), icon: Palette, run: go("themes") },
      { id: "view-settings", section: t("действия"), label: t("Настройки"), icon: Settings, run: go("settings") },
      { id: "view-chats", section: t("действия"), label: t("Чаты"), icon: MessageSquare, run: go("chats") },
    ]

    const hitItems: Item[] = hits.map((hit) => ({
      id: `hit:${hit.messageID}`,
      section: t("сообщения"),
      label: hit.snippet,
      hint: `${hit.role === "user" ? t("вы") : t("агент")} · ${hit.title?.trim() || relativeTime(hit.time)}`,
      icon: MessageSquare,
      run: () => {
        selectSession(hit.sessionID)
        onView("chats")
        onClose()
      },
    }))

    const sessionItems: Item[] = sessions.map((session) => ({
      id: `session:${session.id}`,
      section: t("сессии"),
      label: session.title?.trim() || t("Без названия"),
      hint: relativeTime(session.time.updated),
      icon: MessageSquare,
      run: () => {
        selectSession(session.id)
        onView("chats")
        onClose()
      },
    }))

    const commandItems: Item[] = commands.map((command) => ({
      id: `command:${command.name}`,
      section: t("команды"),
      label: `/${command.name}`,
      hint: command.description,
      icon: ArrowRight,
      run: () => {
        onView("chats")
        onClose()
        queueCompose(`/${command.name} `)
      },
    }))

    const skillItems: Item[] = skills.map((skill) => ({
      id: `skill:${skill.id}`,
      section: t("скиллы"),
      label: skill.name,
      hint: skill.description,
      icon: BrainCircuit,
      run: () => {
        queueSkill(skill)
        onView("chats")
        onClose()
      },
    }))

    const busyNow = studio.status === "busy" || studio.status === "retry"
    const modelItems: Item[] = (busyNow ? [] : models).map((model) => ({
      id: `model:${model.providerID}:${model.id}`,
      section: t("модели"),
      label: model.name || model.modelID,
      hint: t("сменит модель активной сессии"),
      icon: Cpu,
      run: () => {
        void (async () => {
          if (!activeID) await createSession()
          await switchModel({ id: model.id, providerID: model.providerID })
        })()
        onView("chats")
        onClose()
      },
    }))

    return [...actions, ...hitItems, ...sessionItems, ...commandItems, ...skillItems, ...modelItems]
  }, [
    activeID,
    commands,
    createSession,
    hits,
    models,
    onClose,
    onComposeFocus,
    onDiff,
    onGoal,
    onRun,
    onSplit,
    onView,
    selectSession,
    sessions,
    skills,
    splitID,
    studio,
    switchModel,
  ])

  const results = useMemo(() => {
    if (!query.trim()) {
      const sessions = items.filter((item) => item.section === t("сессии")).slice(0, 5)
      return [...items.filter((item) => item.section === t("действия")), ...sessions]
    }
    return items
      .map((item) => ({ item, score: fit(`${item.label} ${item.hint ?? ""}`, query) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 40)
      .map((entry) => entry.item)
  }, [items, query])

  useEffect(() => setIndex(0), [query])

  useEffect(() => {
    const active = list.current?.querySelector<HTMLElement>('[data-active="true"]')
    active?.scrollIntoView({ block: "nearest" })
  }, [index, results.length])

  if (typeof document === "undefined") return null

  const grouped: { section: string; items: Item[] }[] = []
  for (const item of results) {
    const group = grouped.find((entry) => entry.section === item.section)
    if (group) group.items.push(item)
    else grouped.push({ section: item.section, items: [item] })
  }

  return (
    <Overlay
      open={open}
      onClose={onClose}
      label={t("Командная палитра")}
      width={620}
      pad={false}
      header={
        <div className="flex items-center gap-2.5 border-b border-line px-4 py-3">
          <Search size={15} className="shrink-0 text-faint" />
          <input
            ref={input}
            data-autofocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault()
                onClose()
              } else if (event.key === "ArrowDown") {
                event.preventDefault()
                setIndex((current) => (results.length ? (current + 1) % results.length : 0))
              } else if (event.key === "ArrowUp") {
                event.preventDefault()
                setIndex((current) => (results.length ? (current - 1 + results.length) % results.length : 0))
              } else if (event.key === "Enter") {
                event.preventDefault()
                results[index]?.run()
              }
            }}
            placeholder={t("Сессия, модель, команда или действие…")}
            aria-label={t("Поиск по студии")}
            className="h-7 min-w-0 flex-1 bg-transparent text-[13.5px] text-text outline-none placeholder:text-faint"
          />
          {query.trim().length >= 2 && (
            <>
              <select
                value={role}
                onChange={(event) => setRole(event.target.value as typeof role)}
                aria-label={t("Кто написал")}
                className="h-7 shrink-0 rounded-md border border-line bg-black/30 px-1.5 font-mono text-[10px] text-muted outline-none"
              >
                <option value="all">{t("все")}</option>
                <option value="user">{t("вы")}</option>
                <option value="assistant">{t("агент")}</option>
              </select>
              {studio.activeSession?.location?.directory && (
                <select
                  value={scope}
                  onChange={(event) => setScope(event.target.value as typeof scope)}
                  aria-label={t("Где искать")}
                  className="h-7 shrink-0 rounded-md border border-line bg-black/30 px-1.5 font-mono text-[10px] text-muted outline-none"
                >
                  <option value="all">{t("везде")}</option>
                  <option value="project">{t("этот проект")}</option>
                </select>
              )}
            </>
          )}
          <kbd className="shrink-0 rounded-md border border-line bg-black/30 px-1.5 py-0.5 font-mono text-[10px] text-faint">
            esc
          </kbd>
        </div>
      }
      footer={
        <div className="flex items-center gap-3 border-t border-line px-4 py-2 font-mono text-[10.5px] text-faint">
          <span>↑↓ {t("выбор")}</span>
          <span>↵ {t("открыть")}</span>
        </div>
      }
    >
      <div ref={list} id="palette-list" role="listbox" aria-label={t("Результаты")} className="max-h-[min(56vh,480px)] overflow-y-auto px-2 py-2">
        {results.length === 0 && (
          <p className="px-3 py-8 text-center text-[12.5px] text-faint">
            {indexing ? t("Индексирую историю…") : t("Ничего не найдено")}
          </p>
        )}
        {results.length > 0 && indexing && query.trim().length >= 2 && (
          <p className="px-3 pb-1 pt-0.5 text-center font-mono text-[10px] text-faint">{t("ещё индексирую историю…")}</p>
        )}
        {grouped.map((group) => (
          <div key={group.section} className="mb-1">
            <div className="px-2 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-faint">{group.section}</div>
            {group.items.map((item) => {
              const position = results.indexOf(item)
              const active = position === index
              const Icon = item.icon
              return (
                <button
                  key={item.id}
                  id={`palette-${item.id.replace(/[^a-zA-Z0-9-]/g, "-")}`}
                  type="button"
                  role="option"
                  aria-selected={active}
                  data-active={active ? "true" : undefined}
                  onMouseMove={() => setIndex(position)}
                  onClick={() => item.run()}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                    active ? "bg-white/[0.08] text-text" : "text-text/80 hover:bg-white/[0.05]"
                  }`}
                >
                  <span className={`grid size-6 shrink-0 place-items-center rounded-md border border-line ${active ? "text-accent" : "text-faint"}`}>
                    <Icon size={13} />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[12.5px]">{item.label}</span>
                  {item.hint && <span className="max-w-[45%] shrink-0 truncate font-mono text-[10.5px] text-faint">{item.hint}</span>}
                </button>
              )
            })}
          </div>
        ))}
      </div>
    </Overlay>
  )
}
