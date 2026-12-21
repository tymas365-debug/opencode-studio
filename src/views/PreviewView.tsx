import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ArrowLeft, ArrowRight, ExternalLink, Loader2, MousePointerClick, RefreshCw, Send, TriangleAlert } from "lucide-react"
import { t } from "../lib/i18n"
import { local } from "../lib/local"
import type { Studio } from "../hooks/useStudio"


interface Picked {
  url: string
  selector: string
  html: string
  text: string
  width: number
  height: number
  style: string
}

interface LogLine {
  level: number
  message: string
}

const PICK_SCRIPT = `
new Promise((resolve) => {
  const selectorOf = (node) => {
    const parts = [];
    let current = node;
    for (let depth = 0; current && current.nodeType === 1 && depth < 4; depth += 1) {
      let part = current.tagName.toLowerCase();
      if (current.id) part += '#' + current.id;
      else if (current.classList && current.classList.length) part += '.' + [...current.classList].slice(0, 2).join('.');
      parts.unshift(part);
      current = current.parentElement;
    }
    return parts.join(' > ');
  };
  const done = (value) => {
    document.removeEventListener('click', onClick, true);
    document.documentElement.style.cursor = '';
    resolve(value);
  };
  const onClick = (event) => {
    event.preventDefault();
    event.stopPropagation();
    const el = event.target;
    if (!el || el.nodeType !== 1) return done(null);
    const rect = el.getBoundingClientRect();
    const computed = getComputedStyle(el);
    const props = ['display','position','color','background-color','font-family','font-size','font-weight','line-height','padding','margin','border','border-radius','gap','width','height','flex-direction','align-items','justify-content'];
    done({
      url: location.href,
      selector: selectorOf(el),
      html: el.outerHTML.slice(0, 500),
      text: (el.innerText || el.textContent || '').trim().slice(0, 240),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      style: props.map((name) => name + ': ' + computed.getPropertyValue(name)).join('; '),
    });
  };
  document.addEventListener('click', onClick, true);
  document.documentElement.style.cursor = 'crosshair';
  setTimeout(() => done(null), 90000);
})
`

const RECORD_START = `
(() => {
  const selectorOf = (node) => {
    const parts = [];
    let current = node;
    for (let depth = 0; current && current.nodeType === 1 && depth < 4; depth += 1) {
      let part = current.tagName.toLowerCase();
      if (current.id) part += '#' + current.id;
      else if (current.classList && current.classList.length) part += '.' + [...current.classList].slice(0, 2).join('.');
      parts.unshift(part);
      current = current.parentElement;
    }
    return parts.join(' > ');
  };
  window.__studioRecorded = [];
  const handler = (event) => {
    const el = event.target;
    if (!el || el.nodeType !== 1) return;
    const input = event.type === 'change' && ('value' in el) && /^(input|textarea|select)$/i.test(el.tagName);
    if (input) window.__studioRecorded.push({ type: 'input', selector: selectorOf(el), value: String(el.value ?? '') });
    else if (event.type === 'click') window.__studioRecorded.push({ type: 'click', selector: selectorOf(el) });
  };
  window.__studioRecorder = handler;
  document.addEventListener('click', handler, true);
  document.addEventListener('change', handler, true);
  return true;
})()
`

const RECORD_STOP = `
(() => {
  const handler = window.__studioRecorder;
  if (handler) {
    document.removeEventListener('click', handler, true);
    document.removeEventListener('change', handler, true);
  }
  window.__studioRecorder = null;
  return window.__studioRecorded || [];
})()
`

interface RecordedStep {
  type: "click" | "input"
  selector: string
  value?: string
}

function replayScript(steps: RecordedStep[]): string {
  return `(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    let done = 0;
    for (const step of ${JSON.stringify(steps)}) {
      const el = document.querySelector(step.selector);
      if (!el) continue;
      if (step.type === 'input') {
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, step.value ?? ''); else el.value = step.value ?? '';
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        el.click();
      }
      done += 1;
      await sleep(350);
    }
    return done;
  })()`
}

export function PreviewView({ onSendToAgent, studio }: { onSendToAgent: (text: string) => void; studio?: Studio }) {
  const [url, setUrl] = useState("https://www.google.com/")
  const [loading, setLoading] = useState(false)
  const [ready, setReady] = useState(false)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [logs, setLogs] = useState<LogLine[]>([])
  const [failure, setFailure] = useState<string | null>(null)
  const [autoRefresh, setAutoRefresh] = useState(false)
  const [recording, setRecording] = useState(false)
  const [recordNote, setRecordNote] = useState<string | null>(null)
  const [recordedCount, setRecordedCount] = useState(() => {
    try {
      const parsed = JSON.parse(window.localStorage.getItem("ocstudio.recordedScenario") || "[]")
      return Array.isArray(parsed) ? parsed.length : 0
    } catch {
      return 0
    }
  })
  const [history, setHistory] = useState<string[]>(() => {
    try {
      const parsed = JSON.parse(window.localStorage.getItem("ocstudio.previewHistory") || "[]")
      return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string").slice(0, 12) : []
    } catch {
      return []
    }
  })
  // The browser build has no webview events, so the iframe reports its own load state.
  const [frame, setFrame] = useState<"idle" | "ready" | "error">("idle")
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop")
  const [ports, setPorts] = useState<{ port: number; url: string }[] | null>(null)
  const [previewNote, setPreviewNote] = useState<string | null>(null)
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<Harness | null>(null)
  const isElectron = typeof window !== "undefined" && Boolean(window.studio)

  // The agent's studio_ui tools (and artifact cards) open pages through this event.
  useEffect(() => {
    const onUrl = (event: Event) => {
      const target = String((event as CustomEvent<{ detail?: string }>).detail || "").trim()
      if (target) setUrl(target)
    }
    window.addEventListener("studio:preview-url", onUrl)
    return () => window.removeEventListener("studio:preview-url", onUrl)
  }, [])

  useEffect(() => {
    setFrame("idle")
  }, [url])

  // Remember opened pages and keep live-reloading local dev servers if asked.
  useEffect(() => {
    const clean = url.trim()
    if (!/^https?:\/\//i.test(clean)) return
    setHistory((current) => {
      const next = [clean, ...current.filter((item) => item !== clean)].slice(0, 12)
      try {
        window.localStorage.setItem("ocstudio.previewHistory", JSON.stringify(next))
      } catch {
        /* private mode */
      }
      return next
    })
  }, [url])

  useEffect(() => {
    if (!autoRefresh || !isElectron) return
    const timer = window.setInterval(() => {
      try {
        view.current?.reload()
      } catch {
        /* the page is not ready yet */
      }
    }, 3000)
    return () => window.clearInterval(timer)
  }, [autoRefresh, isElectron, url])

  const links = useMemo(() => {
    const found: string[] = []
    const messages = studio?.messages ?? []
    for (const message of messages.slice(-60)) {
      const text =
        message.type === "user"
          ? message.text ?? ""
          : (message.content ?? [])
              .filter((part) => part.type === "text" && part.text)
              .map((part) => part.text ?? "")
              .join("\n")
      for (const match of text.matchAll(/https?:\/\/[^\s)<>"']+/g)) {
        const link = match[0].replace(/[.,;:]+$/, "")
        if (!found.includes(link)) found.push(link)
      }
    }
    return found.slice(0, 12)
  }, [studio?.messages])

  // The guest is created imperatively: <webview> is not part of React's JSX types.
  useEffect(() => {
    const container = host.current
    if (!container || !isElectron) return
    setReady(false)
    setLogs([])
    setFailure(null)
    setLoading(true)

    const element = document.createElement("webview") as unknown as Harness
    element.setAttribute("src", url)
    // Preview pages live in their own profile and never share cookies with the app.
    element.setAttribute("partition", "persist:studio-preview")
    element.style.cssText = "display:flex;width:100%;height:100%;border:0;background:#0b0910"
    container.replaceChildren(element as unknown as Node)
    view.current = element

    const onReady = () => {
      setReady(true)
      setLoading(false)
    }
    const onFail = (event: Event) => {
      const detail = event as unknown as { errorDescription?: string; validatedURL?: string }
      setFailure(detail.errorDescription || t("страница не открылась"))
      setLoading(false)
    }
    const onConsole = (event: Event) => {
      const detail = event as unknown as { level?: number; message?: string }
      const message = String(detail.message ?? "")
      // Electron adds a security warning to every page without a CSP; it is noise here.
      if (message.includes("Electron Security Warning")) return
      setLogs((current) => [...current.slice(-49), { level: detail.level ?? 0, message }])
    }

    element.addEventListener("dom-ready", onReady)
    element.addEventListener("did-fail-load", onFail)
    element.addEventListener("console-message", onConsole)
    return () => {
      element.removeEventListener("dom-ready", onReady)
      element.removeEventListener("did-fail-load", onFail)
      element.removeEventListener("console-message", onConsole)
      element.remove()
      view.current = null
    }
  }, [isElectron, url])

  const pick = useCallback(async () => {
    const guest = view.current
    if (!guest) return
    setPicked(null)
    try {
      const result = (await guest.executeJavaScript(PICK_SCRIPT)) as Picked | null
      if (result) setPicked(result)
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : t("не удалось выбрать элемент"))
    }
  }, [])

  const send = (text: string) => {
    onSendToAgent(text)
  }

  const pickedText = picked
    ? [
        `Элемент на странице ${picked.url}`,
        `селектор: ${picked.selector}`,
        `размер: ${picked.width}×${picked.height}`,
        picked.text ? `текст: «${picked.text.replace(/\s+/g, " ")}»` : "",
        `разметка: ${picked.html.replace(/\s+/g, " ").slice(0, 300)}`,
        `стили: ${picked.style}`,
      ]
        .filter(Boolean)
        .join("\n")
    : ""

  const errorLogs = logs.filter((line) => line.level >= 2)

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 px-6 pb-5 xl:px-8">
      <section className="glass flex flex-wrap items-center gap-2 rounded-2xl px-3 py-2">
        <button
          type="button"
          onClick={() => view.current?.goBack()}
          aria-label={t("Назад")}
          className="grid size-7 shrink-0 place-items-center rounded-md border border-line text-muted transition-colors hover:text-text"
        >
          <ArrowLeft size={12} />
        </button>
        <button
          type="button"
          onClick={() => view.current?.goForward()}
          aria-label={t("Вперёд")}
          className="grid size-7 shrink-0 place-items-center rounded-md border border-line text-muted transition-colors hover:text-text"
        >
          <ArrowRight size={12} />
        </button>
        <button
          type="button"
          onClick={() => {
            if (view.current) view.current.reload()
            else setUrl((current) => `${current}`)
          }}
          aria-label={t("Обновить")}
          className="grid size-7 shrink-0 place-items-center rounded-md border border-line text-muted transition-colors hover:text-text"
        >
          <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
        </button>

        <input
          data-testid="preview-url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") setUrl((current) => current.trim())
          }}
          aria-label={t("Адрес страницы")}
          className="h-8 min-w-0 flex-1 rounded-lg border border-line-field bg-white/[0.04] px-2.5 font-mono text-[11.5px] text-text outline-none placeholder:text-faint focus:border-accent/50"
        />
        <button
          type="button"
          onClick={() => setUrl((current) => current.trim())}
          className="h-8 shrink-0 rounded-lg border border-line px-2.5 text-[11.5px] text-muted transition-colors hover:text-text"
        >
          {t("открыть")}
        </button>
        <button
          type="button"
          onClick={() => window.open(url, "_blank")}
          aria-label={t("В браузере")}
          className="grid size-7 shrink-0 place-items-center rounded-md border border-line text-muted transition-colors hover:text-text"
        >
          <ExternalLink size={12} />
        </button>

        <button
          type="button"
          data-testid="preview-find-ports"
          title={t("Найти локальные dev-серверы на этом компьютере")}
          onClick={() =>
            void local
              .previewPorts()
              .then((answer) => {
                setPorts(answer.found ?? [])
                if (answer.found?.length) setPreviewNote(t("Найдены локальные сайты: {list}", { list: answer.found.map((item) => item.port).join(", ") }))
                else setPreviewNote(t("Локальных сайтов не найдено"))
              })
              .catch((cause) => setPreviewNote(cause instanceof Error ? cause.message : String(cause)))
          }
          className="h-8 shrink-0 rounded-lg border border-line px-2.5 text-[11.5px] text-muted transition-colors hover:border-white/25 hover:text-text"
        >
          {t("найти сайт")}
        </button>
        <div className="flex shrink-0 overflow-hidden rounded-lg border border-line">
          {(["desktop", "mobile"] as const).map((size) => (
            <button
              key={size}
              type="button"
              data-testid={`preview-viewport-${size}`}
              onClick={() => setViewport(size)}
              className={`h-8 px-2 text-[10.5px] transition-colors ${viewport === size ? "bg-accent/15 text-accent" : "text-faint hover:text-text"}`}
            >
              {size === "desktop" ? "ПК" : t("телефон")}
            </button>
          ))}
        </div>
        <button
          type="button"
          data-testid="preview-artifact"
          onClick={() =>
            void local
              .publishArtifact({ title: url, url })
              .then((answer) => setPreviewNote(answer.ok ? t("Страница сохранена как артефакт — открой вкладку Автономия → Артефакты") : answer.error || "error"))
              .catch((cause) => setPreviewNote(cause instanceof Error ? cause.message : String(cause)))
          }
          className="h-8 shrink-0 rounded-lg border border-line px-2.5 text-[11.5px] text-muted transition-colors hover:border-white/25 hover:text-text"
        >
          {t("в артефакты")}
        </button>
        {isElectron && (
          <button
            type="button"
            data-testid="preview-screenshot"
            onClick={() => {
              const guest = view.current
              if (!guest?.capturePage) return
              void guest
                .capturePage()
                .then((image) => local.uploadMedia(image.toDataURL(), "preview.png"))
                .then((answer) => {
                  if (answer.ok && answer.file) send(`Скриншот страницы ${url}: ${answer.file}\n\nПосмотри скриншот и скажи, что поправить.`)
                })
                .catch((cause) => setPreviewNote(cause instanceof Error ? cause.message : String(cause)))
            }}
            className="h-8 shrink-0 rounded-lg border border-line px-2.5 text-[11.5px] text-muted transition-colors hover:border-white/25 hover:text-text"
          >
            {t("снимок")}
          </button>
        )}
        <button
          type="button"
          onClick={() => void pick()}
          disabled={!isElectron}
          title={isElectron ? t("Кликни по элементу на странице") : t("Выбор элемента доступен в установленном приложении")}
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-accent/35 bg-accent/10 px-2.5 text-[11.5px] text-accent transition-colors hover:bg-accent/15 disabled:opacity-40"
        >
          <MousePointerClick size={12} />
          {t("выбрать элемент")}
        </button>

        {isElectron && (
          <>
            <button
              type="button"
              onClick={async () => {
                const guest = view.current
                if (!guest) return
                try {
                  if (!recording) {
                    await guest.executeJavaScript(RECORD_START)
                    setRecording(true)
                    setRecordNote(t("Запись идёт: кликай и вводи текст на странице"))
                  } else {
                    const steps = (await guest.executeJavaScript(RECORD_STOP)) as RecordedStep[]
                    const list = Array.isArray(steps) ? steps : []
                    try {
                      window.localStorage.setItem("ocstudio.recordedScenario", JSON.stringify(list))
                    } catch {
                      /* private mode */
                    }
                    setRecordedCount(list.length)
                    setRecording(false)
                    setRecordNote(t("Записано шагов: {n}", { n: list.length }))
                  }
                } catch (cause) {
                  setRecording(false)
                  setRecordNote(cause instanceof Error ? cause.message : t("Не удалось записать сценарий"))
                }
              }}
              className={`flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] transition-colors ${
                recording
                  ? "border-bad/50 bg-bad/15 text-bad"
                  : "border-line bg-white/[0.04] text-muted hover:border-white/25 hover:text-text"
              }`}
            >
              {recording ? t("Стоп запись") : t("Записать")}
            </button>
            <button
              type="button"
              disabled={recordedCount === 0}
              onClick={async () => {
                const guest = view.current
                if (!guest) return
                try {
                  const raw = JSON.parse(window.localStorage.getItem("ocstudio.recordedScenario") || "[]") as RecordedStep[]
                  if (!Array.isArray(raw) || raw.length === 0) return
                  const done = (await guest.executeJavaScript(replayScript(raw))) as number
                  setRecordNote(t("Повторено шагов: {n}", { n: Number(done) || 0 }))
                } catch (cause) {
                  setRecordNote(cause instanceof Error ? cause.message : t("Не удалось повторить сценарий"))
                }
              }}
              className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-white/[0.04] px-2.5 text-[11.5px] text-muted transition-colors hover:border-white/25 hover:text-text disabled:opacity-40"
            >
              {t("Повторить")}{recordedCount > 0 ? ` (${recordedCount})` : ""}
            </button>
          </>
        )}
      </section>

      {recordNote && (
        <div className="rounded-xl border border-line bg-white/[0.03] px-3 py-2 text-[11px] text-muted">{recordNote}</div>
      )}
      {previewNote && (
        <div className="rounded-xl border border-line bg-white/[0.03] px-3 py-2 text-[11px] text-muted" data-testid="preview-note">
          {previewNote}
          {ports && ports.length > 0 && (
            <span className="ml-2 inline-flex flex-wrap gap-1.5">
              {ports.map((item) => (
                <button key={item.port} type="button" onClick={() => setUrl(item.url)} className="rounded border border-accent/35 px-1.5 py-0.5 font-mono text-[10px] text-accent">
                  :{item.port}
                </button>
              ))}
            </span>
          )}
        </div>
      )}

      <div className="flex min-h-0 flex-1 gap-3">
        <section className="glass relative min-h-0 flex-1 overflow-hidden rounded-2xl">
          <div ref={host} className={`h-full w-full ${viewport === "mobile" ? "mx-auto max-w-[390px]" : ""}`} />
          {!isElectron && (
            <>
              <iframe
                key={url}
                src={url}
                title={t("Предпросмотр")}
                className={`h-full w-full border-0 bg-white ${viewport === "mobile" ? "mx-auto block max-w-[390px]" : ""}`}
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                onError={() => setFrame("error")}
                onLoad={() => setFrame("ready")}
              />
              {frame === "error" && (
                <div className="absolute inset-0 grid place-items-center bg-[#0b0910]/95 p-6 text-center">
                  <div>
                    <p className="text-[13px] text-text">{t("Страница не загрузилась")}</p>
                    <p className="mx-auto mt-1.5 max-w-[44ch] text-[11.5px] leading-relaxed text-faint">
                      {t("Проверь адрес и то, что сервер отвечает. Пустое поле здесь значит, что сайт отказал в загрузке внутри окна.")}
                    </p>
                  </div>
                </div>
              )}
            </>
          )}
          {!ready && isElectron && (
            <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/30">
              {loading ? <Loader2 size={18} className="animate-spin text-accent" /> : null}
            </div>
          )}
          {failure && (
            <div className="absolute bottom-3 left-3 right-3 flex items-center gap-2 rounded-lg border border-bad/30 bg-[#1a0d12]/95 px-3 py-2 text-[11.5px] text-bad">
              <TriangleAlert size={12} />
              <span className="min-w-0 flex-1 truncate">{failure}</span>
            </div>
          )}
        </section>

        <aside className="glass flex w-[320px] shrink-0 flex-col rounded-2xl">
          <div className="border-b border-line px-3 py-2.5">
            <div className="eyebrow">{t("контекст страницы")}</div>
            <div className="mt-1 font-mono text-[10.5px] text-faint">
              {isElectron ? t("клик по элементу даёт селектор и стили") : t("в браузере доступен только просмотр")}
            </div>
          </div>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
            {!picked && <p className="py-6 text-center text-[11.5px] text-faint">{t("Пока ничего не выбрано.")}</p>}
            {picked && (
              <div className="rounded-xl border border-line bg-white/[0.02] p-2.5">
                <div className="truncate font-mono text-[10.5px] text-accent" title={picked.selector}>
                  {picked.selector}
                </div>
                <div className="mt-1 font-mono text-[10.5px] text-faint">
                  {picked.width}×{picked.height}
                </div>
                {picked.text && <p className="mt-1.5 line-clamp-3 text-[11px] text-text/75">{picked.text}</p>}
                <pre className="mt-1.5 max-h-24 overflow-auto rounded-md bg-black/40 p-1.5 font-mono text-[10.5px] leading-relaxed text-muted">
                  {picked.style}
                </pre>
                <div className="mt-2 flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => send(pickedText)}
                    className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md bg-accent px-2 text-[10.5px] font-medium text-on-accent"
                  >
                    <Send size={10} />
                    {t("в чат")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPicked(null)}
                    className="h-7 rounded-md border border-line px-2 text-[10.5px] text-muted hover:text-text"
                  >
                    {t("сброс")}
                  </button>
                </div>
              </div>
            )}

            <label className="flex items-center gap-2 rounded-lg border border-line bg-white/[0.02] px-2 py-1.5 text-[11px] text-muted">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(event) => setAutoRefresh(event.target.checked)}
                className="accent-[var(--color-accent)]"
              />
              {t("Автообновление каждые 3 секунды (для локального сайта)")}
            </label>

            {history.length > 0 && (
              <div>
                <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-faint">{t("Сохранённые страницы")}</div>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {history.slice(0, 8).map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setUrl(item)}
                      title={item}
                      className={`max-w-full truncate rounded-md border px-2 py-0.5 font-mono text-[10px] transition-colors ${
                        url === item ? "border-accent/40 bg-accent/10 text-accent" : "border-line text-muted hover:text-text"
                      }`}
                    >
                      {item.replace(/^https?:\/\//, "").slice(0, 42)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {links.length > 0 && (
              <div>
                <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-faint">{t("Ссылки из чата")}</div>
                <div className="mt-1.5 flex flex-col gap-1">
                  {links.slice(0, 8).map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setUrl(item)}
                      title={item}
                      className="truncate rounded-md border border-line px-2 py-1 text-left font-mono text-[10px] text-muted transition-colors hover:border-white/25 hover:text-text"
                    >
                      {item.replace(/^https?:\/\//, "")}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-faint">
                  {t("ошибки консоли")} · {errorLogs.length}
                </span>
                {errorLogs.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      send(
                        [
                          `Ошибки консоли на ${url}:`,
                          ...errorLogs.map((line) => `- ${line.message}`),
                          "",
                          "Разберись, почему страница ругается, и исправь.",
                        ].join("\n"),
                      )
                    }
                    className="rounded-md border border-line px-1.5 py-0.5 text-[10.5px] text-muted hover:text-text"
                  >
                    {t("агенту")}
                  </button>
                )}
              </div>
              <div className="mt-1.5 space-y-1">
                {logs.slice(-8).reverse().map((line, index) => (
                  <div
                    key={index}
                    className={`truncate font-mono text-[10.5px] ${line.level >= 2 ? "text-bad/80" : "text-faint"}`}
                    title={line.message}
                  >
                    {line.message}
                  </div>
                ))}
                {logs.length === 0 && <p className="font-mono text-[10.5px] text-faint/60">{t("пока пусто")}</p>}
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}

interface Harness {
  setAttribute: (name: string, value: string) => void
  style: CSSStyleDeclaration
  addEventListener: (type: string, listener: (event: Event) => void) => void
  removeEventListener: (type: string, listener: (event: Event) => void) => void
  remove: () => void
  executeJavaScript: (code: string) => Promise<unknown>
  reload: () => void
  goBack: () => void
  goForward: () => void
  capturePage?: () => Promise<{ toDataURL: () => string }>
}
