import { Component, type ReactNode } from "react"
import { TriangleAlert } from "lucide-react"
import { t } from "../lib/i18n"

/**
 * A blank window is the one failure a user cannot diagnose. This catches a
 * render crash, says what happened and offers a reload — the session itself
 * lives in the OpenCode service, so a reload loses nothing.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error) {
    try {
      // Keep the last failure readable after a reload, without a log service.
      window.localStorage.setItem(
        "ocstudio.lastCrash",
        JSON.stringify({ at: Date.now(), message: error.message, stack: error.stack?.slice(0, 4000) }),
      )
    } catch {
      /* private mode */
    }
  }

  render() {
    if (!this.state.error) return this.props.children

    return (
      <div className="grid min-h-dvh place-items-center bg-[#07070c] px-6 text-text">
        <div className="w-full max-w-[560px] rounded-2xl border border-line bg-white/[0.03] p-6">
          <div className="flex items-center gap-2 text-bad">
            <TriangleAlert size={16} />
            <span className="text-[13px] font-medium">{t("Интерфейс остановился")}</span>
          </div>
          <p className="mt-3 text-[12.5px] leading-relaxed text-muted">
            {t(" Сессия и работа агента живут в сервисе OpenCode и никуда не пропали. Перезагрузи окно — студия подключится обратно. ")}
          </p>
          <pre className="mt-3 max-h-40 overflow-auto rounded-lg border border-line bg-black/40 px-3 py-2 font-mono text-[11px] text-bad/80">
            {this.state.error.message}
          </pre>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-8 rounded-lg bg-accent px-3.5 text-[12px] font-medium text-on-accent"
            >
              {t("Перезагрузить")}
            </button>
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              className="h-8 rounded-lg border border-line px-3.5 text-[12px] text-muted transition-colors hover:text-text"
            >
              {t("Попробовать снова")}
            </button>
            <button
              type="button"
              onClick={() => {
                try {
                  window.localStorage.removeItem("ocstudio.lastCrash")
                } catch {
                  /* private mode */
                }
                window.location.reload()
              }}
              className="h-8 rounded-lg border border-line px-3.5 text-[12px] text-muted transition-colors hover:text-text"
            >
              {t("Сбросить экран и перезагрузить")}
            </button>
          </div>
        </div>
      </div>
    )
  }
}
