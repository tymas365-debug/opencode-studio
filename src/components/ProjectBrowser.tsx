import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react"
import { ArrowLeft, ArrowRight, ExternalLink, Home, Loader2, Pin, PinOff, RefreshCw, TriangleAlert } from "lucide-react"
import { t } from "../lib/i18n"

/** The same persistent profile as the chat browser: GitHub sign-ins survive restarts. */
const PARTITION = "persist:studio-browser"

/** Electron strips its own name from the agent; sites mistake it for an unsupported browser. */
function browserUserAgent(): string {
  return navigator.userAgent
    .replace(/ (Electron|OpenCode Studio|ai\.opencode\.desktop)\/[\d.]+/g, "")
    .replace(/\s{2,}/g, " ")
}

function normalizeUrl(raw: string): string {
  const value = raw.trim()
  if (!value) return ""
  if (/^https?:\/\//i.test(value)) return value
  if (/^[\w-]+(\.[\w-]+)+/.test(value)) return `https://${value}`
  return `https://github.com/search?q=${encodeURIComponent(value)}&type=repositories`
}

function homeStorageKey(repoName?: string | null): string {
  return `ocstudio.githubHome:${repoName || "default"}`
}

function readHome(key: string, fallback: string): string {
  try {
    const saved = window.localStorage.getItem(key)
    if (saved && /^https?:\/\//i.test(saved)) return saved
  } catch {
    /* private mode */
  }
  return fallback
}

/** Height of the embedded project page, remembered between runs. */
const HEIGHT_KEY = "ocstudio.githubBrowserHeight"
const DEFAULT_HEIGHT = 420
const MIN_HEIGHT = 220

function clampHeight(value: number): number {
  if (typeof window === "undefined") return Math.round(value)
  const maximum = Math.max(MIN_HEIGHT, Math.min(1400, window.innerHeight - 160))
  return Math.round(Math.min(maximum, Math.max(MIN_HEIGHT, value)))
}

function savedHeight(): number {
  try {
    const value = Number(window.localStorage.getItem(HEIGHT_KEY))
    if (Number.isFinite(value) && value > 0) return clampHeight(value)
  } catch {
    /* private mode */
  }
  return clampHeight(DEFAULT_HEIGHT)
}

interface Guest extends HTMLElement {
  loadURL: (url: string) => void
  goBack: () => void
  goForward: () => void
  reload: () => void
}

interface EventDetail {
  url?: string
  isMainFrame?: boolean
  errorCode?: number
  errorDescription?: string
}

/**
 * A small browser for the project's GitHub page inside the GitHub tab.
 * The current page can be pinned as the home page of this repository, so the
 * next visit opens right where the person usually checks stars and downloads.
 */
export function ProjectBrowser({ repoUrl, repoName }: { repoUrl?: string | null; repoName?: string | null }) {
  const electron = typeof window !== "undefined" && Boolean(window.studio)
  const fallback = repoUrl || "https://github.com/"
  const key = homeStorageKey(repoName)
  const [home, setHome] = useState(() => readHome(key, fallback))
  const homeRef = useRef(home)
  homeRef.current = home
  const [url, setUrl] = useState(home)
  const urlRef = useRef(url)
  urlRef.current = url
  const [draft, setDraft] = useState(home)
  const [loading, setLoading] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [height, setHeight] = useState(savedHeight)
  const heightRef = useRef(height)
  heightRef.current = height
  const heightDrag = useRef<{ pointerId: number; startY: number; startHeight: number } | null>(null)
  const [resizingHeight, setResizingHeight] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const guest = useRef<Guest | null>(null)
  const projectStamp = useRef(`${key}|${fallback}`)

  useEffect(() => {
    const onResize = () => setHeight((current) => clampHeight(current))
    window.addEventListener("resize", onResize)
    return () => {
      window.removeEventListener("resize", onResize)
      document.body.style.cursor = ""
      document.body.style.userSelect = ""
    }
  }, [])

  const rememberHeight = (value: number) => {
    try {
      window.localStorage.setItem(HEIGHT_KEY, String(value))
    } catch {
      /* private mode */
    }
  }

  const startHeightResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    heightDrag.current = { pointerId: event.pointerId, startY: event.clientY, startHeight: heightRef.current }
    setResizingHeight(true)
    document.body.style.cursor = "row-resize"
    document.body.style.userSelect = "none"
  }

  const moveHeightResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = heightDrag.current
    if (!current || current.pointerId !== event.pointerId) return
    const next = clampHeight(current.startHeight + (event.clientY - current.startY))
    heightRef.current = next
    setHeight(next)
  }

  const endHeightResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = heightDrag.current
    if (!current || current.pointerId !== event.pointerId) return
    heightDrag.current = null
    setResizingHeight(false)
    document.body.style.cursor = ""
    document.body.style.userSelect = ""
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      /* capture already released */
    }
    rememberHeight(heightRef.current)
  }

  const heightByKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return
    event.preventDefault()
    const step = event.shiftKey ? 64 : 24
    const next = clampHeight(heightRef.current + (event.key === "ArrowDown" ? step : -step))
    heightRef.current = next
    setHeight(next)
    rememberHeight(next)
  }

  const resetHeight = () => {
    const next = clampHeight(DEFAULT_HEIGHT)
    heightRef.current = next
    setHeight(next)
    rememberHeight(next)
  }

  const navigate = useCallback((raw: string) => {
    const target = normalizeUrl(raw)
    if (!target) return
    setUrl(target)
    setDraft(target)
    setFailure(null)
    setNote(null)
    const view = guest.current
    if (view) {
      try {
        view.loadURL(target)
      } catch {
        /* the next render recreates the view */
      }
    }
  }, [])

  // A different project follows its own pinned home, or the repository page.
  useEffect(() => {
    const stamp = `${key}|${fallback}`
    if (projectStamp.current === stamp) return
    projectStamp.current = stamp
    const next = readHome(key, fallback)
    if (next === homeRef.current) return
    setHome(next)
    setUrl(next)
    setDraft(next)
    setFailure(null)
    setNote(null)
    const view = guest.current
    if (view) {
      try {
        view.loadURL(next)
      } catch {
        /* the next render recreates the view */
      }
    }
  }, [key, fallback])

  useEffect(() => {
    if (!note) return
    const timer = window.setTimeout(() => setNote(null), 3500)
    return () => window.clearTimeout(timer)
  }, [note])

  useEffect(() => {
    if (!electron) return
    const container = box.current
    if (!container) return
    setLoading(true)
    setFailure(null)
    const element = document.createElement("webview") as unknown as Guest & {
      setAttribute: (name: string, value: string) => void
      style: CSSStyleDeclaration
      remove: () => void
      addEventListener: (type: string, listener: (event: Event) => void) => void
      removeEventListener: (type: string, listener: (event: Event) => void) => void
    }
    element.setAttribute("src", urlRef.current)
    element.setAttribute("partition", PARTITION)
    element.setAttribute("useragent", browserUserAgent())
    element.setAttribute("allowpopups", "true")
    element.style.cssText = "display:flex;width:100%;height:100%;border:0;background:#0b0910"
    container.replaceChildren(element as unknown as Node)
    guest.current = element

    const read = (event: Event) => event as unknown as EventDetail
    const onStart = () => setLoading(true)
    const onStop = () => {
      setLoading(false)
      setFailure(null)
    }
    const onNav = (event: Event) => {
      const next = read(event).url
      if (next) {
        setUrl(next)
        setDraft(next)
      }
    }
    const onFail = (event: Event) => {
      const detail = read(event)
      if (detail.isMainFrame === false || detail.errorCode === -3) return
      setLoading(false)
      setFailure(detail.errorDescription || t("страница не открылась"))
    }
    element.addEventListener("did-start-loading", onStart)
    element.addEventListener("did-stop-loading", onStop)
    element.addEventListener("did-navigate", onNav)
    element.addEventListener("did-navigate-in-page", onNav)
    element.addEventListener("did-fail-load", onFail)
    return () => {
      element.removeEventListener("did-start-loading", onStart)
      element.removeEventListener("did-stop-loading", onStop)
      element.removeEventListener("did-navigate", onNav)
      element.removeEventListener("did-navigate-in-page", onNav)
      element.removeEventListener("did-fail-load", onFail)
      element.remove()
      if (guest.current === element) guest.current = null
    }
  }, [electron])

  const pinHome = () => {
    try {
      window.localStorage.setItem(key, url)
    } catch {
      /* private mode */
    }
    setHome(url)
    setNote(t("Страница закреплена как домашняя"))
  }

  const unpinHome = () => {
    try {
      window.localStorage.removeItem(key)
    } catch {
      /* private mode */
    }
    setHome(fallback)
    navigate(fallback)
  }

  const back = () => {
    try {
      guest.current?.goBack()
    } catch {
      /* nothing to go back to */
    }
  }

  const forward = () => {
    try {
      guest.current?.goForward()
    } catch {
      /* nothing to go forward to */
    }
  }

  const reload = () => {
    setFailure(null)
    try {
      guest.current?.reload()
    } catch {
      /* the page is not created yet */
    }
  }

  const pinned = home !== fallback
  const atHome = url === home
  const base = repoUrl?.replace(/\/+$/, "") || ""
  const quickLinks = base
    ? [
        { label: t("Репозиторий"), url: base },
        { label: t("Релизы"), url: `${base}/releases` },
        { label: t("Звёзды"), url: `${base}/stargazers` },
        { label: t("Наблюдатели"), url: `${base}/watchers` },
        { label: t("Задачи"), url: `${base}/issues` },
      ]
    : []

  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-line bg-black/20">
      <div className="flex flex-wrap items-center gap-1 border-b border-line px-1.5 py-1.5">
        <button
          type="button"
          onClick={back}
          disabled={!electron}
          aria-label={t("Назад")}
          title={t("Назад")}
          className="grid size-7 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-white/[0.06] hover:text-text disabled:opacity-35"
        >
          <ArrowLeft size={12} />
        </button>
        <button
          type="button"
          onClick={forward}
          disabled={!electron}
          aria-label={t("Вперёд")}
          title={t("Вперёд")}
          className="grid size-7 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-white/[0.06] hover:text-text disabled:opacity-35"
        >
          <ArrowRight size={12} />
        </button>
        <button
          type="button"
          onClick={reload}
          aria-label={t("Обновить")}
          title={t("Обновить")}
          className="grid size-7 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-white/[0.06] hover:text-text"
        >
          {loading ? <Loader2 size={12} className="animate-spin text-accent" /> : <RefreshCw size={12} />}
        </button>
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault()
              navigate(draft)
            }
          }}
          aria-label={t("Адрес страницы проекта")}
          placeholder="https://github.com/..."
          spellCheck={false}
          className="h-7 min-w-[140px] flex-1 rounded-md border border-line-field bg-black/20 px-2 font-mono text-[10.5px] text-text outline-none placeholder:text-faint focus:border-accent/60"
        />
        <button
          type="button"
          onClick={() => navigate(draft)}
          className="h-7 shrink-0 rounded-md border border-line px-2 text-[10.5px] text-muted transition-colors hover:border-white/25 hover:text-text"
        >
          {t("Перейти")}
        </button>
        <button
          type="button"
          onClick={() => navigate(home)}
          title={home}
          className="flex h-7 shrink-0 items-center gap-1 rounded-md border border-line px-2 text-[10.5px] text-muted transition-colors hover:border-white/25 hover:text-text"
        >
          <Home size={11} />
          {t("Домой")}
        </button>
        {atHome ? (
          pinned ? (
            <button
              type="button"
              onClick={unpinHome}
              title={t("Вернуть страницу проекта по умолчанию")}
              className="flex h-7 shrink-0 items-center gap-1 rounded-md border border-accent/35 bg-accent/10 px-2 text-[10.5px] text-accent transition-colors hover:bg-accent/20"
            >
              <PinOff size={11} />
              {t("Открепить")}
            </button>
          ) : (
            <span className="flex h-7 shrink-0 items-center gap-1 rounded-md border border-line px-2 text-[10.5px] text-faint">
              <Pin size={11} />
              {t("Домашняя")}
            </span>
          )
        ) : (
          <button
            type="button"
            onClick={pinHome}
            className="flex h-7 shrink-0 items-center gap-1 rounded-md border border-accent/35 bg-accent/10 px-2 text-[10.5px] text-accent transition-colors hover:bg-accent/20"
          >
            <Pin size={11} />
            {t("Закрепить как домашнюю")}
          </button>
        )}
        <button
          type="button"
          onClick={() => url && window.open(url, "_blank")}
          disabled={!url}
          aria-label={t("Открыть в системном браузере")}
          title={t("Открыть в системном браузере")}
          className="grid size-7 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-white/[0.06] hover:text-text disabled:opacity-35"
        >
          <ExternalLink size={11} />
        </button>
      </div>

      {quickLinks.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-2 py-1.5">
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-faint">{t("быстрые ссылки")}</span>
          {quickLinks.map((link) => (
            <button
              key={link.url}
              type="button"
              onClick={() => navigate(link.url)}
              className={`rounded-md border px-2 py-0.5 text-[10.5px] transition-colors ${
                url === link.url
                  ? "border-accent/40 bg-accent/10 text-accent"
                  : "border-line text-muted hover:border-white/25 hover:text-text"
              }`}
            >
              {link.label}
            </button>
          ))}
        </div>
      )}

      <div
        className={`relative bg-[#0b0910] ${resizingHeight ? "pointer-events-none" : ""}`}
        style={{ height }}
      >
        {!electron && (
          <iframe
            key={url}
            src={url}
            title={t("Мой проект")}
            className="h-full w-full border-0 bg-white"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          />
        )}
        <div ref={box} className={`h-full w-full ${electron ? "" : "hidden"}`} />
        {note && (
          <div className="absolute right-2 top-2 rounded-md border border-ok/30 bg-[#0c1712]/95 px-2 py-1 text-[10.5px] text-ok">
            {note}
          </div>
        )}
        {failure && (
          <div className="absolute inset-x-2 bottom-2 flex items-center gap-2 rounded-lg border border-bad/30 bg-[#1a0d12]/95 px-3 py-2 text-[11px] text-bad">
            <TriangleAlert size={12} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">{failure}</span>
            <button
              type="button"
              onClick={reload}
              className="shrink-0 rounded border border-bad/30 px-1.5 py-0.5 text-[10.5px] text-bad/90 hover:text-bad"
            >
              {t("Обновить")}
            </button>
          </div>
        )}
      </div>

      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label={t("Изменить высоту окна")}
        aria-valuenow={Math.round(height)}
        aria-valuemin={MIN_HEIGHT}
        aria-valuemax={clampHeight(99999)}
        tabIndex={0}
        title={t("Потяни, чтобы изменить высоту · двойной клик — сбросить")}
        onPointerDown={startHeightResize}
        onPointerMove={moveHeightResize}
        onPointerUp={endHeightResize}
        onPointerCancel={endHeightResize}
        onKeyDown={heightByKey}
        onDoubleClick={resetHeight}
        className="group flex h-4 cursor-row-resize touch-none select-none items-center justify-center border-t border-line bg-white/[0.02] outline-none"
      >
        <span
          className={`h-[3px] w-10 rounded-full transition-colors ${
            resizingHeight ? "bg-accent/80" : "bg-line group-hover:bg-accent/60 group-focus-visible:bg-accent/60"
          }`}
        />
      </div>
    </div>
  )
}
