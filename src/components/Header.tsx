import { useEffect, useRef } from "react"
import { Plus, Search } from "lucide-react"
import type { Connection } from "../lib/types"
import { t } from "../lib/i18n"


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
  children?: React.ReactNode
}

const STATUS: Record<Connection, { label: string; tone: string; dot: string }> = {
  online: { label: "live", tone: "text-ok", dot: "bg-ok" },
  connecting: { label: t("связь"), tone: "text-warn", dot: "bg-warn" },
  offline: { label: "offline", tone: "text-bad", dot: "bg-bad" },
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
  children,
}: HeaderProps) {
  const input = useRef<HTMLInputElement>(null)
  const status = STATUS[connection]

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        input.current?.focus()
        input.current?.select()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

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
              ref={input}
              value={query}
              onChange={(event) => onQuery(event.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="h-9 w-[190px] rounded-xl border border-line bg-white/[0.04] pl-8 pr-14 text-[12.5px] text-text outline-none transition-all duration-300 placeholder:text-faint focus:w-[270px] focus:border-white/20 focus:bg-white/[0.07]"
            />
            <kbd className="pointer-events-none absolute right-2.5 rounded-md border border-line bg-black/30 px-1.5 py-0.5 font-mono text-[9.5px] text-faint">
              ⌘K
            </kbd>
          </label>
        )}
        <span
          className={`hidden h-9 items-center gap-1.5 rounded-xl border border-line bg-white/[0.03] px-2.5 font-mono text-[10px] uppercase tracking-[0.14em] md:flex ${status.tone}`}
          title={t("Сервис OpenCode: {status}", { status: connection })}
        >
          <span className={`size-1.5 rounded-full ${status.dot}`} />
          {status.label}
        </span>

        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-[12.5px] font-medium text-on-accent shadow-[0_8px_24px_-10px_rgba(255,61,110,0.95)] transition-transform duration-200 hover:-translate-y-px hover:brightness-110 active:translate-y-0"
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

