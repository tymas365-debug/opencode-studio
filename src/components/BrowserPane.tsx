import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react"
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  TriangleAlert,
  X,
} from "lucide-react"
import {
  activateBrowserTab,
  closeBrowserTab,
  navigateBrowserTab,
  newBrowserTab,
  normalizeAddress,
  openBrowser,
  updateBrowserTab,
  useBrowserPanel,
  type BrowserTab,
} from "../lib/browserPanel"
import { getBrowserGuest, registerBrowserGuest, type BrowserGuest } from "../lib/browserBridge"
import { t } from "../lib/i18n"

/** The package the pane's pages live in: cookies and sign-ins survive restarts. */
const PARTITION = "persist:studio-browser"

/** Width of the browser beside the chat, remembered between runs. */
const WIDTH_STORAGE = "ocstudio.browserWidth"
const MIN_WIDTH = 260
const MIN_CHAT_WIDTH = 340

/** Keeps the pane within the window while leaving the chat enough room. */
function clampWidth(value: number): number {
  if (typeof window === "undefined") return Math.round(value)
  const viewport = window.innerWidth
  const padding = viewport >= 1280 ? 64 : 48
  const sessions = viewport >= 1024 ? 286 + 12 : 0
  const available = viewport - padding - sessions - 12
  const maximum = Math.max(MIN_WIDTH, Math.min(900, available - MIN_CHAT_WIDTH))
  return Math.round(Math.min(maximum, Math.max(MIN_WIDTH, value)))
}

function defaultWidth(): number {
  if (typeof window === "undefined") return 440
  return clampWidth(window.innerWidth >= 1280 ? 440 : window.innerWidth >= 1024 ? 400 : 340)
}

function savedWidth(): number {
  try {
    const value = Number(window.localStorage.getItem(WIDTH_STORAGE))
    if (Number.isFinite(value) && value > 0) return clampWidth(value)
  } catch {
    /* private mode */
  }
  return defaultWidth()
}

/** Electron strips its own name from the agent; sites mistake it for an unsupported browser. */
function browserUserAgent(): string {
  return navigator.userAgent
    .replace(/ (Electron|OpenCode Studio|ai\.opencode\.desktop)\/[\d.]+/g, "")
    .replace(/\s{2,}/g, " ")
}

interface EventDetail {
  url?: string
  title?: string
  favicons?: string[]
  isMainFrame?: boolean
  errorCode?: number
  errorDescription?: string
}

function host(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, "")
  } catch {
    return ""
  }
}

function tabLabel(tab: BrowserTab): string {
  if (tab.title?.trim()) return tab.title.trim()
  const site = host(tab.url)
  return site || t("Новая вкладка")
}

function Favicon({ src }: { src?: string }) {
  const [broken, setBroken] = useState(false)
  if (!src || broken) return <Globe size={10} className="shrink-0 text-faint" />
  return (
    <img
      src={src}
      alt=""
      className="size-3 shrink-0 rounded-[2px]"
      onError={() => setBroken(true)}
    />
  )
}

/** One page of the pane. It is created once so switching tabs does not reload them. */
function TabPage({
  tab,
  active,
  electron,
  onURL,
  onTitle,
  onFavicon,
  onLoading,
  onError,
}: {
  tab: BrowserTab
  active: boolean
  electron: boolean
  onURL: (id: string, url: string) => void
  onTitle: (id: string, title: string) => void
  onFavicon: (id: string, favicon: string) => void
  onLoading: (id: string, loading: boolean) => void
  onError: (id: string, message: string | null) => void
}) {
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!electron) return
    const container = box.current
    if (!container) return

    const element = document.createElement("webview") as unknown as BrowserGuest & {
      setAttribute: (name: string, value: string) => void
      style: CSSStyleDeclaration
      remove: () => void
      addEventListener: (type: string, listener: (event: Event) => void) => void
    }
    element.setAttribute("src", tab.url)
    element.setAttribute("partition", PARTITION)
    element.setAttribute("useragent", browserUserAgent())
    element.setAttribute("allowpopups", "true")
    element.style.cssText = "display:flex;width:100%;height:100%;border:0;background:#0b0910"
    container.replaceChildren(element as unknown as Node)

    const read = (event: Event) => event as unknown as EventDetail
    const onStart = () => onLoading(tab.id, true)
    const onStop = () => {
      onLoading(tab.id, false)
      onError(tab.id, null)
    }
    const onNav = (event: Event) => {
      const url = read(event).url
      if (url) onURL(tab.id, url)
    }
    const onPageTitle = (event: Event) => {
      const title = read(event).title
      if (title) onTitle(tab.id, title)
    }
    const onIcons = (event: Event) => {
      const icon = read(event).favicons?.[0]
      if (icon) onFavicon(tab.id, icon)
    }
    const onFail = (event: Event) => {
      const detail = read(event)
      // -3 is an aborted load: a redirect or a click away, not a broken page.
      if (detail.isMainFrame === false || detail.errorCode === -3) return
      onLoading(tab.id, false)
      onError(tab.id, detail.errorDescription || t("страница не открылась"))
    }

    element.addEventListener("did-start-loading", onStart)
    element.addEventListener("did-stop-loading", onStop)
    element.addEventListener("did-navigate", onNav)
    element.addEventListener("did-navigate-in-page", onNav)
    element.addEventListener("page-title-updated", onPageTitle)
    element.addEventListener("page-favicon-updated", onIcons)
    element.addEventListener("did-fail-load", onFail)
    registerBrowserGuest(tab.id, element)

    return () => {
      registerBrowserGuest(tab.id, null)
      element.removeEventListener("did-start-loading", onStart)
      element.removeEventListener("did-stop-loading", onStop)
      element.removeEventListener("did-navigate", onNav)
      element.removeEventListener("did-navigate-in-page", onNav)
      element.removeEventListener("page-title-updated", onPageTitle)
      element.removeEventListener("page-favicon-updated", onIcons)
      element.removeEventListener("did-fail-load", onFail)
      element.remove()
    }
    // The page is created once; later URL changes travel through the guest itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className={active ? "absolute inset-0" : "hidden"}>
      {electron ? (
        <div ref={box} className="h-full w-full" />
      ) : (
        <iframe
          src={tab.url}
          title={tabLabel(tab)}
          className="h-full w-full border-0 bg-white"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          onLoad={() => onLoading(tab.id, false)}
        />
      )}
    </div>
  )
}

/**
 * The browser beside the chat: tabs, address bar and one persistent profile.
 * A sign-in done here is remembered, so the agent's next link opens signed in.
 */
export function BrowserPane({ onClose }: { onClose: () => void }) {
  const state = useBrowserPanel()
  const activeTab = state.tabs.find((tab) => tab.id === state.active) ?? state.tabs[0] ?? null
  const electron = typeof window !== "undefined" && Boolean(window.studio)
  const [mounted, setMounted] = useState<string[]>([])
  const [draft, setDraft] = useState(activeTab?.url ?? "")
  const [loading, setLoading] = useState<Record<string, boolean>>({})
  const [failure, setFailure] = useState<Record<string, string | null>>({})
  const [width, setWidth] = useState(savedWidth)
  const widthRef = useRef(width)
  widthRef.current = width
  const drag = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null)
  const [resizing, setResizing] = useState(false)

  // The window can change size while the pane is open: keep the split usable.
  useEffect(() => {
    const onResize = () => setWidth((current) => clampWidth(current))
    window.addEventListener("resize", onResize)
    return () => {
      window.removeEventListener("resize", onResize)
      document.body.style.cursor = ""
      document.body.style.userSelect = ""
    }
  }, [])

  const rememberWidth = (value: number) => {
    try {
      window.localStorage.setItem(WIDTH_STORAGE, String(value))
    } catch {
      /* private mode */
    }
  }

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: widthRef.current }
    setResizing(true)
    document.body.style.cursor = "col-resize"
    document.body.style.userSelect = "none"
  }

  const moveResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    const next = clampWidth(current.startWidth + (current.startX - event.clientX))
    widthRef.current = next
    setWidth(next)
  }

  const endResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    drag.current = null
    setResizing(false)
    document.body.style.cursor = ""
    document.body.style.userSelect = ""
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      /* capture already released */
    }
    rememberWidth(widthRef.current)
  }

  const resizeByKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
    event.preventDefault()
    const step = event.shiftKey ? 64 : 24
    const next = clampWidth(widthRef.current + (event.key === "ArrowLeft" ? step : -step))
    widthRef.current = next
    setWidth(next)
    rememberWidth(next)
  }

  const resetWidth = () => {
    const next = defaultWidth()
    widthRef.current = next
    setWidth(next)
    rememberWidth(next)
  }

  const onURL = useCallback((id: string, url: string) => updateBrowserTab(id, { url }), [])
  const onTitle = useCallback((id: string, title: string) => updateBrowserTab(id, { title }), [])
  const onFavicon = useCallback((id: string, favicon: string) => updateBrowserTab(id, { favicon }), [])
  const onLoading = useCallback((id: string, value: boolean) => {
    setLoading((current) => (current[id] === value ? current : { ...current, [id]: value }))
  }, [])
  const onError = useCallback((id: string, message: string | null) => {
    setFailure((current) => (current[id] === message ? current : { ...current, [id]: message }))
  }, [])

  // A tab's page is created the first time it is shown, then kept in memory.
  useEffect(() => {
    if (!activeTab?.url) return
    setMounted((current) => (current.includes(activeTab.id) ? current : [...current, activeTab.id]))
  }, [activeTab?.id, activeTab?.url])

  useEffect(() => {
    setDraft(activeTab?.url ?? "")
  }, [activeTab?.id, activeTab?.url])

  // Links inside a page that ask for a new window become tabs of this pane.
  useEffect(() => {
    return window.studio?.onBrowserOpen?.(({ url }) => {
      if (url) openBrowser(url)
    })
  }, [])

  const navigate = useCallback(
    (raw: string) => {
      if (!activeTab) return
      const url = normalizeAddress(raw)
      if (!url) return
      const guest = getBrowserGuest(activeTab.id)
      if (!guest) {
        navigateBrowserTab(activeTab.id, url)
        return
      }
      updateBrowserTab(activeTab.id, { url })
      try {
        guest.loadURL(url)
      } catch {
        /* the page is gone; the next render recreates it */
      }
    },
    [activeTab],
  )

  const back = () => {
    if (!activeTab) return
    try {
      getBrowserGuest(activeTab.id)?.goBack()
    } catch {
      /* nothing to go back to */
    }
  }

  const forward = () => {
    if (!activeTab) return
    try {
      getBrowserGuest(activeTab.id)?.goForward()
    } catch {
      /* nothing to go forward to */
    }
  }

  const reload = () => {
    if (!activeTab) return
    onError(activeTab.id, null)
    try {
      getBrowserGuest(activeTab.id)?.reload()
    } catch {
      /* the page is not created yet */
    }
  }

  const activeFailure = activeTab ? failure[activeTab.id] : null
  const activeLoading = activeTab ? Boolean(loading[activeTab.id]) : false

  return (
    <div className="relative flex min-h-0 shrink-0" style={{ width }}>
      <aside
        className={`glass flex min-h-0 w-full flex-col overflow-hidden rounded-2xl ${resizing ? "pointer-events-none" : ""}`}
      >
      <div className="flex items-center gap-1 border-b border-line px-1.5 py-1.5">
        <div role="tablist" aria-label={t("Вкладки браузера")} className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {state.tabs.map((tab) => {
            const selected = tab.id === activeTab?.id
            return (
              <div
                key={tab.id}
                className={`flex h-7 min-w-0 max-w-[168px] shrink-0 items-center gap-1 rounded-md border pl-1.5 pr-0.5 ${
                  selected
                    ? "border-line bg-white/[0.07] text-text"
                    : "border-transparent bg-white/[0.02] text-faint hover:text-text"
                }`}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => activateBrowserTab(tab.id)}
                  title={tab.url || tabLabel(tab)}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-[10.5px]"
                >
                  {loading[tab.id] ? <Loader2 size={10} className="shrink-0 animate-spin text-accent" /> : <Favicon src={tab.favicon} />}
                  <span className="truncate">{tabLabel(tab)}</span>
                </button>
                <button
                  type="button"
                  onClick={() => closeBrowserTab(tab.id)}
                  aria-label={t("Закрыть вкладку")}
                  title={t("Закрыть вкладку")}
                  className="grid size-5 shrink-0 place-items-center rounded text-faint transition-colors hover:bg-white/10 hover:text-text"
                >
                  <X size={10} />
                </button>
              </div>
            )
          })}
        </div>
        <button
          type="button"
          onClick={() => newBrowserTab()}
          aria-label={t("Новая вкладка")}
          title={t("Новая вкладка")}
          className="grid size-7 shrink-0 place-items-center rounded-md text-faint transition-colors hover:bg-white/[0.07] hover:text-text"
        >
          <Plus size={13} />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("Закрыть браузер")}
          title={t("Закрыть браузер")}
          className="grid size-7 shrink-0 place-items-center rounded-md text-faint transition-colors hover:bg-white/[0.07] hover:text-text"
        >
          <X size={13} />
        </button>
      </div>

      <div className="flex items-center gap-1 border-b border-line px-1.5 py-1.5">
        <button
          type="button"
          onClick={back}
          disabled={!electron}
          aria-label={t("Назад")}
          title={t("Назад")}
          className="grid size-7 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-white/[0.06] hover:text-text disabled:opacity-35"
        >
          <ArrowLeft size={13} />
        </button>
        <button
          type="button"
          onClick={forward}
          disabled={!electron}
          aria-label={t("Вперёд")}
          title={t("Вперёд")}
          className="grid size-7 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-white/[0.06] hover:text-text disabled:opacity-35"
        >
          <ArrowRight size={13} />
        </button>
        <button
          type="button"
          onClick={reload}
          aria-label={t("Обновить")}
          title={t("Обновить")}
          className="grid size-7 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-white/[0.06] hover:text-text"
        >
          <RefreshCw size={12} className={activeLoading ? "animate-spin" : ""} />
        </button>
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault()
              navigate(draft)
              setDraft(normalizeAddress(draft))
            }
            if (event.key === "Escape") {
              event.preventDefault()
              setDraft(activeTab?.url ?? "")
            }
          }}
          onFocus={(event) => event.currentTarget.select()}
          aria-label={t("Адрес страницы")}
          placeholder={t("Адрес или поиск")}
          className="h-7 min-w-0 flex-1 rounded-md border border-line-field bg-white/[0.04] px-2 font-mono text-[10.5px] text-text outline-none placeholder:text-faint focus:border-accent/50"
        />
        <button
          type="button"
          onClick={() => activeTab?.url && window.open(activeTab.url, "_blank")}
          disabled={!activeTab?.url}
          aria-label={t("В браузере")}
          title={t("Открыть в системном браузере")}
          className="grid size-7 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-white/[0.06] hover:text-text disabled:opacity-35"
        >
          <ExternalLink size={12} />
        </button>
      </div>

      <div className="relative min-h-0 flex-1 bg-[#0b0910]">
        {!activeTab?.url && (
          <div className="grid h-full place-items-center p-6 text-center">
            <div>
              <Globe size={22} className="mx-auto text-faint" />
              <p className="mt-2.5 text-[12px] leading-relaxed text-muted">
                {t("Введи адрес — страница откроется здесь, а входы сохранятся.")}
              </p>
              <p className="mt-1 font-mono text-[10.5px] text-faint">
                {electron ? t("ссылки из чата открываются этой панелью") : t("в браузере доступен только просмотр")}
              </p>
              {electron && (
                <p className="mt-0.5 font-mono text-[10.5px] text-faint">
                  {t("агент тоже может открывать и читать страницы здесь")}
                </p>
              )}
            </div>
          </div>
        )}

        {state.tabs
          .filter((tab) => tab.url && mounted.includes(tab.id))
          .map((tab) => (
            <TabPage
              key={tab.id}
              tab={tab}
              active={tab.id === activeTab?.id}
              electron={electron}
              onURL={onURL}
              onTitle={onTitle}
              onFavicon={onFavicon}
              onLoading={onLoading}
              onError={onError}
            />
          ))}

        {activeFailure && (
          <div className="absolute inset-x-3 bottom-3 flex items-start gap-2 rounded-lg border border-bad/30 bg-[#1a0d12]/95 px-3 py-2 text-[11px] text-bad">
            <TriangleAlert size={12} className="mt-0.5 shrink-0" />
            <span className="min-w-0 flex-1">{activeFailure}</span>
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
      </aside>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t("Изменить ширину браузера")}
        aria-valuenow={Math.round(width)}
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={clampWidth(9999)}
        tabIndex={0}
        title={t("Потяни, чтобы изменить ширину · двойной клик — сбросить")}
        onPointerDown={startResize}
        onPointerMove={moveResize}
        onPointerUp={endResize}
        onPointerCancel={endResize}
        onKeyDown={resizeByKey}
        onDoubleClick={resetWidth}
        className="group absolute inset-y-0 -left-2 z-20 w-4 cursor-col-resize touch-none select-none outline-none"
      >
        <span
          className={`absolute inset-y-2 left-1/2 w-[3px] -translate-x-1/2 rounded-full transition-colors ${
            resizing ? "bg-accent/80" : "bg-transparent group-hover:bg-accent/60 group-focus-visible:bg-accent/60"
          }`}
        />
      </div>
    </div>
  )
}
