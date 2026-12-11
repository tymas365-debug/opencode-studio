import { NotebookPen, Plus, Search } from "lucide-react"
import type { Connection } from "../lib/types"
import { t, useLang } from "../lib/i18n"
import { shortcut } from "../lib/keys"


interface HeaderProps {
  index: string
  eyebrow: string
  title: string
  subtitle: string
  connection: Connection
  query: string
  onQuery: (value: string) => void
  searchPlaceholder: string
  searchable?: boolean
  actionLabel?: string
  onAction?: () => void
  onPalette?: () => void
  onNote?: () => void
  children?: React.ReactNode
}

// Tone is static; the label is translated at render time so a language switch needs no reload.
const STATUS_TONE: Record<Connection, { tone: string; dot: string }> = {
  online: { tone: "text-ok", dot: "bg-ok" },
  connecting: { tone: "text-warn", dot: "bg-warn" },
  offline: { tone: "text-bad", dot: "bg-bad" },
}
const STATUS_LABEL: Record<Connection, string> = {
  online: "в сети",
  connecting: "связь",
  offline: "не в сети",
}

export function Header({
  index,
  eyebrow,
  title,
  subtitle,
  connection,
  query,
  onQuery,
  searchPlaceholder,
  searchable = true,
  actionLabel,
  onAction,
  onPalette,
  onNote,
  children,
}: HeaderProps) {
  useLang()
  const status = { ...STATUS_TONE[connection], label: t(STATUS_LABEL[connection]) }

  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 px-6 pb-5 pt-6 xl:px-8">
      <div className="min-w-0">
        <div className="eyebrow flex items-center gap-2">
          <span className="text-accent/80">{index}</span>
          <span className="h-px w-4 bg-line" />
          {eyebrow}
        </div>
        <h1 className="mt-2 font-display text-[30px] font-semibold leading-none tracking-[-0.02em] text-text">
          {title}
        </h1>
        <p className="mt-2 max-w-[62ch] text-[12.5px] leading-relaxed text-muted">{subtitle}</p>
      </div>

      <div className="flex items-center gap-2">
        {searchable && (
          <label className="group relative hidden items-center sm:flex">
            <Search size={14} className="pointer-events-none absolute left-3 text-faint" />
            <input
              value={query}
              onChange={(event) => onQuery(event.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="h-9 w-[200px] rounded-xl border border-line-field bg-white/[0.04] pl-8 pr-14 text-[12.5px] text-text outline-none transition-colors duration-150 placeholder:text-faint focus:border-accent/60 focus:bg-white/[0.07] lg:w-[240px]"
            />
            <button
              type="button"
              onClick={onPalette}
              title={t("Командная палитра: {key}", { key: `${shortcut("K")} / Alt+K` })}
              aria-label={t("Открыть командную палитру")}
              className="absolute right-2 rounded-md border border-line bg-black/30 px-1.5 py-0.5 font-mono text-[10.5px] text-faint transition-colors hover:border-line-strong hover:text-text"
            >
              {shortcut("K")}
            </button>
          </label>
        )}
        {onNote && (
          <button
            type="button"
            onClick={onNote}
            title={t("Блокнот · {key}", { key: shortcut("Alt+N") })}
            aria-label={t("Блокнот")}
            className="grid size-9 place-items-center rounded-xl border border-line bg-white/[0.04] text-muted transition-colors hover:border-white/25 hover:text-text"
          >
            <NotebookPen size={15} />
          </button>
        )}

        <span
          role="status"
          className={`hidden h-9 items-center gap-1.5 rounded-xl border border-line bg-white/[0.03] px-2.5 font-mono text-[11px] uppercase tracking-[0.14em] md:flex ${status.tone}`}
        >          <span aria-hidden="true" className={`size-1.5 rounded-full ${status.dot}`} />
          {status.label}
          <span className="sr-only">{t("Сервис OpenCode: {status}", { status: connection })}</span>
        </span>

        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="flex h-9 items-center gap-1.5 rounded-xl bg-accent px-4 text-[12.5px] font-medium text-on-accent shadow-[0_8px_24px_-10px_rgba(255,61,110,0.95)] transition-[transform,filter] duration-200 hover:-translate-y-px hover:brightness-110 active:translate-y-0"
          >
            <Plus size={15} strokeWidth={2.4} />
            {actionLabel}
          </button>
        )}
        {children}
      </div>
    </header>
  )
}

