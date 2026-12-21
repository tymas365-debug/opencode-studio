import { useCallback, useEffect, useState } from "react"
import { Check, Loader2, Play, Plus, RefreshCw, Search, Trash2 } from "lucide-react"
import type { Studio } from "../hooks/useStudio"
import { api, type SecretSummary } from "../lib/api"
import {
  local,
  type ArenaRow as LocalArenaRow,
  type ArtifactItem,
  type DoctorCheck,
  type GithubIssue,
  type LibraryItem,
  type MemoryItem,
  type PrFeedbackItem,
  type ProjectProfile,
  type QueueItem,
  type SpecInfo,
  type TriggerJob,
} from "../lib/local"
import { t } from "../lib/i18n"

type TabID =
  | "memory"
  | "queue"
  | "artifacts"
  | "projects"
  | "arena"
  | "spec"
  | "issues"
  | "security"
  | "doctor"
  | "direct"
  | "network"
  | "acp"

const TABS: { id: TabID; label: string }[] = [
  { id: "memory", label: "Память и поиск" },
  { id: "queue", label: "Ночная смена" },
  { id: "artifacts", label: "Артефакты" },
  { id: "projects", label: "Проекты" },
  { id: "arena", label: "Арена" },
  { id: "spec", label: "Спецификация" },
  { id: "issues", label: "Задачи и PR" },
  { id: "security", label: "Безопасность" },
  { id: "doctor", label: "Доктор и библиотека" },
  { id: "direct", label: "Прямой Go API" },
  { id: "network", label: "Компьютеры" },
  { id: "acp", label: "ACP-агенты" },
]

const INPUT =
  "h-8 rounded-lg border border-line-field bg-white/[0.04] px-2.5 text-[12px] text-text outline-none placeholder:text-faint focus:border-accent/50"
const AREA =
  "w-full rounded-lg border border-line-field bg-white/[0.04] px-2.5 py-2 text-[12px] text-text outline-none placeholder:text-faint focus:border-accent/50"
const BTN =
  "h-8 shrink-0 rounded-lg border border-line px-2.5 text-[11.5px] text-muted transition-colors hover:border-white/25 hover:text-text disabled:opacity-40"
const PRIMARY =
  "flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3 text-[11.5px] font-medium text-on-accent disabled:opacity-40"
const CARD = "glass rounded-2xl p-4"

function Panel({ title, children, actions }: { title: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section className={CARD}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="eyebrow min-w-0 flex-1">{title}</div>
        {actions}
      </div>
      {children}
    </section>
  )
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

interface AutonomyViewProps {
  studio: Studio
  onSendToAgent: (text: string) => void
  onOpenSession: (id: string) => void
  onOpenPreview: (url: string) => void
}

export function AutonomyView({ studio, onSendToAgent, onOpenSession, onOpenPreview }: AutonomyViewProps) {
  const cwd = studio.directory || ""
  const [tab, setTab] = useState<TabID>("memory")
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = useCallback(async (work: () => Promise<string | null | void>) => {
    setBusy(true)
    setError(null)
    setNote(null)
    try {
      const result = await work()
      if (typeof result === "string") setNote(result)
    } catch (cause) {
      setError(message(cause))
    } finally {
      setBusy(false)
    }
  }, [])

  // memory
  const [memories, setMemories] = useState<MemoryItem[]>([])
  const [memText, setMemText] = useState("")
  const [memKind, setMemKind] = useState("fact")
  const [searchQuery, setSearchQuery] = useState("")
  const [searchHits, setSearchHits] = useState<{ sessionID: string; title: string; snippet: string; role: string }[]>([])
  // queue / triggers / brief
  const [brief, setBrief] = useState<string[]>([])
  const [queueItems, setQueueItems] = useState<QueueItem[]>([])
  const [queueText, setQueueText] = useState("")
  const [triggers, setTriggers] = useState<TriggerJob[]>([])
  const [triggerPrompt, setTriggerPrompt] = useState("")
  const [triggerKind, setTriggerKind] = useState<"interval" | "file" | "once">("interval")
  const [triggerEvery, setTriggerEvery] = useState("30")
  const [triggerPath, setTriggerPath] = useState("")
  // artifacts
  const [artifacts, setArtifacts] = useState<ArtifactItem[]>([])
  const [artTitle, setArtTitle] = useState("")
  const [artHtml, setArtHtml] = useState("")
  const [artUrl, setArtUrl] = useState("")
  // projects
  const [profiles, setProfiles] = useState<ProjectProfile[]>([])
  const [projectName, setProjectName] = useState("")
  const [setupScript, setSetupScript] = useState("")
  const [runScript, setRunScript] = useState("")
  const [archiveScript, setArchiveScript] = useState("")
  const [scriptOutput, setScriptOutput] = useState<string | null>(null)
  const [editingPath, setEditingPath] = useState("")
  // arena
  const [arenaRows, setArenaRows] = useState<LocalArenaRow[]>([])
  // spec
  const [spec, setSpec] = useState<SpecInfo | null>(null)
  const [specGoal, setSpecGoal] = useState("")
  const [specItems, setSpecItems] = useState<{ text: string; done: boolean }[]>([])
  const [specItem, setSpecItem] = useState("")
  const [shellCmd, setShellCmd] = useState("npm test")
  const [shellOut, setShellOut] = useState<string | null>(null)
  const [drift, setDrift] = useState<{ level: string; text: string }[]>([])
  // issues / PR
  const [issues, setIssues] = useState<GithubIssue[]>([])
  const [issuesError, setIssuesError] = useState<string | null>(null)
  const [prNumber, setPrNumber] = useState("")
  const [prItems, setPrItems] = useState<PrFeedbackItem[]>([])
  const [prTitle, setPrTitle] = useState("")
  const [changelog, setChangelog] = useState("")
  // security
  const [secrets, setSecrets] = useState<SecretSummary[]>([])
  const [perms, setPerms] = useState<{ id: string; action?: string; resource?: string }[]>([])
  const [secretName, setSecretName] = useState("")
  const [secretValue, setSecretValue] = useState("")
  const [secretScope, setSecretScope] = useState<"global" | "project">("project")
  const [securityError, setSecurityError] = useState<string | null>(null)
  const [leaks, setLeaks] = useState<string[]>([])
  const [profileMode, setProfileMode] = useState(() => {
    try {
      return window.localStorage.getItem("ocstudio.safetyProfile") || "normal"
    } catch {
      return "normal"
    }
  })
  // doctor / library
  const [checks, setChecks] = useState<DoctorCheck[]>([])
  const [warmTimings, setWarmTimings] = useState<{ route: string; ms: number; ok: boolean }[]>([])
  const [library, setLibrary] = useState<LibraryItem[]>([])
  const [libKind, setLibKind] = useState("command")
  const [libName, setLibName] = useState("")
  const [libDesc, setLibDesc] = useState("")
  const [libText, setLibText] = useState("")
  const [libModel, setLibModel] = useState("")
  const [skillUrl, setSkillUrl] = useState("")
  const [credentials, setCredentials] = useState<{ id: string; integrationID?: string; label?: string }[]>([])
  // direct Go
  const [goStatus, setGoStatus] = useState<{ configured: boolean; keyTail: string; baseUrl: string; model: string } | null>(null)
  const [goKey, setGoKey] = useState("")
  const [goModel, setGoModel] = useState("deepseek-v4.1-flash")
  const [goBase, setGoBase] = useState("")
  const [goPrompt, setGoPrompt] = useState("")
  const [goReply, setGoReply] = useState("")
  const [goSteps, setGoSteps] = useState<{ tool: string; result: string }[]>([])
  const [goUsage, setGoUsage] = useState<string | null>(null)
  // network
  const [machines, setMachines] = useState<{ name?: string; status?: string }[]>([])
  const [machinesError, setMachinesError] = useState<string | null>(null)
  const [machineName, setMachineName] = useState("")
  // acp
  const [acpAgents, setAcpAgents] = useState<{ id: string; label: string; command: string; args: string[]; installed: boolean }[]>([])
  const [acpSession, setAcpSession] = useState<string | null>(null)
  const [acpPrompt, setAcpPrompt] = useState("")
  const [acpAnswer, setAcpAnswer] = useState("")
  const [acpCustom, setAcpCustom] = useState("")

  const loadMemory = useCallback(async () => {
    try {
      setMemories((await local.memory()).items ?? [])
    } catch {
      /* server without the route */
    }
  }, [])

  useEffect(() => {
    if (tab === "memory") void loadMemory()
    if (tab === "queue") {
      void local.queue().then((r) => setQueueItems(r.items ?? [])).catch(() => undefined)
      void local.triggers().then((r) => setTriggers(r.items ?? [])).catch(() => undefined)
    }
    if (tab === "artifacts") void local.artifacts().then((r) => setArtifacts(r.items ?? [])).catch(() => undefined)
    if (tab === "projects") void local.projects().then((r) => setProfiles(r.profiles ?? [])).catch(() => undefined)
    if (tab === "arena") void local.arena().then((r) => setArenaRows(r.rows ?? [])).catch(() => undefined)
    if (tab === "spec" && cwd) {
      void local
        .spec(cwd)
        .then((r) => {
          setSpec(r.spec)
          setSpecGoal(r.spec.goal ?? "")
          setSpecItems((r.spec.items ?? []).map((item) => ({ text: item.text, done: Boolean(item.done) })))
        })
        .catch(() => undefined)
    }
    if (tab === "security") {
      setSecurityError(null)
      void api
        .secrets()
        .then((r) => setSecrets(r.data ?? []))
        .catch((cause) => setSecurityError(message(cause)))
      void api
        .savedPermissions()
        .then((r) => setPerms(r.data ?? []))
        .catch(() => undefined)
    }
    if (tab === "doctor" && cwd) void local.library(cwd).then((r) => setLibrary(r.items ?? [])).catch(() => undefined)
    if (tab === "direct") {
      void local
        .goStatus()
        .then((r) => {
          setGoStatus(r)
          setGoModel(r.model)
          setGoBase(r.baseUrl)
        })
        .catch(() => undefined)
    }
    if (tab === "acp") void local.acpAgents().then((r) => setAcpAgents(r.agents ?? [])).catch(() => undefined)
  }, [tab, cwd, loadMemory])

  // Load the library when the project changes while the doctor tab is open.
  useEffect(() => {
    if (tab === "doctor" && cwd) void local.library(cwd).then((r) => setLibrary(r.items ?? [])).catch(() => undefined)
  }, [cwd, tab])

  return (
    <div data-testid="autonomy-view" className="scroll-area min-h-0 flex-1 overflow-y-auto px-6 pb-8 xl:px-8">
      <div className="mb-4 flex flex-wrap gap-1.5">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            data-testid={`autonomy-tab-${item.id}`}
            aria-pressed={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`h-8 rounded-lg border px-2.5 text-[11.5px] transition-colors ${
              tab === item.id
                ? "border-accent/45 bg-accent/12 text-accent"
                : "border-line bg-white/[0.02] text-muted hover:border-white/25 hover:text-text"
            }`}
          >
            {t(item.label)}
          </button>
        ))}
      </div>

      {busy && (
        <div className="mb-3 flex items-center gap-2 font-mono text-[11px] text-faint">
          <Loader2 size={12} className="animate-spin" /> {t("выполняю…")}
        </div>
      )}
      {note && (
        <div className="mb-3 whitespace-pre-wrap rounded-xl border border-ok/30 bg-ok/[0.06] px-3 py-2 text-[11.5px] text-ok" data-testid="autonomy-note">
          {note}
        </div>
      )}
      {error && (
        <div className="mb-3 whitespace-pre-wrap rounded-xl border border-bad/30 bg-bad/[0.07] px-3 py-2 text-[11.5px] text-bad" data-testid="autonomy-error">
          {error}
        </div>
      )}

      {tab === "memory" && (
        <div className="grid gap-3 xl:grid-cols-2">
          <Panel title="Память проекта">
            <textarea
              data-testid="memory-text"
              value={memText}
              onChange={(event) => setMemText(event.target.value)}
              rows={2}
              placeholder={t("Решение, правило или грабли, которые стоит помнить будущим агентам")}
              className={AREA}
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <select data-testid="memory-kind" value={memKind} onChange={(event) => setMemKind(event.target.value)} className={INPUT}>
                <option value="fact">fact</option>
                <option value="decision">decision</option>
                <option value="pitfall">pitfall</option>
                <option value="rule">rule</option>
              </select>
              <button
                type="button"
                data-testid="memory-add"
                disabled={busy || !memText.trim()}
                onClick={() =>
                  void run(async () => {
                    const answer = await local.addMemory({ text: memText, kind: memKind, project: cwd })
                    if (!answer.ok) return answer.error || t("не удалось сохранить")
                    setMemText("")
                    await loadMemory()
                    return t("Сохранено. Записи продублированы в скилл project-memory проекта.")
                  })
                }
                className={PRIMARY}
              >
                <Plus size={12} /> {t("Запомнить")}
              </button>
            </div>
            <div className="mt-3 space-y-1.5" data-testid="memory-list">
              {memories.map((item) => (
                <div key={item.id} className="flex items-start gap-2 rounded-lg border border-line bg-white/[0.02] px-2.5 py-2">
                  <span className="mt-0.5 shrink-0 rounded border border-line px-1 font-mono text-[9.5px] uppercase text-faint">{item.kind}</span>
                  <span className="min-w-0 flex-1 text-[11.5px] text-text/85">{item.text}</span>
                  <button type="button" onClick={() => onSendToAgent(item.text)} className="shrink-0 text-[10.5px] text-accent hover:underline">
                    {t("в чат")}
                  </button>
                  <button
                    type="button"
                    aria-label={t("Удалить запись")}
                    onClick={() =>
                      void run(async () => {
                        await local.removeMemory(item.id)
                        await loadMemory()
                      })
                    }
                    className="shrink-0 text-faint hover:text-bad"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              ))}
              {memories.length === 0 && <p className="text-[11.5px] text-faint">{t("Пока пусто. Добавь первое правило или решение.")}</p>}
            </div>
          </Panel>

          <Panel title="Поиск по своей истории">
            <div className="flex gap-2">
              <input
                data-testid="history-query"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={t("Что мы решали про…")}
                className={`${INPUT} min-w-0 flex-1`}
              />
              <button
                type="button"
                data-testid="history-search"
                disabled={busy || !searchQuery.trim()}
                onClick={() =>
                  void run(async () => {
                    const answer = await local.historySearch(searchQuery)
                    setSearchHits(answer.hits ?? [])
                    return answer.hits?.length ? null : t("Ничего не нашлось")
                  })
                }
                className={BUTTON_WITH_ICON}
              >
                <Search size={12} /> {t("Найти")}
              </button>
            </div>
            <div className="mt-3 space-y-1.5" data-testid="history-results">
              {searchHits.map((hit, index) => (
                <button
                  key={`${hit.sessionID}:${index}`}
                  type="button"
                  onClick={() => onOpenSession(hit.sessionID)}
                  className="block w-full rounded-lg border border-line bg-white/[0.02] px-2.5 py-2 text-left transition-colors hover:border-white/25"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-faint">
                    <span className="truncate">{hit.title || hit.sessionID}</span>
                    <span className="shrink-0 font-mono">{hit.role}</span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-[11.5px] text-text/80">{hit.snippet}</p>
                </button>
              ))}
              {searchHits.length === 0 && <p className="text-[11.5px] text-faint">{t("Задай вопрос — поиск пройдёт по всем сообщениям сессий.")}</p>}
            </div>
          </Panel>
        </div>
      )}

      {tab === "queue" && (
        <div className="grid gap-3 xl:grid-cols-2">
          <Panel
            title="Утренний бриф"
            actions={
              <button
                type="button"
                data-testid="brief-refresh"
                className={BUTTON_WITH_ICON}
                onClick={() =>
                  void run(async () => {
                    const answer = await local.brief()
                    setBrief(answer.lines ?? [])
                  })
                }
              >
                <RefreshCw size={11} /> {t("Собрать")}
              </button>
            }
          >
            <div data-testid="brief-lines" className="space-y-1 text-[11.5px] text-text/85">
              {brief.length === 0 ? <p className="text-faint">{t("Что случилось за сутки: очередь, события, лимиты.")}</p> : brief.map((line, index) => <p key={index}>• {line}</p>)}
            </div>
          </Panel>

          <Panel title="Очередь задач (ночная смена)">
            <textarea
              data-testid="queue-prompt"
              value={queueText}
              onChange={(event) => setQueueText(event.target.value)}
              rows={2}
              placeholder={t("Задача, которую агент выполнит ночью")}
              className={AREA}
            />
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="queue-add"
                disabled={busy || !queueText.trim()}
                onClick={() =>
                  void run(async () => {
                    const answer = await local.addQueue({ prompt: queueText, directory: cwd })
                    if (!answer.ok) return answer.error || "error"
                    setQueueText("")
                    setQueueItems((await local.queue()).items ?? [])
                    return t("Добавлено в очередь")
                  })
                }
                className={PRIMARY}
              >
                <Plus size={12} /> {t("В очередь")}
              </button>
              <button
                type="button"
                data-testid="queue-run"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const answer = await local.runQueue()
                    setQueueItems((await local.queue()).items ?? [])
                    if (!answer.ok) return answer.error === "queue-empty" ? t("Очередь пуста") : answer.error || "error"
                    return t("Задача запущена")
                  })
                }
                className={BUTTON_WITH_ICON}
              >
                <Play size={11} /> {t("Запустить следующую")}
              </button>
              <button
                type="button"
                className={BTN}
                onClick={() =>
                  void run(async () => {
                    await local.clearQueue()
                    setQueueItems([])
                  })
                }
              >
                {t("Очистить")}
              </button>
            </div>
            <div className="mt-3 space-y-1.5" data-testid="queue-list">
              {queueItems.map((item) => (
                <div key={item.id} className="flex items-center gap-2 rounded-lg border border-line bg-white/[0.02] px-2.5 py-1.5 text-[11.5px]">
                  <span
                    className={`shrink-0 rounded border px-1 font-mono text-[9.5px] uppercase ${
                      item.status === "done" ? "border-ok/40 text-ok" : item.status === "failed" ? "border-bad/40 text-bad" : "border-line text-faint"
                    }`}
                  >
                    {item.status}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-text/85" title={item.prompt}>
                    {item.title}
                  </span>
                  <button type="button" aria-label={t("Убрать из очереди")} onClick={() => void local.removeQueue(item.id).then(() => local.queue().then((r) => setQueueItems(r.items ?? [])))} className="text-faint hover:text-bad">
                    <Trash2 size={11} />
                  </button>
                </div>
              ))}
              {queueItems.length === 0 && <p className="text-[11.5px] text-faint">{t("Очередь пуста")}</p>}
            </div>
          </Panel>

          <Panel title="Событийные триггеры">
            <textarea
              data-testid="trigger-prompt"
              value={triggerPrompt}
              onChange={(event) => setTriggerPrompt(event.target.value)}
              rows={2}
              placeholder={t("Что сделать, когда событие случится")}
              className={AREA}
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <select data-testid="trigger-kind" value={triggerKind} onChange={(event) => setTriggerKind(event.target.value as "interval" | "file" | "once")} className={INPUT}>
                <option value="interval">{t("каждые N минут")}</option>
                <option value="file">{t("файл изменился")}</option>
                <option value="once">{t("один раз через минуту")}</option>
              </select>
              {triggerKind === "interval" && (
                <input data-testid="trigger-every" value={triggerEvery} onChange={(event) => setTriggerEvery(event.target.value)} inputMode="numeric" className={`${INPUT} w-20`} aria-label={t("Минуты")} />
              )}
              {triggerKind === "file" && (
                <input data-testid="trigger-path" value={triggerPath} onChange={(event) => setTriggerPath(event.target.value)} placeholder={t("путь к файлу")} className={`${INPUT} min-w-0 flex-1`} />
              )}
              <button
                type="button"
                data-testid="trigger-add"
                disabled={busy || !triggerPrompt.trim() || (triggerKind === "file" && !triggerPath.trim())}
                onClick={() =>
                  void run(async () => {
                    const answer = await local.saveTrigger({
                      kind: triggerKind,
                      prompt: triggerPrompt,
                      everyMinutes: Number(triggerEvery) || 30,
                      path: triggerPath,
                      directory: cwd,
                    })
                    if (!answer.ok) return answer.error || "error"
                    setTriggerPrompt("")
                    setTriggerPath("")
                    setTriggers((await local.triggers()).items ?? [])
                    return t("Триггер сохранён")
                  })
                }
                className={PRIMARY}
              >
                <Plus size={12} /> {t("Добавить")}
              </button>
            </div>
            <div className="mt-3 space-y-1.5" data-testid="trigger-list">
              {triggers.map((item) => (
                <div key={item.id} className="flex items-center gap-2 rounded-lg border border-line bg-white/[0.02] px-2.5 py-1.5 text-[11.5px]">
                  <span className="shrink-0 rounded border border-line px-1 font-mono text-[9.5px] uppercase text-faint">{item.kind}</span>
                  <span className="min-w-0 flex-1 truncate text-text/85" title={item.prompt}>
                    {item.title}
                    {item.kind === "interval" ? ` · ${item.everyMinutes} мин` : item.path ? ` · ${item.path}` : ""}
                  </span>
                  <button type="button" onClick={() => void local.toggleTrigger(item.id, !item.enabled).then(() => local.triggers().then((r) => setTriggers(r.items ?? [])))} className="shrink-0 font-mono text-[10px] text-muted hover:text-text">
                    {item.enabled ? "on" : "off"}
                  </button>
                  <button type="button" aria-label={t("Удалить триггер")} onClick={() => void local.removeTrigger(item.id).then(() => local.triggers().then((r) => setTriggers(r.items ?? [])))} className="shrink-0 text-faint hover:text-bad">
                    <Trash2 size={11} />
                  </button>
                </div>
              ))}
              {triggers.length === 0 && <p className="text-[11.5px] text-faint">{t("Триггеров пока нет.")}</p>}
            </div>
          </Panel>
        </div>
      )}

      {tab === "artifacts" && (
        <div className="grid gap-3 xl:grid-cols-2">
          <Panel title="Опубликовать артефакт">
            <input data-testid="artifact-title" value={artTitle} onChange={(event) => setArtTitle(event.target.value)} placeholder={t("Название")} className={`${INPUT} w-full`} />
            <textarea data-testid="artifact-html" value={artHtml} onChange={(event) => setArtHtml(event.target.value)} rows={5} placeholder={t("HTML-страница или дашборд (необязательно, если есть ссылка)")} className={`${AREA} mt-2 font-mono`} />
            <input data-testid="artifact-url" value={artUrl} onChange={(event) => setArtUrl(event.target.value)} placeholder={t("или адрес страницы http://…")} className={`${INPUT} mt-2 w-full font-mono`} />
            <button
              type="button"
              data-testid="artifact-publish"
              disabled={busy || (!artHtml.trim() && !artUrl.trim())}
              onClick={() =>
                void run(async () => {
                  const answer = await local.publishArtifact({ title: artTitle || "Artifact", html: artHtml, url: artUrl })
                  if (!answer.ok) return answer.error || "error"
                  setArtTitle("")
                  setArtHtml("")
                  setArtUrl("")
                  setArtifacts((await local.artifacts()).items ?? [])
                  return t("Артефакт сохранён")
                })
              }
              className={`${PRIMARY} mt-2`}
            >
              <Plus size={12} /> {t("Опубликовать")}
            </button>
          </Panel>
          <Panel title="Библиотека артефактов">
            <div className="space-y-1.5" data-testid="artifact-list">
              {artifacts.map((item) => (
                <div key={item.id} className="flex items-center gap-2 rounded-lg border border-line bg-white/[0.02] px-2.5 py-2 text-[11.5px]">
                  <span className="min-w-0 flex-1 truncate text-text/85">{item.title}</span>
                  <span className="shrink-0 font-mono text-[10px] text-faint">{new Date(item.createdAt).toLocaleDateString()}</span>
                  <button
                    type="button"
                    className="shrink-0 rounded border border-line px-1.5 py-0.5 text-[10.5px] text-accent hover:border-accent/40"
                    onClick={() =>
                      onOpenPreview(`/local/artifacts/view/${item.id}?token=${encodeURIComponent(document.querySelector('meta[name="studio-token"]')?.getAttribute("content") || "")}`)
                    }
                  >
                    {t("Открыть")}
                  </button>
                  <button type="button" aria-label={t("Удалить артефакт")} onClick={() => void local.removeArtifact(item.id).then(() => local.artifacts().then((r) => setArtifacts(r.items ?? [])))} className="shrink-0 text-faint hover:text-bad">
                    <Trash2 size={11} />
                  </button>
                </div>
              ))}
              {artifacts.length === 0 && <p className="text-[11.5px] text-faint">{t("Артефактов пока нет.")}</p>}
            </div>
          </Panel>
        </div>
      )}

      {tab === "projects" && (
        <div className="grid gap-3 xl:grid-cols-2">
          <Panel title="Профиль проекта">
            <p className="mb-2 font-mono text-[10.5px] text-faint">{cwd || t("Папка проекта не выбрана")}</p>
            <input data-testid="project-name" value={projectName} onChange={(event) => setProjectName(event.target.value)} placeholder={t("Название проекта")} className={`${INPUT} w-full`} />
            <input data-testid="project-setup" value={setupScript} onChange={(event) => setSetupScript(event.target.value)} placeholder={t("Скрипт установки (npm install)")} className={`${INPUT} mt-2 w-full font-mono`} />
            <input data-testid="project-run" value={runScript} onChange={(event) => setRunScript(event.target.value)} placeholder={t("Скрипт запуска (npm run dev)")} className={`${INPUT} mt-2 w-full font-mono`} />
            <input data-testid="project-archive" value={archiveScript} onChange={(event) => setArchiveScript(event.target.value)} placeholder={t("Скрипт архивации")} className={`${INPUT} mt-2 w-full font-mono`} />
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                data-testid="project-save"
                disabled={busy || !cwd}
                onClick={() =>
                  void run(async () => {
                    const answer = await local.saveProject({
                      path: editingPath || cwd,
                      name: projectName || undefined,
                      scripts: { setup: setupScript, run: runScript, archive: archiveScript },
                    })
                    if (!answer.ok) return answer.error || "error"
                    setProfiles(answer.profiles ?? [])
                    setProjectName("")
                    setSetupScript("")
                    setRunScript("")
                    setArchiveScript("")
                    setEditingPath("")
                    return t("Проект сохранён")
                  })
                }
                className={PRIMARY}
              >
                {editingPath ? t("Сохранить изменения") : t("Добавить текущий проект")}
              </button>
              {editingPath && (
                <button type="button" className={BTN} onClick={() => { setEditingPath(""); setProjectName(""); setSetupScript(""); setRunScript(""); setArchiveScript("") }}>
                  {t("Отмена")}
                </button>
              )}
            </div>
          </Panel>
          <Panel title="Мои проекты">
            <div className="space-y-1.5" data-testid="project-list">
              {profiles.map((profile) => (
                <div key={profile.path} className="rounded-lg border border-line bg-white/[0.02] px-2.5 py-2">
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[11.5px] text-text/90">{profile.name}</span>
                    <button
                      type="button"
                      className="shrink-0 rounded border border-line px-1.5 py-0.5 text-[10.5px] text-accent hover:border-accent/40"
                      onClick={() => {
                        studio.setDirectory(profile.path)
                        void studio.bootstrap()
                      }}
                    >
                      {profile.path === cwd ? t("открыт") : t("Открыть")}
                    </button>
                    <button
                      type="button"
                      className="shrink-0 rounded border border-line px-1.5 py-0.5 text-[10.5px] text-muted hover:text-text"
                      onClick={() => {
                        setEditingPath(profile.path)
                        setProjectName(profile.name)
                        setSetupScript(profile.scripts?.setup || "")
                        setRunScript(profile.scripts?.run || "")
                        setArchiveScript(profile.scripts?.archive || "")
                      }}
                    >
                      {t("Изменить")}
                    </button>
                    <button type="button" aria-label={t("Удалить проект")} onClick={() => void local.removeProject(profile.path).then((r) => setProfiles(r.profiles ?? []))} className="shrink-0 text-faint hover:text-bad">
                      <Trash2 size={11} />
                    </button>
                  </div>
                  <div className="mt-1 truncate font-mono text-[10px] text-faint">{profile.path}</div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {(["setup", "run", "archive"] as const).map((key) =>
                      profile.scripts?.[key] ? (
                        <button
                          key={key}
                          type="button"
                          className="rounded border border-line px-1.5 py-0.5 font-mono text-[10px] text-muted hover:border-white/25 hover:text-text"
                          onClick={() =>
                            void run(async () => {
                              const answer = await local.runProject(profile.path, profile.scripts[key] || "")
                              setScriptOutput(`${key}: ${answer.ok ? "ok" : "error"}\n${answer.output || answer.error || ""}`.slice(0, 2000))
                            })
                          }
                        >
                          ▶ {key}
                        </button>
                      ) : null,
                    )}
                  </div>
                </div>
              ))}
              {profiles.length === 0 && <p className="text-[11.5px] text-faint">{t("Добавь проект, чтобы хранить его скрипты и переключаться одним кликом.")}</p>}
            </div>
            {scriptOutput && <pre className="mt-2 max-h-48 overflow-auto rounded-lg border border-line bg-black/40 p-2 font-mono text-[10.5px] text-muted">{scriptOutput}</pre>}
          </Panel>
        </div>
      )}

      {tab === "arena" && (
        <div className="grid gap-3 xl:grid-cols-2">
          <Panel
            title="Личный рейтинг моделей"
            actions={
              <button type="button" className={BUTTON_WITH_ICON} onClick={() => void run(async () => { setArenaRows((await local.arena()).rows ?? []) })}>
                <RefreshCw size={11} /> {t("Обновить")}
              </button>
            }
          >
            <p className="mb-2 text-[11.5px] text-faint">
              {t("Голосуй за победителя в панели мультизапуска (★ на строке готовой модели) — таблица покажет, какая модель чаще выигрывает именно у тебя.")}
            </p>
            <div className="space-y-1.5" data-testid="arena-list">
              {arenaRows.map((row) => (
                <div key={row.key} className="flex items-center gap-2 rounded-lg border border-line bg-white/[0.02] px-2.5 py-2 text-[11.5px]">
                  <span className="min-w-0 flex-1 truncate text-text/85">{row.key}</span>
                  <span className="shrink-0 font-mono text-[10.5px] text-ok">{row.wins}W</span>
                  <span className="shrink-0 font-mono text-[10.5px] text-bad">{row.losses}L</span>
                  <span className="shrink-0 font-mono text-[10.5px] text-faint">{row.runs} запусков</span>
                </div>
              ))}
              {arenaRows.length === 0 && <p className="text-[11.5px] text-faint">{t("Пока никто не побеждал. Запусти мультизапуск и выбери лучшую модель.")}</p>}
            </div>
          </Panel>
          <Panel title="Как проводить арену">
            <ol className="list-decimal space-y-1.5 pl-4 text-[11.5px] leading-relaxed text-muted">
              <li>{t("Открой чат и нажми «Мультизапуск» (в поле ввода или через Ctrl+K).")}</li>
              <li>{t("Выбери 2–3 модели и включи изоляцию: каждая получит свою копию проекта.")}</li>
              <li>{t("Когда прогон закончится, сравни диффы и нажми ★ у победителя — голос уйдёт в рейтинг.")}</li>
            </ol>
          </Panel>
        </div>
      )}

      {tab === "spec" && (
        <div className="grid gap-3 xl:grid-cols-2">
          <Panel title="Спецификация и готовность">
            <textarea data-testid="spec-goal" value={specGoal} onChange={(event) => setSpecGoal(event.target.value)} rows={2} placeholder={t("Цель задачи и критерии готовности")} className={AREA} />
            <div className="mt-2 flex gap-2">
              <input data-testid="spec-item" value={specItem} onChange={(event) => setSpecItem(event.target.value)} placeholder={t("Пункт «готово, когда…»")} className={`${INPUT} min-w-0 flex-1`} />
              <button
                type="button"
                data-testid="spec-add-item"
                disabled={!specItem.trim()}
                className={BUTTON_WITH_ICON}
                onClick={() => {
                  setSpecItems((current) => [...current, { text: specItem.trim(), done: false }])
                  setSpecItem("")
                }}
              >
                <Plus size={11} /> {t("Пункт")}
              </button>
            </div>
            <div className="mt-2 space-y-1" data-testid="spec-items">
              {specItems.map((item, index) => (
                <label key={index} className="flex items-center gap-2 rounded-lg border border-line bg-white/[0.02] px-2.5 py-1.5 text-[11.5px] text-text/85">
                  <input
                    type="checkbox"
                    checked={item.done}
                    onChange={(event) =>
                      setSpecItems((current) => current.map((entry, i) => (i === index ? { ...entry, done: event.target.checked } : entry)))
                    }
                  />
                  <span className="min-w-0 flex-1">{item.text}</span>
                </label>
              ))}
              {specItems.length === 0 && <p className="text-[11.5px] text-faint">{t("Добавь пункты — и отметь выполненные или проверь автоматически.")}</p>}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="spec-save"
                disabled={busy || !cwd}
                className={PRIMARY}
                onClick={() =>
                  void run(async () => {
                    const answer = await local.saveSpec({ cwd, goal: specGoal, items: specItems })
                    setSpec(answer.spec)
                    return t("Спецификация сохранена")
                  })
                }
              >
                {t("Сохранить")}
              </button>
              <button
                type="button"
                data-testid="spec-check"
                disabled={busy || !cwd}
                className={BUTTON_WITH_ICON}
                onClick={() =>
                  void run(async () => {
                    const answer = await local.checkSpec(cwd)
                    if (!answer.ok && answer.error === "no-checks") return t("В проекте нет проверок")
                    return `${answer.check || "check"}: ${answer.ok ? "пройдено" : "ошибка"}${answer.result?.output ? `\n${String(answer.result.output).slice(-600)}` : ""}`
                  })
                }
              >
                <Check size={11} /> {t("Проверить готовность")}
              </button>
              <button
                type="button"
                data-testid="spec-drift"
                disabled={busy || !cwd}
                className={BUTTON_WITH_ICON}
                onClick={() =>
                  void run(async () => {
                    const answer = await local.drift(cwd)
                    setDrift(answer.findings ?? [])
                    return answer.findings?.length ? null : t("Расхождений не найдено")
                  })
                }
              >
                {t("Drift-отчёт")}
              </button>
              <button
                type="button"
                className={BTN}
                disabled={!cwd}
                onClick={() =>
                  onSendToAgent(
                    `Цель: ${specGoal}\nКритерии готовности:\n${specItems.map((item) => `- [${item.done ? "x" : " "}] ${item.text}`).join("\n")}\n\nПроверь код на соответствие спецификации и найди расхождения документации с кодом.`,
                  )
                }
              >
                {t("Агенту")}
              </button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line pt-2">
              <input data-testid="spec-shell-cmd" value={shellCmd} onChange={(event) => setShellCmd(event.target.value)} placeholder="npm test" className={`${INPUT} min-w-0 flex-1 font-mono`} />
              <button
                type="button"
                data-testid="spec-shell-run"
                disabled={busy || !studio.activeID}
                className={BUTTON_WITH_ICON}
                onClick={() =>
                  void run(async () => {
                    const answer = await api.sessionShell(studio.activeID!, shellCmd)
                    const data = (answer as { data?: unknown; output?: unknown } | null)?.data ?? (answer as { output?: unknown } | null)?.output ?? answer
                    setShellOut(typeof data === "string" ? data : JSON.stringify(data).slice(0, 1500))
                    return t("Команда выполнена в shell сессии")
                  })
                }
              >
                {t("В shell сессии")}
              </button>
            </div>
            {shellOut && (
              <pre data-testid="spec-shell-out" className="mt-2 max-h-40 overflow-auto rounded-lg border border-line bg-black/40 p-2 font-mono text-[10.5px] leading-relaxed text-muted">
                {shellOut}
              </pre>
            )}
            {spec?.updatedAt && <p className="mt-2 font-mono text-[10px] text-faint">{t("сохранено")}: {new Date(spec.updatedAt).toLocaleString()}</p>}
          </Panel>
          <Panel title="Расхождения документации и кода">
            <div data-testid="drift-list" className="space-y-1.5 text-[11.5px]">
              {drift.length === 0 ? (
                <p className="text-faint">{t("Запусти Drift-отчёт: проверим версию в README и RELEASE-NOTES.")}</p>
              ) : (
                drift.map((item, index) => (
                  <div key={index} className="rounded-lg border border-line bg-white/[0.02] px-2.5 py-2 text-text/85">
                    <span className="mr-1.5 font-mono text-[9.5px] uppercase text-warn">{item.level}</span>
                    {item.text}
                  </div>
                ))
              )}
            </div>
          </Panel>
        </div>
      )}

      {tab === "issues" && (
        <div className="grid gap-3 xl:grid-cols-2">
          <Panel
            title="Очередь задач из GitHub Issues"
            actions={
              <button
                type="button"
                data-testid="issues-load"
                className={BUTTON_WITH_ICON}
                onClick={() =>
                  void run(async () => {
                    const answer = await local.issues(cwd)
                    if (!answer.ok) {
                      setIssues([])
                      setIssuesError(answer.error || "gh failed")
                      return null
                    }
                    setIssuesError(null)
                    setIssues(answer.issues ?? [])
                    return `Задач: ${answer.issues?.length ?? 0}`
                  })
                }
              >
                <RefreshCw size={11} /> {t("Загрузить")}
              </button>
            }
          >
            {issuesError && <p className="mb-2 text-[11px] text-bad">{issuesError}</p>}
            <div className="space-y-1.5" data-testid="issues-list">
              {issues.map((issue) => (
                <div key={issue.number} className="rounded-lg border border-line bg-white/[0.02] px-2.5 py-2">
                  <div className="flex items-start gap-2 text-[11.5px]">
                    <span className="shrink-0 font-mono text-[10.5px] text-faint">#{issue.number}</span>
                    <span className="min-w-0 flex-1 text-text/85">{issue.title}</span>
                    <button
                      type="button"
                      className="shrink-0 rounded border border-line px-1.5 py-0.5 text-[10.5px] text-accent hover:border-accent/40"
                      onClick={() => onSendToAgent(`Задача #${issue.number}: ${issue.title}\n\n${issue.body || ""}\n\n${issue.url || ""}\n\nИзучи задачу и выполни её.`) }
                    >
                      {t("В работу")}
                    </button>
                    <button
                      type="button"
                      className="shrink-0 rounded border border-line px-1.5 py-0.5 text-[10.5px] text-muted hover:text-text"
                      onClick={() => void run(async () => { await local.addQueue({ prompt: `Задача #${issue.number}: ${issue.title}\n\n${issue.body || ""}`, directory: cwd }); return t("Добавлено в очередь") })}
                    >
                      {t("В очередь")}
                    </button>
                  </div>
                </div>
              ))}
              {issues.length === 0 && !issuesError && <p className="text-[11.5px] text-faint">{t("Нажми «Загрузить», чтобы прочитать открытые задачи репозитория через gh.")}</p>}
            </div>
          </Panel>
          <Panel title="PR-стюард">
            <div className="flex flex-wrap gap-2">
              <input data-testid="pr-number" value={prNumber} onChange={(event) => setPrNumber(event.target.value)} inputMode="numeric" placeholder={t("Номер PR")} className={`${INPUT} w-28`} />
              <button
                type="button"
                data-testid="pr-load"
                className={BUTTON_WITH_ICON}
                onClick={() =>
                  void run(async () => {
                    const answer = await local.prFeedback(cwd, Number(prNumber))
                    if (!answer.ok) return answer.error || "error"
                    setPrItems(answer.items ?? [])
                    setPrTitle(answer.title || "")
                    return `${t("Отзывов")}: ${answer.items?.length ?? 0}`
                  })
                }
              >
                <RefreshCw size={11} /> {t("Отзывы PR")}
              </button>
              <button
                type="button"
                data-testid="pr-rebase"
                className={BUTTON_WITH_ICON}
                onClick={() => void run(async () => { const answer = await local.rebase(cwd); return `${answer.ok ? "rebase ok" : "rebase error"}\n${answer.output || answer.error || ""}`.slice(0, 1200) })}
              >
                {t("Ребейз")}
              </button>
              <button
                type="button"
                data-testid="pr-changelog"
                className={BUTTON_WITH_ICON}
                onClick={() => void run(async () => { const answer = await local.gitChangelog(cwd); if (!answer.ok) return answer.error || "error"; setChangelog(answer.text || ""); return answer.text ? null : t("Нет коммитов") })}
              >
                {t("Changelog")}
              </button>
            </div>
            {prItems.length > 0 && (
              <div className="mt-3 space-y-1.5" data-testid="pr-feedback">
                {prTitle && <div className="text-[11.5px] text-text/85">{prTitle}</div>}
                {prItems.map((item, index) => (
                  <div key={index} className="rounded-lg border border-line bg-white/[0.02] px-2.5 py-2 text-[11.5px]">
                    <div className="font-mono text-[10px] text-faint">
                      {item.kind} · {item.author || "?"} {item.path ? `· ${item.path}:${item.line ?? ""}` : ""}
                    </div>
                    <div className="mt-0.5 text-text/85">{item.body}</div>
                  </div>
                ))}
                <button
                  type="button"
                  className={PRIMARY}
                  onClick={() =>
                    onSendToAgent(
                      `Отзывы к PR #${prNumber}${prTitle ? ` «${prTitle}»` : ""}:\n${prItems
                        .map((item) => `- [${item.kind}${item.path ? ` ${item.path}:${item.line ?? ""}` : ""}] ${item.author || "?"}: ${item.body}`)
                        .join("\n")}\n\nРазбери каждый отзыв и исправь код.`,
                    )
                  }
                >
                  {t("Передать агенту")}
                </button>
              </div>
            )}
            {changelog && (
              <div className="mt-3">
                <pre className="max-h-48 overflow-auto rounded-lg border border-line bg-black/40 p-2 font-mono text-[10.5px] leading-relaxed text-muted" data-testid="changelog-text">{changelog}</pre>
                <button type="button" className={`${BTN} mt-1.5`} onClick={() => onSendToAgent(`Собери релизные заметки по этим изменениям:\n${changelog}`)}>
                  {t("Сделать релизные заметки")}
                </button>
              </div>
            )}
          </Panel>
        </div>
      )}

      {tab === "security" && (
        <div className="grid gap-3 xl:grid-cols-2">
          <Panel title="Секреты OpenCode (значения не показываются)">
            {securityError && <p className="mb-2 text-[11px] text-bad">{securityError}</p>}
            <div className="flex flex-wrap gap-2">
              <input data-testid="secret-name" value={secretName} onChange={(event) => setSecretName(event.target.value)} placeholder="API_KEY" className={`${INPUT} w-40 font-mono`} />
              <input data-testid="secret-value" type="password" value={secretValue} onChange={(event) => setSecretValue(event.target.value)} placeholder={t("значение")} className={`${INPUT} min-w-0 flex-1`} />
              <select data-testid="secret-scope" value={secretScope} onChange={(event) => setSecretScope(event.target.value as "global" | "project")} className={INPUT}>
                <option value="project">project</option>
                <option value="global">global</option>
              </select>
              <button
                type="button"
                data-testid="secret-save"
                disabled={busy || !secretName.trim() || !secretValue}
                onClick={() =>
                  void run(async () => {
                    await api.setSecret(secretName.trim(), secretValue, secretScope)
                    setSecretName("")
                    setSecretValue("")
                    setSecrets((await api.secrets()).data ?? [])
                    return t("Секрет сохранён")
                  })
                }
                className={PRIMARY}
              >
                <Plus size={12} /> {t("Сохранить")}
              </button>
            </div>
            <div className="mt-3 space-y-1.5" data-testid="secret-list">
              {secrets.map((item, index) => {
                const name = String(item.name || "")
                const scope = String(item.scope || "global") as "global" | "project"
                return (
                  <div key={`${name}:${index}`} className="flex items-center gap-2 rounded-lg border border-line bg-white/[0.02] px-2.5 py-1.5 text-[11.5px]">
                    <span className="min-w-0 flex-1 truncate font-mono text-text/85">{name || JSON.stringify(item)}</span>
                    <span className="shrink-0 font-mono text-[10px] text-faint">{scope}</span>
                    <button
                      type="button"
                      aria-label={t("Удалить секрет")}
                      onClick={() => void run(async () => { await api.removeSecret(name, scope); setSecrets((await api.secrets()).data ?? []) })}
                      className="shrink-0 text-faint hover:text-bad"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                )
              })}
              {secrets.length === 0 && !securityError && <p className="text-[11.5px] text-faint">{t("Секретов нет. Агент получит их в окружение команд, а значения останутся скрыты.")}</p>}
            </div>
          </Panel>
          <Panel title="Разрешённые навсегда команды и профиль безопасности">
            <div className="mb-2 flex flex-wrap gap-1.5">
              {(["safe", "normal", "brave"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  data-testid={`safety-${mode}`}
                  onClick={() => {
                    setProfileMode(mode)
                    try {
                      window.localStorage.setItem("ocstudio.safetyProfile", mode)
                    } catch {
                      /* private mode */
                    }
                  }}
                  className={`h-7 rounded-md border px-2 text-[11px] ${
                    profileMode === mode ? "border-accent/45 bg-accent/12 text-accent" : "border-line text-muted hover:text-text"
                  }`}
                >
                  {mode === "safe" ? t("осторожно") : mode === "normal" ? t("обычно") : t("смело")}
                </button>
              ))}
            </div>
            <p className="mb-2 text-[11px] leading-relaxed text-faint">
              {profileMode === "safe"
                ? t("Осторожно: новые команды требуют подтверждения, правки — только после просмотра.")
                : profileMode === "brave"
                  ? t("Смело: частые команды можно разрешать сразу; журнал разрешений всё равно сохраняется.")
                  : t("Обычно: подтверждения по умолчанию, сохранённые правила ниже.")}
            </p>
            <div className="space-y-1.5" data-testid="saved-permissions">
              {perms.map((item) => (
                <div key={item.id} className="flex items-center gap-2 rounded-lg border border-line bg-white/[0.02] px-2.5 py-1.5 text-[11.5px]">
                  <span className="shrink-0 rounded border border-line px-1 font-mono text-[9.5px] uppercase text-faint">{item.action}</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-text/85">{item.resource}</span>
                  <button type="button" aria-label={t("Удалить разрешение")} onClick={() => void run(async () => { await api.removeSavedPermission(item.id); setPerms((await api.savedPermissions()).data ?? []) })} className="shrink-0 text-faint hover:text-bad">
                    <Trash2 size={11} />
                  </button>
                </div>
              ))}
              {perms.length === 0 && <p className="text-[11.5px] text-faint">{t("Сохранённых разрешений нет.")}</p>}
            </div>
            <div className="mt-3 border-t border-line pt-2.5">
              <button
                type="button"
                data-testid="leak-scan"
                className={BUTTON_WITH_ICON}
                disabled={busy || !studio.activeID}
                onClick={() =>
                  void run(async () => {
                    const diffs = studio.diff.length ? studio.diff : (await api.diff(studio.activeID!)).data ?? []
                    const patterns = [/oc_sk_[a-z0-9_]+/gi, /sk-[a-z0-9_-]{12,}/gi, /ghp_[a-z0-9]{20,}/gi, /AKIA[0-9A-Z]{16}/g, /(?:api[_-]?key|token|secret)\s*[:=]\s*["'][^"']{12,}["']/gi]
                    const found: string[] = []
                    for (const diff of diffs) {
                      for (const pattern of patterns) {
                        const matches = diff.patch.match(pattern)
                        if (matches) found.push(`${diff.file}: ${matches.slice(0, 2).join(", ")}`)
                      }
                    }
                    setLeaks(found)
                    return found.length ? null : t("Утечек ключей в диффах не найдено")
                  })
                }
              >
                <Search size={11} /> {t("Проверить диффы на утечки ключей")}
              </button>
              {leaks.length > 0 && (
                <ul className="mt-2 space-y-1 text-[11px] text-bad" data-testid="leak-list">
                  {leaks.map((line, index) => <li key={index}>⚠ {line}</li>)}
                </ul>
              )}
            </div>
          </Panel>
        </div>
      )}

      {tab === "doctor" && (
        <div className="grid gap-3 xl:grid-cols-2">
          <Panel
            title="Доктор"
            actions={
              <>
                <button
                  type="button"
                  data-testid="doctor-check"
                  className={BUTTON_WITH_ICON}
                  onClick={() => void run(async () => { const answer = await local.doctor(); setChecks(answer.checks ?? []); return answer.ok ? t("Всё в порядке") : `${t("Проблем")}: ${answer.checks.filter((c) => !c.ok).length}` })}
                >
                  <Check size={11} /> {t("Проверить")}
                </button>
                <button
                  type="button"
                  data-testid="doctor-warm"
                  className={BUTTON_WITH_ICON}
                  onClick={() => void run(async () => { const answer = await local.warm(); setWarmTimings(answer.timings ?? []); return `Прогрев: ${answer.ms ?? 0} мс` })}
                >
                  <RefreshCw size={11} /> {t("Прогреть")}
                </button>
              </>
            }
          >
            <div className="space-y-1.5" data-testid="doctor-list">
              {checks.map((item) => (
                <div key={item.id} className="flex items-start gap-2 rounded-lg border border-line bg-white/[0.02] px-2.5 py-2 text-[11.5px]">
                  <span className={`mt-0.5 shrink-0 rounded border px-1 font-mono text-[9.5px] ${item.ok ? "border-ok/40 text-ok" : "border-bad/40 text-bad"}`}>{item.ok ? "ok" : "fail"}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-text/85">{item.label}</div>
                    <div className="font-mono text-[10px] text-faint">{item.detail}</div>
                    {!item.ok && item.hint && <div className="text-[10.5px] text-warn/85">{item.hint}</div>}
                  </div>
                </div>
              ))}
              {checks.length === 0 && <p className="text-[11.5px] text-faint">{t("Нажми «Проверить»: сервис, движок, MCP, плагины, голос, поиск, GitHub.")}</p>}
            </div>
            {warmTimings.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1 font-mono text-[10px] text-faint">
                {warmTimings.map((item) => <span key={item.route} className={`rounded border px-1.5 py-0.5 ${item.ok ? "border-line" : "border-bad/40 text-bad"}`}>{item.route} {item.ms}ms</span>)}
              </div>
            )}
          </Panel>
          <Panel title="Конструктор агентов, команд и скиллов">
            <div className="flex flex-wrap gap-2">
              <select data-testid="lib-kind" value={libKind} onChange={(event) => setLibKind(event.target.value)} className={INPUT}>
                <option value="command">{t("команда")}</option>
                <option value="agent">{t("агент")}</option>
                <option value="skill">{t("скилл")}</option>
              </select>
              <input data-testid="lib-name" value={libName} onChange={(event) => setLibName(event.target.value)} placeholder="my-command" className={`${INPUT} w-40 font-mono`} />
              <input data-testid="lib-desc" value={libDesc} onChange={(event) => setLibDesc(event.target.value)} placeholder={t("описание")} className={`${INPUT} min-w-0 flex-1`} />
            </div>
            {libKind === "agent" && <input data-testid="lib-model" value={libModel} onChange={(event) => setLibModel(event.target.value)} placeholder="opencode-go/deepseek-v4.1-flash" className={`${INPUT} mt-2 w-full font-mono`} />}
            <textarea data-testid="lib-text" value={libText} onChange={(event) => setLibText(event.target.value)} rows={3} placeholder={t("Текст инструкции или шаблон команды")} className={`${AREA} mt-2`} />
            <button
              type="button"
              data-testid="lib-save"
              disabled={busy || !cwd || !libName.trim() || !libText.trim()}
              onClick={() =>
                void run(async () => {
                  const answer = await local.saveLibrary({ cwd, kind: libKind, name: libName.trim(), description: libDesc, text: libText, model: libModel })
                  if (!answer.ok) return answer.error || "error"
                  setLibName("")
                  setLibDesc("")
                  setLibText("")
                  setLibModel("")
                  setLibrary((await local.library(cwd)).items ?? [])
                  return `${t("Сохранено")}: ${answer.path}`
                })
              }
              className={`${PRIMARY} mt-2`}
            >
              <Plus size={12} /> {t("Создать")}
            </button>
            <div className="mt-2 flex flex-wrap gap-2 border-t border-line pt-2">
              <input data-testid="skill-url" value={skillUrl} onChange={(event) => setSkillUrl(event.target.value)} placeholder={t("Ссылка на SKILL.md в интернете")} className={`${INPUT} min-w-0 flex-1 font-mono`} />
              <button
                type="button"
                data-testid="skill-import"
                disabled={busy || !cwd || !skillUrl.trim()}
                onClick={() => void run(async () => { const answer = await local.importSkill(cwd, skillUrl); if (!answer.ok) return answer.error || "error"; setSkillUrl(""); setLibrary((await local.library(cwd)).items ?? []); return `${t("Импортирован скилл")}: ${answer.name}` })}
                className={BUTTON_WITH_ICON}
              >
                {t("Импорт")}
              </button>
            </div>
            <div className="mt-2 space-y-1.5" data-testid="library-list">
              {library.map((item) => (
                <div key={`${item.kind}:${item.name}`} className="flex items-center gap-2 rounded-lg border border-line bg-white/[0.02] px-2.5 py-1.5 text-[11.5px]">
                  <span className="shrink-0 rounded border border-line px-1 font-mono text-[9.5px] uppercase text-faint">{item.kind}</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-text/85">{item.name}</span>
                  <span className="hidden shrink-0 truncate font-mono text-[10px] text-faint sm:block">{item.path}</span>
                  <button type="button" aria-label={t("Удалить из библиотеки")} onClick={() => void local.removeLibrary({ cwd, kind: item.kind, name: item.name }).then(() => local.library(cwd).then((r) => setLibrary(r.items ?? [])))} className="shrink-0 text-faint hover:text-bad">
                    <Trash2 size={11} />
                  </button>
                </div>
              ))}
              {library.length === 0 && <p className="text-[11.5px] text-faint">{t("В .opencode пока пусто — создай первую команду, агента или скилл.")}</p>}
            </div>
          </Panel>
          <Panel title="Подключения и плагины">
            <div className="flex flex-wrap gap-2">
              <button type="button" data-testid="credentials-load" className={BUTTON_WITH_ICON} onClick={() => void run(async () => { const answer = await local.credentials(); if (!answer.ok) return answer.error || "error"; setCredentials(answer.credentials ?? []); return `Подключений: ${answer.credentials?.length ?? 0}` })}>
                {t("Подключения")}
              </button>
              <button type="button" data-testid="plugins-check" className={BUTTON_WITH_ICON} onClick={() => void run(async () => { const answer = await local.pluginsCheck(); if (!answer.ok) return answer.error || "error"; return `Проверено плагинов: ${answer.plugins?.length ?? 0}` })}>
                {t("Проверить обновления плагинов")}
              </button>
              <button type="button" data-testid="plugins-update" className={BTN} onClick={() => void run(async () => { const answer = await local.pluginsUpdate(); return answer.ok ? t("Плагины обновлены") : answer.error || "error" })}>
                {t("Обновить плагины")}
              </button>
            </div>
            {credentials.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5" data-testid="credentials-list">
                {credentials.map((item) => (
                  <span key={item.id} className="rounded border border-line px-1.5 py-0.5 font-mono text-[10px] text-muted">
                    {item.integrationID || item.label || item.id}
                  </span>
                ))}
              </div>
            )}
            <p className="mt-2 text-[11px] leading-relaxed text-faint">
              {t("Плагин «studio_ui» уже даёт агенту инструменты: открыть страницу в Предпросмотре, написать в блокнот и задать тебе вопрос карточкой.")}
            </p>
          </Panel>
        </div>
      )}

      {tab === "direct" && (
        <div className="grid gap-3 xl:grid-cols-2">
          <Panel title="Прямой режим: свой агент + ключ OpenCode Go">
            <p className="mb-2 text-[11.5px] leading-relaxed text-faint">
              {t("Студия сама зовёт модели Go по ключу oc_sk_… без сервиса OpenCode. Ключ хранится только на этом компьютере.")}
            </p>
            <div className="flex flex-wrap gap-2">
              <input data-testid="go-key" type="password" value={goKey} onChange={(event) => setGoKey(event.target.value)} placeholder={goStatus?.configured ? `ключ сохранён ••••${goStatus.keyTail}` : "oc_sk_…"} className={`${INPUT} min-w-0 flex-1 font-mono`} />
              <input data-testid="go-model" value={goModel} onChange={(event) => setGoModel(event.target.value)} placeholder="deepseek-v4.1-flash" className={`${INPUT} w-52 font-mono`} />
            </div>
            <input data-testid="go-base" value={goBase} onChange={(event) => setGoBase(event.target.value)} placeholder="https://opencode.ai/inference/go" className={`${INPUT} mt-2 w-full font-mono`} />
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="go-save"
                className={PRIMARY}
                onClick={() =>
                  void run(async () => {
                    const answer = await local.goConfig({ key: goKey || undefined, model: goModel, baseUrl: goBase })
                    if (!answer.ok) return answer.error || "error"
                    setGoStatus({ configured: answer.configured, keyTail: answer.keyTail, baseUrl: answer.baseUrl, model: answer.model })
                    setGoKey("")
                    return t("Настройки сохранены")
                  })
                }
              >
                {t("Сохранить")}
              </button>
              <button
                type="button"
                data-testid="go-usage"
                className={BUTTON_WITH_ICON}
                onClick={() =>
                  void run(async () => {
                    const answer = await local.goUsage()
                    if (!answer.ok) return answer.error || "error"
                    setGoUsage(`5ч ${answer.rolling?.percent ?? 0}% · неделя ${answer.weekly?.percent ?? 0}% · месяц ${answer.monthly?.percent ?? 0}%`)
                  })
                }
              >
                {t("Лимиты Go")}
              </button>
            </div>
            {goUsage && <p className="mt-2 font-mono text-[11px] text-accent" data-testid="go-usage-line">{goUsage}</p>}
            <textarea data-testid="go-prompt" value={goPrompt} onChange={(event) => setGoPrompt(event.target.value)} rows={3} placeholder={t("Задача для прямого режима (инструменты: read_file, write_file, list_files, run_shell)")} className={`${AREA} mt-3`} />
            <button
              type="button"
              data-testid="go-send"
              disabled={busy || !goPrompt.trim()}
              onClick={() =>
                void run(async () => {
                  const answer = await local.goChat({ prompt: goPrompt, cwd })
                  if (!answer.ok) return answer.error || "error"
                  setGoReply(answer.reply || "")
                  setGoSteps((answer.steps ?? []).map((step) => ({ tool: step.tool, result: String(step.result).slice(0, 160) })))
                  return `Шагов: ${answer.steps?.length ?? 0} · токенов: ${answer.tokens ?? 0}`
                })
              }
              className={PRIMARY}
            >
              <Play size={12} /> {t("Отправить")}
            </button>
            {goReply && (
              <div className="mt-3 rounded-lg border border-line bg-white/[0.02] p-2.5" data-testid="go-reply">
                <div className="whitespace-pre-wrap text-[12px] text-text/90">{goReply}</div>
                {goSteps.length > 0 && (
                  <pre className="mt-2 max-h-32 overflow-auto font-mono text-[10px] text-faint">{goSteps.map((s) => `${s.tool}: ${s.result}`).join("\n")}</pre>
                )}
                <button type="button" className={`${BTN} mt-2`} onClick={() => onSendToAgent(goReply)}>
                  {t("В чат")}
                </button>
              </div>
            )}
          </Panel>
          <Panel title="Что умеет прямой режим">
            <ul className="list-disc space-y-1.5 pl-4 text-[11.5px] leading-relaxed text-muted">
              <li>{t("Заголовок x-opencode-session — постоянный id разговора, свой User-Agent, ключ oc_sk_…")}</li>
              <li>{t("Четыре инструмента: читать и писать файлы внутри проекта, смотреть папку, запускать команды")}</li>
              <li>{t("Лимиты и модели — напрямую из /v1/usage и /v1/models Go")}</li>
              <li>{t("Бесплатные модели OpenCode снаружи не работают (403) — нужны Go-модели")}</li>
            </ul>
          </Panel>
        </div>
      )}

      {tab === "network" && (
        <div className="grid gap-3 xl:grid-cols-2">
          <Panel
            title="Мои компьютеры (OpenCode machine)"
            actions={
              <button type="button" data-testid="machines-load" className={BUTTON_WITH_ICON} onClick={() => void run(async () => { try { const answer = await api.machines(); setMachinesError(null); setMachines((answer.data ?? []) as { name?: string; status?: string }[]); return `Компьютеров: ${answer.data?.length ?? 0}` } catch (cause) { setMachinesError(message(cause)); return null } })}>
                <RefreshCw size={11} /> {t("Обновить")}
              </button>
            }
          >
            <div className="flex flex-wrap gap-2">
              <input data-testid="machine-name" value={machineName} onChange={(event) => setMachineName(event.target.value)} placeholder={t("Имя компьютера")} className={`${INPUT} min-w-0 flex-1`} />
              <button
                type="button"
                data-testid="machine-add"
                className={PRIMARY}
                disabled={busy || !machineName.trim()}
                onClick={() =>
                  void run(async () => {
                    try {
                      await api.addMachine(machineName.trim())
                      setMachineName("")
                      setMachines(((await api.machines()).data ?? []) as { name?: string; status?: string }[])
                      return t("Приглашение создано")
                    } catch (cause) {
                      setMachinesError(message(cause))
                      return null
                    }
                  })
                }
              >
                <Plus size={12} /> {t("Добавить")}
              </button>
            </div>
            {machinesError && <p className="mt-2 text-[11px] text-bad">{machinesError}</p>}
            <div className="mt-3 space-y-1.5" data-testid="machines-list">
              {machines.map((item, index) => (
                <div key={index} className="flex items-center gap-2 rounded-lg border border-line bg-white/[0.02] px-2.5 py-1.5 text-[11.5px]">
                  <span className="min-w-0 flex-1 truncate text-text/85">{item.name || JSON.stringify(item)}</span>
                  <span className="shrink-0 font-mono text-[10px] text-faint">{item.status || ""}</span>
                  {item.name && <button type="button" aria-label={t("Удалить компьютер")} onClick={() => void run(async () => { await api.removeMachine(item.name!); setMachines(((await api.machines()).data ?? []) as { name?: string; status?: string }[]) })} className="shrink-0 text-faint hover:text-bad"><Trash2 size={11} /></button>}
                </div>
              ))}
              {machines.length === 0 && <p className="text-[11.5px] text-faint">{t("Свяжи домашний ПК и ноутбук: список и приглашения берутся у OpenCode machine (экспериментальный флаг сервера).")}</p>}
            </div>
          </Panel>
          <Panel title="Синхронизация состояния Студии">
            <p className="mb-2 text-[11.5px] leading-relaxed text-faint">
              {t("Закрепы, скрытые сессии, доска, заметки и черновики переносятся одним файлом: сохрани здесь и загрузи на другом компьютере.")}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="sync-export"
                className={BUTTON_WITH_ICON}
                onClick={() => {
                  const dump: Record<string, string> = {}
                  try {
                    for (let i = 0; i < window.localStorage.length; i += 1) {
                      const key = window.localStorage.key(i)
                      if (key && key.startsWith("ocstudio.")) dump[key] = window.localStorage.getItem(key) ?? ""
                    }
                  } catch {
                    /* private mode */
                  }
                  const blob = new Blob([JSON.stringify({ app: "opencode-studio", version: 1, keys: dump }, null, 2)], { type: "application/json" })
                  const href = URL.createObjectURL(blob)
                  const link = document.createElement("a")
                  link.href = href
                  link.download = "opencode-studio-state.json"
                  link.click()
                  window.setTimeout(() => URL.revokeObjectURL(href), 1000)
                  setNote(t("Состояние сохранено в файл"))
                }}
              >
                {t("Сохранить состояние")}
              </button>
              <label className={`${BTN} inline-flex cursor-pointer items-center`}>
                {t("Загрузить состояние")}
                <input
                  type="file"
                  accept="application/json"
                  data-testid="sync-import"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    if (!file) return
                    void file.text().then((text) => {
                      try {
                        const parsed = JSON.parse(text) as { keys?: Record<string, string> }
                        for (const [key, value] of Object.entries(parsed.keys ?? {})) {
                          if (key.startsWith("ocstudio.") && typeof value === "string") window.localStorage.setItem(key, value)
                        }
                        setNote(t("Состояние загружено — перезагрузи окно"))
                      } catch {
                        setError(t("Не удалось прочитать файл состояния"))
                      }
                    })
                  }}
                />
              </label>
            </div>
            <div className="mt-3 border-t border-line pt-2.5">
              <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-faint">{t("Импорт чата из файла экспорта")}</div>
              <input
                type="file"
                accept="application/json,.json"
                data-testid="chat-import"
                className="mt-1.5 block w-full text-[11px] text-muted"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (!file) return
                  void file.text().then((text) => {
                    let parsed: { info?: unknown; messages?: unknown; data?: { info?: unknown; messages?: unknown } } | null = null
                    try {
                      parsed = JSON.parse(text)
                    } catch {
                      parsed = null
                    }
                    const info = parsed?.info ?? parsed?.data?.info
                    const messages = parsed?.messages ?? parsed?.data?.messages
                    if (!info || !Array.isArray(messages)) {
                      setError(t("В файле нет info и messages — это не экспорт чата OpenCode"))
                      return
                    }
                    void run(async () => {
                      await api.importSession({ info, messages })
                      await studio.refreshSessions()
                      return t("Чат импортирован")
                    })
                  })
                }}
              />
            </div>
          </Panel>
        </div>
      )}

      {tab === "acp" && (
        <div className="grid gap-3 xl:grid-cols-2">
          <Panel title="ACP-центр агентов">
            <p className="mb-2 text-[11.5px] leading-relaxed text-faint">
              {t("Один интерфейс для разных CLI-агентов через Agent Client Protocol: OpenCode, Codex, Claude Agent и другие адаптеры.")}
            </p>
            <div className="space-y-1.5" data-testid="acp-agents">
              {acpAgents.map((agent) => (
                <div key={agent.id} className="flex items-center gap-2 rounded-lg border border-line bg-white/[0.02] px-2.5 py-2 text-[11.5px]">
                  <span className="min-w-0 flex-1 truncate text-text/85">{agent.label}</span>
                  <span className={`shrink-0 font-mono text-[10px] ${agent.installed ? "text-ok" : "text-faint"}`}>{agent.installed ? "installed" : "not found"}</span>
                  <button
                    type="button"
                    disabled={busy || !agent.installed}
                    className="shrink-0 rounded border border-line px-1.5 py-0.5 text-[10.5px] text-accent hover:border-accent/40 disabled:opacity-40"
                    onClick={() =>
                      void run(async () => {
                        const answer = await local.acpStart({ command: agent.command, args: agent.args, cwd })
                        if (!answer.ok) return answer.error || "error"
                        setAcpSession(answer.id || null)
                        setAcpAnswer("")
                        return `ACP сессия ${answer.sessionId} запущена`
                      })
                    }
                  >
                    {t("Запустить")}
                  </button>
                </div>
              ))}
              {acpAgents.length === 0 && <p className="text-[11.5px] text-faint">{t("Агенты не найдены.")}</p>}
            </div>
            <div className="mt-2 flex gap-2 border-t border-line pt-2">
              <input data-testid="acp-custom" value={acpCustom} onChange={(event) => setAcpCustom(event.target.value)} placeholder={t("Своя команда ACP (необязательно)")} className={`${INPUT} min-w-0 flex-1 font-mono`} />
              <button
                type="button"
                className={BTN}
                disabled={busy || !acpCustom.trim()}
                onClick={() => void run(async () => { const answer = await local.acpStart({ command: acpCustom.trim(), cwd }); if (!answer.ok) return answer.error || "error"; setAcpSession(answer.id || null); return `ACP ${answer.sessionId}` })}
              >
                {t("Запустить команду")}
              </button>
            </div>
          </Panel>
          <Panel title="Диалог с ACP-агентом">
            {acpSession ? (
              <>
                <div className="mb-2 font-mono text-[10.5px] text-faint">{acpSession}</div>
                <textarea data-testid="acp-prompt" value={acpPrompt} onChange={(event) => setAcpPrompt(event.target.value)} rows={3} placeholder={t("Сообщение агенту")} className={AREA} />
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    data-testid="acp-send"
                    className={PRIMARY}
                    disabled={busy || !acpPrompt.trim()}
                    onClick={() =>
                      void run(async () => {
                        const answer = await local.acpPrompt({ id: acpSession, text: acpPrompt })
                        if (!answer.ok) return answer.error || "error"
                        setAcpAnswer(answer.text || "(пустой ответ)")
                        setAcpPrompt("")
                        return answer.stopReason ? `stopReason: ${answer.stopReason}` : null
                      })
                    }
                  >
                    <Play size={12} /> {t("Отправить")}
                  </button>
                  <button type="button" className={BTN} onClick={() => void local.acpStop(acpSession).then(() => { setAcpSession(null); setAcpAnswer("") })}>
                    {t("Остановить")}
                  </button>
                </div>
                {acpAnswer && <pre className="mt-3 whitespace-pre-wrap rounded-lg border border-line bg-black/30 p-2.5 text-[12px] text-text/90" data-testid="acp-answer">{acpAnswer}</pre>}
              </>
            ) : (
              <p className="text-[11.5px] text-faint">{t("Запусти агента слева — здесь появится диалог.")}</p>
            )}
          </Panel>
        </div>
      )}
    </div>
  )
}

const BUTTON_WITH_ICON = `${BTN} inline-flex items-center gap-1.5`
