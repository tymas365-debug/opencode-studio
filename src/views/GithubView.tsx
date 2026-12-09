import { useCallback, useEffect, useMemo, useState } from "react"
import {
  CircleAlert,
  CircleCheck,
  CircleDot,
  ExternalLink,
  GitPullRequest,
  Loader2,
  RefreshCw,
  Send,
  GitBranch,
} from "lucide-react"
import type { Studio } from "../hooks/useStudio"
import { local, type GithubCheck, type GithubPull, type GithubStatus } from "../lib/local"
import { relativeTime } from "../lib/format"
import { t } from "../lib/i18n"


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

  const load = useCallback(async () => {
    if (!cwd) return
    setLoading(true)
    setError(null)
    try {
      const next = await local.githubStatus(cwd)
      setStatus(next)
      if (next.installed && next.authenticated && next.repo) {
        const list = await local.githubPulls(cwd)
        setPulls(list.pulls ?? [])
        if (!list.ok && list.error) setError(list.error)
      } else {
        setPulls([])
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

  const applyPath = () => {
    const next = path.trim()
    if (!next) return
    setCwd(next)
    try {
      window.localStorage.setItem("ocstudio.githubCwd", next)
    } catch {
      /* private mode */
    }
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

  const repo = status?.repo
  const authMissing = status && status.installed && !status.authenticated
  const ghMissing = status && !status.installed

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

        {error && <p className="mt-3 font-mono text-[11px] text-bad">{error}</p>}
      </section>

      {status?.authenticated && repo && (
        <div className="mt-3 grid gap-3 xl:grid-cols-[1fr_1fr]">
          <section className="glass overflow-hidden rounded-2xl">
            <div className="border-b border-line px-4 py-2.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-faint">
              {t("пул-реквесты")} · {pulls.length}
            </div>
            <div className="max-h-[420px] overflow-y-auto">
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

          <section className="glass rounded-2xl p-4">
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
              </>
            )}
          </section>
        </div>
      )}

      {status?.authenticated && repo && (
        <section className="glass mt-3 rounded-2xl p-4">
          <div className="eyebrow">{t("новый PR")}</div>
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
    </div>
  )
}
