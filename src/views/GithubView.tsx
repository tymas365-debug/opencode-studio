import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react"
import {
  Activity,
  CircleAlert,
  CircleCheck,
  CircleDot,
  Download,
  ExternalLink,
  Eye,
  GitFork,
  GitPullRequest,
  Loader2,
  Play,
  RefreshCw,
  Send,
  Sparkles,
  Star,
  Terminal,
  GitBranch,
} from "lucide-react"
import type { Studio } from "../hooks/useStudio"
import {
  local,
  type CheckResult,
  type CheckScript,
  type GitChanges,
  type GithubCheck,
  type GithubOverview,
  type GithubPull,
  type GithubStatus,
} from "../lib/local"
import { relativeTime } from "../lib/format"
import { t } from "../lib/i18n"
import { ProjectBrowser } from "../components/ProjectBrowser"
import { ConfirmDialog } from "../components/ConfirmDialog"


type Tone = "ok" | "bad" | "warn" | "muted"

function conclusion(check: GithubCheck): string {
  return String(check.conclusion || check.state || check.status || "").toLowerCase()
}

function toneOf(check: GithubCheck): Tone {
  const value = conclusion(check)
  if (["success", "passed", "pass", "completed"].includes(value)) return "ok"
  if (["failure", "timed_out", "cancelled", "action_required", "error", "startup_failure"].includes(value)) return "bad"
  if (["pending", "queued", "in_progress", "waiting", "expected", "requested"].includes(value)) return "warn"
  return "muted"
}

function checkSummary(pull: GithubPull) {
  const checks = pull.statusCheckRollup ?? []
  let ok = 0
  let bad = 0
  let pending = 0
  for (const check of checks) {
    const tone = toneOf(check)
    if (tone === "ok") ok += 1
    else if (tone === "bad") bad += 1
    else if (tone === "warn") pending += 1
  }
  return { ok, bad, pending, total: checks.length }
}

function checkLabel(check: GithubCheck): string {
  return check.name || check.context || t("проверка")
}

const PR_SPLIT_KEY = "ocstudio.githubPrSplit"
const PR_HEIGHT_KEY = "ocstudio.githubPrHeight"
const PR_SPLIT_DEFAULT = 50
const PR_SPLIT_MIN = 28
const PR_SPLIT_MAX = 72
const PR_HEIGHT_DEFAULT = 420
const PR_HEIGHT_MIN = 220

function clampPrSplit(value: number): number {
  if (!Number.isFinite(value)) return PR_SPLIT_DEFAULT
  return Math.min(PR_SPLIT_MAX, Math.max(PR_SPLIT_MIN, Math.round(value)))
}

function clampPrHeight(value: number): number {
  if (typeof window === "undefined") return Math.round(value)
  const maximum = Math.max(PR_HEIGHT_MIN, Math.min(1200, window.innerHeight - 160))
  return Math.round(Math.min(maximum, Math.max(PR_HEIGHT_MIN, value)))
}

function readStoredNumber(key: string): number | null {
  try {
    const value = Number(window.localStorage.getItem(key))
    if (Number.isFinite(value) && value > 0) return value
  } catch {
    /* private mode */
  }
  return null
}

function storeNumber(key: string, value: number) {
  try {
    window.localStorage.setItem(key, String(value))
  } catch {
    /* private mode */
  }
}

function Stat({ icon: Icon, label, value }: { icon: typeof Star; label: string; value: number | string }) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-white/[0.03] px-3 py-2">
      <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-faint">
        <Icon size={11} className="shrink-0" />
        <span className="truncate">{label}</span>
      </div>
      <div className="mt-1 font-display text-[18px] font-semibold tracking-tight text-text">{value}</div>
    </div>
  )
}

export function GithubView({ studio, onSendToAgent }: { studio: Studio; onSendToAgent: (text: string) => void }) {
  const [cwd, setCwd] = useState(() => {
    try {
      const saved = window.localStorage.getItem("ocstudio.githubCwd")
      if (saved) return saved
    } catch {
      /* private mode */
    }
    return studio.activeSession?.location?.directory || studio.directory
  })
  const [path, setPath] = useState(cwd)
  const [status, setStatus] = useState<GithubStatus | null>(null)
  const [pulls, setPulls] = useState<GithubPull[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState<number | null>(null)
  const [title, setTitle] = useState("")
  const [body, setBody] = useState("")
  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState<{ ok: boolean; url?: string | null; error?: string } | null>(null)
  const [changes, setChanges] = useState<GitChanges | null>(null)
  const [message, setMessage] = useState("")
  const [gitBusy, setGitBusy] = useState(false)
  const [gitNote, setGitNote] = useState<string | null>(null)
  const [draftBusy, setDraftBusy] = useState<string | null>(null)
  const [shipBusy, setShipBusy] = useState(false)
  const [shipNote, setShipNote] = useState<string | null>(null)
  const [shipWatching, setShipWatching] = useState<number | null>(null)
  const [confirmMerge, setConfirmMerge] = useState<number | null>(null)
  const sentFailures = useRef("")
  const [checks, setChecks] = useState<CheckScript[]>([])
  const [repos, setRepos] = useState<string[]>([])
  const [overview, setOverview] = useState<GithubOverview | null>(null)
  const [overviewLoading, setOverviewLoading] = useState(false)
  const [running, setRunning] = useState<string | null>(null)
  const [prSplit, setPrSplit] = useState(() => clampPrSplit(readStoredNumber(PR_SPLIT_KEY) ?? PR_SPLIT_DEFAULT))
  const prSplitRef = useRef(prSplit)
  prSplitRef.current = prSplit
  const [prHeight, setPrHeight] = useState(() => clampPrHeight(readStoredNumber(PR_HEIGHT_KEY) ?? PR_HEIGHT_DEFAULT))
  const prHeightRef = useRef(prHeight)
  prHeightRef.current = prHeight
  const prBox = useRef<HTMLDivElement>(null)
  const prWidthDrag = useRef<{ pointerId: number; startX: number; startWidth: number; totalWidth: number } | null>(null)
  const prHeightDrag = useRef<{ pointerId: number; startY: number; startHeight: number } | null>(null)
  const [resizingPr, setResizingPr] = useState<"width" | "height" | null>(null)

  useEffect(() => {
    const onResize = () => setPrHeight((current) => clampPrHeight(current))
    window.addEventListener("resize", onResize)
    return () => {
      window.removeEventListener("resize", onResize)
      document.body.style.cursor = ""
      document.body.style.userSelect = ""
    }
  }, [])

  const startPrWidth = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const container = prBox.current
    if (!container) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const list = container.firstElementChild as HTMLElement | null
    prWidthDrag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: list?.getBoundingClientRect().width ?? 0,
      totalWidth: container.getBoundingClientRect().width,
    }
    setResizingPr("width")
    document.body.style.cursor = "col-resize"
    document.body.style.userSelect = "none"
  }

  const movePrWidth = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = prWidthDrag.current
    if (!drag || drag.pointerId !== event.pointerId || drag.totalWidth <= 0) return
    const next = clampPrSplit(((drag.startWidth + (event.clientX - drag.startX)) / drag.totalWidth) * 100)
    prSplitRef.current = next
    setPrSplit(next)
  }

  const endPrWidth = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = prWidthDrag.current
    if (!drag || drag.pointerId !== event.pointerId) return
    prWidthDrag.current = null
    setResizingPr(null)
    document.body.style.cursor = ""
    document.body.style.userSelect = ""
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      /* capture already released */
    }
    storeNumber(PR_SPLIT_KEY, prSplitRef.current)
  }

  const widthByKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
    event.preventDefault()
    const step = event.shiftKey ? 10 : 4
    const next = clampPrSplit(prSplitRef.current + (event.key === "ArrowRight" ? step : -step))
    prSplitRef.current = next
    setPrSplit(next)
    storeNumber(PR_SPLIT_KEY, next)
  }

  const resetPrSplit = () => {
    prSplitRef.current = PR_SPLIT_DEFAULT
    setPrSplit(PR_SPLIT_DEFAULT)
    storeNumber(PR_SPLIT_KEY, PR_SPLIT_DEFAULT)
  }

  const startPrHeight = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    prHeightDrag.current = { pointerId: event.pointerId, startY: event.clientY, startHeight: prHeightRef.current }
    setResizingPr("height")
    document.body.style.cursor = "row-resize"
    document.body.style.userSelect = "none"
  }

  const movePrHeight = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = prHeightDrag.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const next = clampPrHeight(drag.startHeight + (event.clientY - drag.startY))
    prHeightRef.current = next
    setPrHeight(next)
  }

  const endPrHeight = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = prHeightDrag.current
    if (!drag || drag.pointerId !== event.pointerId) return
    prHeightDrag.current = null
    setResizingPr(null)
    document.body.style.cursor = ""
    document.body.style.userSelect = ""
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      /* capture already released */
    }
    storeNumber(PR_HEIGHT_KEY, prHeightRef.current)
  }

  const heightByKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return
    event.preventDefault()
    const step = event.shiftKey ? 64 : 24
    const next = clampPrHeight(prHeightRef.current + (event.key === "ArrowDown" ? step : -step))
    prHeightRef.current = next
    setPrHeight(next)
    storeNumber(PR_HEIGHT_KEY, next)
  }

  const resetPrHeight = () => {
    const next = clampPrHeight(PR_HEIGHT_DEFAULT)
    prHeightRef.current = next
    setPrHeight(next)
    storeNumber(PR_HEIGHT_KEY, next)
  }
  const [checkResult, setCheckResult] = useState<{ name: string; result: CheckResult } | null>(null)

  const load = useCallback(async () => {
    if (!cwd) return
    setLoading(true)
    setError(null)
    setOverview(null)
    try {
      const next = await local.githubStatus(cwd)
      setStatus(next)
      // A plain folder such as the home directory has no repository. Look for
      // repositories nearby; a single match is opened automatically so the
      // screen never looks empty just because of the default folder.
      let nearby: string[] = []
      if (!next.repo) {
        nearby = await local
          .gitRepos(cwd)
          .then((result) => result.repos ?? [])
          .catch(() => [])
        if (nearby.length === 1 && nearby[0] !== cwd) {
          const target = nearby[0]
          setRepos([])
          setPath(target)
          setCwd(target)
          try {
            window.localStorage.setItem("ocstudio.githubCwd", target)
          } catch {
            /* private mode */
          }
          return
        }
      }
      setRepos(nearby)
      // Both blocks work without gh: plain git and npm in the folder.
      setChanges(await local.gitChanges(cwd).catch(() => null))
      const found = await local.checks(cwd).catch(() => null)
      setChecks(found?.checks ?? [])
      if (next.installed && next.authenticated && next.repo) {
        setOverviewLoading(true)
        void local
          .githubOverview(cwd)
          .then((value) => setOverview(value))
          .catch((cause) => setOverview({ ok: false, error: cause instanceof Error ? cause.message : "overview-failed" }))
          .finally(() => setOverviewLoading(false))
        const list = await local.githubPulls(cwd)
        setPulls(list.pulls ?? [])
        if (!list.ok && list.error) setError(list.error)
      } else {
        setPulls([])
        setOverviewLoading(false)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("GitHub не ответил"))
      setStatus(null)
    } finally {
      setLoading(false)
    }
  }, [cwd])

  useEffect(() => {
    void load()
  }, [load])

  // No saved choice: follow the session the person is actually working in.
  useEffect(() => {
    try {
      if (window.localStorage.getItem("ocstudio.githubCwd")) return
    } catch {
      return
    }
    const next = studio.activeSession?.location?.directory || studio.directory
    if (next) {
      setPath(next)
      setCwd(next)
    }
  }, [studio.activeSession?.location?.directory, studio.directory])

  const chooseRepo = (next: string) => {
    setPath(next)
    setCwd(next)
    try {
      window.localStorage.setItem("ocstudio.githubCwd", next)
    } catch {
      /* private mode */
    }
  }

  const applyPath = () => {
    const next = path.trim()
    if (!next) return
    chooseRepo(next)
  }

  const current = useMemo(() => pulls.find((pull) => pull.number === selected) ?? pulls[0] ?? null, [pulls, selected])

  const failing = (current?.statusCheckRollup ?? []).filter((check) => toneOf(check) === "bad")

  const sendChecks = () => {
    if (!current) return
    const lines = (current.statusCheckRollup ?? []).map(
      (check) => `- ${checkLabel(check)}: ${conclusion(check) || "unknown"}${check.detailsUrl || check.targetUrl ? ` (${check.detailsUrl || check.targetUrl})` : ""}`,
    )
    onSendToAgent(
      [
        `Проверки PR #${current.number} «${current.title}»:`,
        ...lines,
        "",
        failing.length
          ? "Упавшие проверки выше. Посмотри причину и исправь."
          : "Проверки не проходят. Посмотри причину и исправь.",
      ].join("\n"),
    )
  }

  const create = async () => {
    if (!cwd || !title.trim()) return
    setCreating(true)
    setCreated(null)
    try {
      const result = await local.githubCreate({ cwd, title: title.trim(), body })
      setCreated(result)
      if (result.ok) {
        setTitle("")
        setBody("")
        void load()
      }
    } catch (cause) {
      setCreated({ ok: false, error: cause instanceof Error ? cause.message : t("PR не создался") })
    } finally {
      setCreating(false)
    }
  }

  // While a PR is being watched, refresh its checks now and then.
  useEffect(() => {
    if (!shipWatching) return
    const timer = window.setInterval(() => void load(), 15_000)
    return () => window.clearInterval(timer)
  }, [shipWatching, load])

  // Failing checks are sent to the agent once per distinct failure set.
  useEffect(() => {
    if (!shipWatching) return
    const pr = pulls.find((item) => item.number === shipWatching)
    if (!pr) return
    const checks = pr.statusCheckRollup ?? []
    const bad = checks.filter((check) => toneOf(check) === "bad")
    const pending = checks.filter((check) => toneOf(check) === "warn")
    if (bad.length > 0) {
      const signature = `${pr.number}:${bad.map((check) => `${checkLabel(check)}:${conclusion(check)}`).join(",")}`
      if (sentFailures.current !== signature) {
        sentFailures.current = signature
        const lines = checks.map((check) => `- ${checkLabel(check)}: ${conclusion(check) || "unknown"}`).join("\n")
        onSendToAgent(
          [`Проверки PR #${pr.number} <${pr.title}> упали:`, lines, "", "Посмотри, что сломалось, и исправь."].join("\n"),
        )
        setShipNote(
          t("Проверки PR #{n} упали — отправил агенту. Исправь и нажми «Проверить» ещё раз.", { n: pr.number }),
        )
      }
    } else if (pending.length === 0 && checks.length > 0) {
      setShipNote(t("Проверки PR #{n} зелёные — можно мержить.", { n: pr.number }))
    }
  }, [pulls, shipWatching, onSendToAgent])

  const shipIt = async () => {
    if (!cwd) return
    setShipBusy(true)
    setShipNote(null)
    try {
      const parts: string[] = []
      const changesNow = await local.gitChanges(cwd).catch(() => null)
      if (changesNow?.ok && !changesNow.clean) {
        let commitMessage = message.trim()
        if (!commitMessage) {
          const draft = await local.gitDraft(cwd, "commit")
          commitMessage = draft.message || "Обновление проекта"
        }
        const commit = await local.gitCommit(cwd, commitMessage)
        if (!commit.ok) {
          setShipNote(commit.output || t("коммит не прошёл"))
          return
        }
        setMessage("")
        parts.push(t("изменения сохранены в коммит"))
      }
      const push = await local.gitPush(cwd)
      if (!push.ok) {
        setShipNote(push.output || t("push не прошёл"))
        return
      }
      parts.push(t("ветка отправлена"))
      const branch = changesNow?.branch || status?.branch || ""
      const list = await local.githubPulls(cwd)
      let pr = (list.pulls ?? []).find((item) => item.headRefName === branch && item.state === "OPEN")
      if (!pr) {
        const draft = await local.gitDraft(cwd, "pr")
        const created = await local.githubCreate({
          cwd,
          title: draft.title || branch || "Изменения",
          body: draft.body || "",
          base: status?.repo?.defaultBranchRef?.name,
        })
        if (!created.ok) {
          setShipNote(created.error || t("PR не создан"))
          return
        }
        parts.push(t("PR создан"))
        const again = await local.githubPulls(cwd)
        pr = (again.pulls ?? []).find((item) => item.headRefName === branch && item.state === "OPEN")
      } else {
        parts.push(t("PR уже есть"))
      }
      if (pr) {
        setSelected(pr.number)
        setShipWatching(pr.number)
        parts.push(t("слежу за проверками"))
      }
      setShipNote(parts.join(" · "))
      await load()
    } catch (cause) {
      setShipNote(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setShipBusy(false)
    }
  }

  const mergePull = async (number: number) => {
    setConfirmMerge(null)
    try {
      const result = await local.githubMerge(cwd, number, "merge")
      setShipNote(result.ok ? t("PR #{n} смержен", { n: number }) : result.error || t("Не удалось смержить PR"))
      if (result.ok) setShipWatching(null)
      await load()
    } catch (cause) {
      setShipNote(cause instanceof Error ? cause.message : String(cause))
    }
  }

  const repo = status?.repo
  const authMissing = status && status.installed && !status.authenticated
  const ghMissing = status && !status.installed
  const releaseDownloads = overview?.release
    ? overview.release.downloads.reduce((total, asset) => total + asset.count, 0)
    : null

  return (
    <div tabIndex={0} className="scroll-area min-h-0 flex-1 overflow-y-auto px-6 pb-6 outline-none xl:px-8">
      <section className="glass rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="eyebrow flex items-center gap-2">
              <GitPullRequest size={12} />
              {t("github")}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="truncate text-[13px] text-text">
                {repo ? repo.nameWithOwner : status ? t("репозиторий не найден") : t("проверяю…")}
              </span>
              {status?.branch && (
                <span className="flex items-center gap-1 font-mono text-[11px] text-faint">
                  <GitBranch size={10} />
                  {status.branch}
                </span>
              )}
              {status && (status.dirty ?? 0) > 0 && (
                <span className="rounded-md border border-warn/30 bg-warn/10 px-1.5 py-0.5 font-mono text-[10px] text-warn">
                  {status.dirty} {t("изменений")}
                </span>
              )}
              {status?.login && (
                <span className="font-mono text-[10.5px] text-faint">gh · {status.login}</span>
              )}
            </div>
            {status?.cwd && <div className="mt-1 truncate font-mono text-[10.5px] text-faint">{status.cwd}</div>}
            <div className="mt-2 flex items-center gap-2">
              <input
                value={path}
                onChange={(event) => setPath(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault()
                    applyPath()
                  }
                }}
                placeholder="C:\\путь\\к\\репозиторию"
                aria-label={t("Папка репозитория")}
                spellCheck={false}
                className="h-7 min-w-0 flex-1 rounded-lg border border-line-field bg-black/20 px-2 font-mono text-[10.5px] text-text outline-none transition-colors placeholder:text-faint focus:border-accent/60"
              />
              <button
                type="button"
                onClick={applyPath}
                className="h-7 shrink-0 rounded-lg border border-line px-2 text-[10.5px] text-muted transition-colors hover:text-text"
              >
                {t("Проверить")}
              </button>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {status?.authenticated && repo && (
              <button
                type="button"
                onClick={() => void shipIt()}
                disabled={shipBusy}
                title={t("Сохранить изменения, отправить ветку, создать PR и следить за проверками")}
                className="flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-[11.5px] font-medium text-on-accent transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {shipBusy ? <Loader2 size={11} className="animate-spin" /> : <GitPullRequest size={11} />}
                {t("Довести до PR")}
              </button>
            )}
            {repo?.url && (
              <button
                type="button"
                onClick={() => window.open(repo.url, "_blank")}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white/[0.04] px-3 text-[11.5px] text-muted transition-colors hover:text-text"
              >
                <ExternalLink size={11} />
                {t("открыть")}
              </button>
            )}
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              className="flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white/[0.04] px-3 text-[11.5px] text-muted transition-colors hover:text-text disabled:opacity-50"
            >
              <RefreshCw size={11} className={loading ? "animate-spin" : ""} />
              {t("Обновить")}
            </button>
          </div>
        </div>

        {!cwd && (
          <div className="mt-4 rounded-xl border border-line bg-white/[0.03] p-4">
            <p className="text-[12.5px] text-text">{t("Рабочая папка не выбрана")}</p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-faint">
              {t("GitHub смотрит на папку новых сессий. Выбери её в настройках — и статус появится здесь.")}
            </p>
          </div>
        )}
        {ghMissing && (
          <div className="mt-4 rounded-xl border border-bad/30 bg-bad/[0.06] p-3">
            <div className="text-[12px] text-bad">{t("gh не найден. Без него GitHub в студии не работает.")}</div>
            <ol className="mt-2 space-y-1.5 text-[11.5px] leading-relaxed text-faint">
              <li className="flex items-center gap-2">
                <span className="font-mono text-[10.5px] text-muted">1</span>
                <code className="rounded-md border border-line bg-black/30 px-2 py-1 font-mono text-[11px] text-text/85">winget install GitHub.cli</code>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard?.writeText("winget install GitHub.cli")}
                  className="rounded-md border border-line px-2 py-1 font-mono text-[10.5px] text-faint transition-colors hover:text-text"
                >
                  {t("копировать")}
                </button>
              </li>
              <li className="flex items-center gap-2">
                <span className="font-mono text-[10.5px] text-muted">2</span>
                <span>{t("Перезапусти студию, чтобы gh попал в PATH.")}</span>
              </li>
              <li className="flex items-center gap-2">
                <span className="font-mono text-[10.5px] text-muted">3</span>
                <span>{t("Войди в аккаунт командой")} <code className="font-mono text-[11px] text-text/85">gh auth login</code>.</span>
              </li>
            </ol>
            <a
              href="https://cli.github.com"
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-block text-[11.5px] text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
            >
              {t("Скачать GitHub CLI")}
            </a>
          </div>
        )}

        {status && !repo && !ghMissing && !authMissing && (
          <div className="mt-4 rounded-xl border border-warn/30 bg-warn/[0.06] p-3">
            <div className="text-[12px] text-warn">{t("В этой папке нет git-репозитория")}</div>
            <p className="mt-1 text-[11.5px] leading-relaxed text-faint">
              {t("GitHub смотрит на папку {cwd}. Укажи папку проекта с репозиторием — или выбери из найденных рядом.", {
                cwd: status.cwd || cwd,
              })}
            </p>
            {repos.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {repos.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => chooseRepo(item)}
                    className="max-w-full truncate rounded-lg border border-line bg-white/[0.04] px-2.5 py-1 font-mono text-[10.5px] text-muted transition-colors hover:border-white/25 hover:text-text"
                    title={item}
                  >
                    {item}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {authMissing && (
          <div className="mt-4 rounded-xl border border-warn/30 bg-warn/[0.06] p-3">
            <div className="text-[12px] text-warn">{t(" gh установлен, но не авторизован. ")}</div>
            <div className="mt-1 flex items-center gap-2">
              <code className="rounded-md border border-line bg-black/30 px-2 py-1 font-mono text-[11px] text-text/85">gh auth login</code>
              <button
                type="button"
                onClick={() => void navigator.clipboard?.writeText("gh auth login")}
                className="rounded-md border border-line px-2 py-1 font-mono text-[10.5px] text-faint transition-colors hover:text-text"
              >
                {t("копировать")}
              </button>
            </div>
            {status?.error && (
              <details className="mt-2">
                <summary className="cursor-pointer font-mono text-[10.5px] text-faint">{t("что ответил gh")}</summary>
                <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap font-mono text-[10px] text-faint">{status.error}</pre>
              </details>
            )}
          </div>
        )}

        {changes?.ok && (!changes.clean || (changes.ahead ?? 0) > 0) && (
          <div className="mt-4 rounded-xl border border-line bg-white/[0.02] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="eyebrow">{t("изменения в проекте")}</span>
              <span className="font-mono text-[10.5px] text-faint">
                {changes.branch}
                {changes.upstream ? ` → ${changes.upstream}` : ` · ${t("ветка без upstream")}`}
                {(changes.ahead ?? 0) > 0 ? ` · ${t("впереди {n}", { n: changes.ahead ?? 0 })}` : ""}
              </span>
            </div>

            <details className="mt-2">
              <summary className="cursor-pointer font-mono text-[10.5px] text-faint">
                {changes.files?.length ? `${t("файлов")}: ${changes.files.length}` : t("рабочая копия чистая")}
              </summary>
              <ul className="mt-1 max-h-32 overflow-auto">
                {(changes.files ?? []).map((file) => (
                  <li key={file.path} className="flex items-baseline gap-2 font-mono text-[10.5px] text-muted">
                    <span className="w-4 shrink-0 text-faint">{file.code}</span>
                    <span className="truncate">{file.path}</span>
                  </li>
                ))}
              </ul>
            </details>

            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                placeholder={t("Сообщение коммита")}
                aria-label={t("Сообщение коммита")}
                className="h-8 min-w-0 flex-1 rounded-lg border border-line-field bg-black/20 px-2 text-[11.5px] text-text outline-none transition-colors placeholder:text-faint focus:border-accent/60"
              />
              <button
                type="button"
                disabled={draftBusy !== null}
                onClick={async () => {
                  setDraftBusy("commit")
                  try {
                    const draft = await local.gitDraft(cwd, "commit")
                    if (draft.ok && draft.message) setMessage(draft.message)
                  } catch {
                    /* the field stays as it was */
                  } finally {
                    setDraftBusy(null)
                  }
                }}
                className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line px-2.5 text-[11px] text-muted transition-colors hover:border-white/25 hover:text-text disabled:opacity-40"
              >
                {draftBusy === "commit" ? <Loader2 size={11} className="animate-spin" /> : <Sparkles size={11} />}
                {t("Черновик")}
              </button>
              <button
                type="button"
                disabled={gitBusy || !message.trim() || Boolean(changes.clean)}
                onClick={async () => {
                  setGitBusy(true)
                  setGitNote(null)
                  try {
                    const result = await local.gitCommit(cwd, message.trim())
                    setGitNote(result.ok ? t("закоммичено") : result.output || t("коммит не прошёл"))
                    if (result.ok) setMessage("")
                    await load()
                  } catch {
                    setGitNote(t("коммит не прошёл"))
                  } finally {
                    setGitBusy(false)
                  }
                }}
                className="h-8 shrink-0 rounded-lg bg-accent px-3 text-[11.5px] font-medium text-on-accent disabled:opacity-40"
              >
                {t("Закоммитить")}
              </button>
              <button
                type="button"
                disabled={gitBusy}
                onClick={async () => {
                  setGitBusy(true)
                  setGitNote(null)
                  try {
                    const result = await local.gitPush(cwd)
                    setGitNote(result.ok ? t("отправлено") : result.output || t("push не прошёл"))
                    await load()
                  } catch {
                    setGitNote(t("push не прошёл"))
                  } finally {
                    setGitBusy(false)
                  }
                }}
                className="h-8 shrink-0 rounded-lg border border-line px-3 text-[11.5px] text-muted transition-colors hover:border-white/25 hover:text-text disabled:opacity-40"
              >
                {t("Отправить")}
              </button>
            </div>
            {gitNote && <p className="mt-2 whitespace-pre-wrap font-mono text-[10px] text-faint">{gitNote}</p>}
          </div>
        )}

        {shipNote && <p className="mt-3 rounded-lg border border-accent/25 bg-accent/[0.06] px-3 py-2 font-mono text-[10.5px] text-accent">{shipNote}</p>}
        {error && <p className="mt-3 font-mono text-[11px] text-bad">{error}</p>}
      </section>

      <section className="glass mt-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="eyebrow flex items-center gap-2">
            <Star size={12} />
            {t("Мой проект")}
          </div>
          <div className="flex min-w-0 items-center gap-2 font-mono text-[10.5px] text-faint">
            {overviewLoading && <Loader2 size={11} className="shrink-0 animate-spin text-accent" />}
            {overview?.repo?.description && (
              <span className="max-w-[460px] truncate" title={overview.repo.description}>
                {overview.repo.description}
              </span>
            )}
          </div>
        </div>

        {overview?.ok && overview.repo ? (
          <>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
              <Stat icon={Star} label={t("звёзды")} value={overview.repo.stars} />
              <Stat icon={GitFork} label={t("форки")} value={overview.repo.forks} />
              <Stat icon={Eye} label={t("наблюдатели")} value={overview.repo.watchers} />
              <Stat icon={CircleDot} label={t("открытые задачи")} value={overview.repo.openIssues} />
              <Stat icon={Download} label={t("скачивания релиза")} value={releaseDownloads ?? "—"} />
              <Stat
                icon={Activity}
                label={t("просмотры за 14 дней")}
                value={overview.traffic?.views ? overview.traffic.views.count : "—"}
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted">
              {overview.release ? (
                <span>
                  {t("Последний релиз")}:{" "}
                  <span className="font-mono text-text/85">{overview.release.tag}</span>
                  {overview.release.publishedAt
                    ? ` · ${new Date(overview.release.publishedAt).toLocaleDateString()}`
                    : ""}
                </span>
              ) : (
                <span>{t("Релизов пока нет")}</span>
              )}
              {overview.release?.downloads?.length ? (
                <span className="font-mono text-[10.5px] text-faint">
                  {overview.release.downloads.map((asset) => `${asset.name}: ${asset.count}`).join(" · ")}
                </span>
              ) : null}
              {overview.traffic?.views && (
                <span className="font-mono text-[10.5px] text-faint">
                  {t("просмотры")}: {overview.traffic.views.count} ({overview.traffic.views.uniques})
                  {overview.traffic.clones
                    ? ` · ${t("клоны")}: ${overview.traffic.clones.count} (${overview.traffic.clones.uniques})`
                    : ""}
                </span>
              )}
              {overview.repo.pushedAt && (
                <span className="font-mono text-[10.5px] text-faint">
                  {t("последний push")}: {relativeTime(Date.parse(overview.repo.pushedAt))}
                </span>
              )}
            </div>
          </>
        ) : overview?.error ? (
          <p className="mt-2 text-[11.5px] text-faint">
            {t("Статистика GitHub недоступна: {error}", { error: overview.error })}
          </p>
        ) : !repo ? (
          <p className="mt-2 text-[11.5px] leading-relaxed text-faint">
            {t("Выбери папку проекта — здесь появятся звёзды, скачивания и встроенная страница репозитория.")}
          </p>
        ) : null}

        <ProjectBrowser
          repoUrl={repo?.url ?? overview?.repo?.url ?? null}
          repoName={repo?.nameWithOwner ?? overview?.repo?.nameWithOwner ?? null}
        />
      </section>

      <section className="glass mt-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="eyebrow flex items-center gap-2">
            <Terminal size={12} />
            {t("локальные проверки")}
          </div>
          <span className="font-mono text-[10.5px] text-faint">
            {checks.length > 0 ? t("из package.json этого проекта") : t("скриптов не найдено")}
          </span>
        </div>

        {checks.length === 0 && (
          <p className="mt-2 text-[11.5px] leading-relaxed text-faint">
            {t("В этой папке нет package.json со скриптами test, lint, typecheck, check или build.")}
          </p>
        )}

        {checks.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {checks.map((check) => (
              <button
                key={check.name}
                type="button"
                disabled={running !== null}
                title={check.script}
                onClick={async () => {
                  setRunning(check.name)
                  setCheckResult(null)
                  try {
                    const result = await local.runCheck(cwd, check.name)
                    setCheckResult({ name: check.name, result })
                  } catch {
                    setCheckResult({ name: check.name, result: { ok: false, error: "run-failed" } })
                  } finally {
                    setRunning(null)
                  }
                }}
                className={`flex h-8 items-center gap-1.5 rounded-lg border px-3 font-mono text-[11.5px] transition-colors ${
                  running === check.name
                    ? "border-accent/45 bg-accent/10 text-accent"
                    : "border-line bg-white/[0.04] text-muted hover:border-white/25 hover:text-text"
                } disabled:opacity-50`}
              >
                {running === check.name ? <Loader2 size={11} className="animate-spin" /> : <Play size={10} />}
                npm run {check.name}
              </button>
            ))}
          </div>
        )}

        {checkResult && (
          <div className="mt-3 rounded-xl border border-line bg-black/25 p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={`font-mono text-[10.5px] uppercase tracking-[0.1em] ${
                  checkResult.result.ok ? "text-ok" : "text-bad"
                }`}
              >
                {checkResult.name} · {checkResult.result.ok ? t("прошло") : t("упало")}
                {typeof checkResult.result.code === "number" && checkResult.result.code !== 0
                  ? ` · код ${checkResult.result.code}`
                  : ""}
                {checkResult.result.ms ? ` · ${Math.round(checkResult.result.ms / 1000)} ${t("с")}` : ""}
              </span>
              {!checkResult.result.ok && checkResult.result.output && (
                <button
                  type="button"
                  onClick={() =>
                    onSendToAgent(
                      `${t("Проверка")} npm run ${checkResult.name} ${t("упала. Вывод:")}\n\n\`\`\`\n${checkResult.result.output?.slice(-2500)}\n\`\`\``,
                    )
                  }
                  className="flex h-7 items-center gap-1 rounded-lg border border-accent/35 px-2 text-[10.5px] text-accent transition-colors hover:bg-accent/10"
                >
                  <Sparkles size={10} />
                  {t("починить")}
                </button>
              )}
            </div>
            {checkResult.result.output && (
              <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap font-mono text-[10px] leading-relaxed text-faint">
                {checkResult.result.output}
              </pre>
            )}
            {checkResult.result.error && (
              <p className="mt-1 font-mono text-[10.5px] text-bad">{checkResult.result.error}</p>
            )}
          </div>
        )}
      </section>

      {status?.authenticated && repo && (
        <div className="mt-3">
          <div
            ref={prBox}
            className="flex flex-col gap-3 xl:h-[var(--pr-height)] xl:flex-row xl:items-stretch xl:gap-0"
            style={{ "--pr-height": `${prHeight}px`, "--pr-split": `${prSplit}%` } as CSSProperties}
          >
          <section className="glass flex min-h-0 w-full min-w-0 flex-col overflow-hidden rounded-2xl xl:w-[var(--pr-split)] xl:shrink-0">
            <div className="border-b border-line px-4 py-2.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-faint">
              {t("пул-реквесты")} · {pulls.length}
            </div>
            <div className="max-h-[420px] overflow-y-auto xl:max-h-none xl:min-h-0 xl:flex-1">
              {pulls.length === 0 && <p className="px-4 py-8 text-center text-[12px] text-faint">{t("PR пока нет.")}</p>}
              {pulls.map((pull) => {
                const summary = checkSummary(pull)
                const active = current?.number === pull.number
                return (
                  <button
                    key={pull.number}
                    type="button"
                    onClick={() => setSelected(pull.number)}
                    className={`flex w-full items-start gap-2.5 border-b border-line/50 px-3.5 py-2.5 text-left transition-colors last:border-0 ${
                      active ? "bg-white/[0.06]" : "hover:bg-white/[0.035]"
                    }`}
                  >
                    <span className="mt-0.5 shrink-0 font-mono text-[11px] text-faint">#{pull.number}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] text-text/85">{pull.title}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-faint">
                        <span className={`uppercase ${pull.state === "OPEN" ? "text-ok" : "text-muted"}`}>{pull.state.toLowerCase()}</span>
                        {pull.isDraft && <span className="text-warn">{t("черновик")}</span>}
                        {pull.headRefName && <span className="truncate">{pull.headRefName}</span>}
                        {summary.total > 0 && (
                          <>
                            <span className="text-ok">{summary.ok}</span>
                            <span className="text-bad">{summary.bad}</span>
                            <span className="text-warn">{summary.pending}</span>
                          </>
                        )}
                        {pull.updatedAt && <span>{relativeTime(Date.parse(pull.updatedAt))}</span>}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          </section>

          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={t("Изменить ширину списка пул-реквестов")}
            aria-valuenow={Math.round(prSplit)}
            aria-valuemin={PR_SPLIT_MIN}
            aria-valuemax={PR_SPLIT_MAX}
            tabIndex={0}
            title={t("Потяни, чтобы изменить ширину · двойной клик — сбросить")}
            onPointerDown={startPrWidth}
            onPointerMove={movePrWidth}
            onPointerUp={endPrWidth}
            onPointerCancel={endPrWidth}
            onKeyDown={widthByKey}
            onDoubleClick={resetPrSplit}
            className="group relative hidden w-3 shrink-0 cursor-col-resize touch-none select-none items-stretch justify-center outline-none xl:flex"
          >
            <span
              className={`absolute inset-y-2 left-1/2 w-[3px] -translate-x-1/2 rounded-full transition-colors ${
                resizingPr === "width" ? "bg-accent/80" : "bg-transparent group-hover:bg-accent/60 group-focus-visible:bg-accent/60"
              }`}
            />
          </div>

          <section className="glass min-w-0 flex-1 overflow-y-auto rounded-2xl p-4">
            {!current && <p className="py-8 text-center text-[12px] text-faint">{t("Выбери PR слева.")}</p>}
            {current && (
              <>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] text-text">
                      #{current.number} {current.title}
                    </div>
                    <div className="mt-0.5 font-mono text-[10.5px] text-faint">
                      {current.headRefName ?? ""} · {current.state.toLowerCase()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => window.open(current.url, "_blank")}
                    className="flex h-7 shrink-0 items-center gap-1 rounded-md border border-line px-2 text-[10.5px] text-muted hover:text-text"
                  >
                    <ExternalLink size={10} />
                    {t("в браузере")}
                  </button>
                </div>

                <div className="mt-3 space-y-1.5">
                  {(current.statusCheckRollup ?? []).map((check, index) => {
                    const tone = toneOf(check)
                    const Icon = tone === "ok" ? CircleCheck : tone === "bad" ? CircleAlert : tone === "warn" ? CircleDot : CircleDot
                    return (
                      <div key={`${checkLabel(check)}_${index}`} className="flex items-center gap-2 rounded-lg border border-line bg-white/[0.02] px-2.5 py-1.5">
                        <Icon
                          size={12}
                          className={tone === "ok" ? "text-ok" : tone === "bad" ? "text-bad" : tone === "warn" ? "text-warn" : "text-faint"}
                        />
                        <span className="min-w-0 flex-1 truncate text-[11.5px] text-text/80">{checkLabel(check)}</span>
                        {check.detailsUrl && (
                          <button
                            type="button"
                            onClick={() => window.open(check.detailsUrl!, "_blank")}
                            aria-label={t("Открыть детали проверки")}
                            title={t("Открыть детали проверки")}
                            className="shrink-0 rounded p-0.5 text-faint transition-colors hover:text-text"
                          >
                            <ExternalLink size={10} />
                          </button>
                        )}
                        <span className={`shrink-0 font-mono text-[10px] ${tone === "bad" ? "text-bad" : "text-faint"}`}>
                          {conclusion(check) || "—"}
                        </span>
                      </div>
                    )
                  })}
                  {(current.statusCheckRollup ?? []).length === 0 && (
                    <p className="py-4 text-center font-mono text-[11px] text-faint">{t("проверок нет")}</p>
                  )}
                </div>

                {(current.statusCheckRollup ?? []).length > 0 && (
                  <button
                    type="button"
                    onClick={sendChecks}
                    className="mt-3 flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-[11.5px] font-medium text-on-accent"
                  >
                    <Send size={11} />
                    {failing.length ? t("упавшие проверки агенту") : t("проверки агенту")}
                  </button>
                )}
                {failing.length === 0 && (current.statusCheckRollup ?? []).every((check) => toneOf(check) !== "warn") && (
                  <button
                    type="button"
                    onClick={() => setConfirmMerge(current.number)}
                    className="mt-2 flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-ok/40 bg-ok/10 px-3 text-[11.5px] font-medium text-ok transition-colors hover:bg-ok/15"
                  >
                    <GitPullRequest size={11} />
                    {t("Смержить PR")}
                  </button>
                )}
              </>
            )}
          </section>
          </div>

          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label={t("Изменить высоту блока пул-реквестов")}
            aria-valuenow={Math.round(prHeight)}
            aria-valuemin={PR_HEIGHT_MIN}
            aria-valuemax={clampPrHeight(99999)}
            tabIndex={0}
            title={t("Потяни, чтобы изменить высоту · двойной клик — сбросить")}
            onPointerDown={startPrHeight}
            onPointerMove={movePrHeight}
            onPointerUp={endPrHeight}
            onPointerCancel={endPrHeight}
            onKeyDown={heightByKey}
            onDoubleClick={resetPrHeight}
            className="group mt-1 hidden h-4 cursor-row-resize touch-none select-none items-center justify-center rounded-md outline-none xl:flex"
          >
            <span
              className={`h-[3px] w-10 rounded-full transition-colors ${
                resizingPr === "height" ? "bg-accent/80" : "bg-line group-hover:bg-accent/60 group-focus-visible:bg-accent/60"
              }`}
            />
          </div>
        </div>
      )}

      {status?.authenticated && repo && (
        <section className="glass mt-3 rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="eyebrow">{t("новый PR")}</div>
            <button
              type="button"
              disabled={draftBusy !== null}
              onClick={async () => {
                setDraftBusy("pr")
                try {
                  const draft = await local.gitDraft(cwd, "pr")
                  if (draft.ok) {
                    if (draft.title) setTitle(draft.title)
                    if (draft.body) setBody(draft.body)
                  }
                } catch {
                  /* the fields stay as they were */
                } finally {
                  setDraftBusy(null)
                }
              }}
              className="flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-line px-2 text-[10.5px] text-muted transition-colors hover:border-white/25 hover:text-text disabled:opacity-40"
            >
              {draftBusy === "pr" ? <Loader2 size={10} className="animate-spin" /> : <Sparkles size={10} />}
              {t("Черновик")}
            </button>
          </div>
          <div className="mt-2 grid gap-2">
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={t("Заголовок PR")}
              className="h-8 w-full rounded-lg border border-line-field bg-white/[0.04] px-2.5 text-[12px] text-text outline-none placeholder:text-faint focus:border-accent/50"
            />
            <textarea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              rows={3}
              placeholder={t("Описание PR")}
              className="w-full resize-none rounded-lg border border-line-field bg-white/[0.04] px-2.5 py-2 text-[12px] text-text outline-none placeholder:text-faint focus:border-accent/50"
            />
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 font-mono text-[10.5px] text-faint">
                {t("ветка должна быть уже запушена")}
              </span>
              {created && (
                <span className={`truncate font-mono text-[10.5px] ${created.ok ? "text-ok" : "text-bad"}`}>
                  {created.ok ? t("создан") : created.error}
                </span>
              )}
              <button
                type="button"
                onClick={() => void create()}
                disabled={!title.trim() || creating}
                className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3 text-[11.5px] font-medium text-on-accent disabled:opacity-40"
              >
                {creating ? <Loader2 size={11} className="animate-spin" /> : <GitPullRequest size={11} />}
                {t("Создать PR")}
              </button>
            </div>
            {created?.url && (
              <a href={created.url} target="_blank" rel="noreferrer" className="truncate font-mono text-[11px] text-accent">
                {created.url}
              </a>
            )}
          </div>
        </section>
      )}

      <ConfirmDialog
        open={confirmMerge !== null}
        onClose={() => setConfirmMerge(null)}
        onConfirm={() => confirmMerge !== null && void mergePull(confirmMerge)}
        title={t("Смержить PR #{n}?", { n: confirmMerge ?? "" })}
        hint={t("Изменения ветки вольются в основную ветку на GitHub. Это действие меняет репозиторий.")}
        confirmLabel={t("Смержить")}
        icon={<GitPullRequest size={14} />}
      />
    </div>
  )
}
