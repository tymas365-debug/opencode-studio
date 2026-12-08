import { useEffect, useMemo, useRef, useState } from "react"
import { Columns2, Search } from "lucide-react"
import type { SessionInfo } from "../lib/types"
import { relativeTime } from "../lib/format"
import { t } from "../lib/i18n"
import { Overlay } from "./Overlay"


export function SplitPicker({
  open,
  onClose,
  sessions,
  activeID,
  onPick,
}: {
  open: boolean
  onClose: () => void
  sessions: SessionInfo[]
  activeID: string | null
  onPick: (sessionID: string) => void
}) {
  const [query, setQuery] = useState("")
  const options = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    if (open) setQuery("")
  }, [open])

  const list = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return sessions
      .filter((session) => session.id !== activeID)
      .filter((session) => (needle ? (session.title ?? "").toLowerCase().includes(needle) : true))
      .slice(0, 60)
  }, [activeID, query, sessions])

  return (
    <Overlay
      open={open}
      onClose={onClose}
      label={t("Вторая сессия рядом")}
      width={540}
      top={12}
      maxHeight={70}
      icon={<Columns2 size={15} />}
      title={t("Вторая сессия рядом")}
      hint={<span className="font-mono text-[10.5px] text-faint">{t("обе работают одновременно")}</span>}
    >
      <label className="relative flex shrink-0 items-center">
        <Search size={13} className="pointer-events-none absolute left-2.5 text-faint" />
        <input
          data-autofocus
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("Найти сессию")}
          aria-label={t("Найти сессию")}
          className="h-8 w-full rounded-lg border border-line-field bg-white/[0.04] pl-7 pr-2 text-[11.5px] text-text outline-none placeholder:text-faint focus:border-accent/50"
        />
      </label>

      <div role="listbox" aria-label={t("Сессии")} className="mt-2 min-h-0 flex-1 overflow-y-auto rounded-xl border border-line">
        {list.map((session, index) => (
          <button
            key={session.id}
            ref={(node) => {
              options.current[index] = node
            }}
            type="button"
            role="option"
            aria-selected={session.id === activeID}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault()
                options.current[Math.min(list.length - 1, index + 1)]?.focus()
              } else if (event.key === "ArrowUp") {
                event.preventDefault()
                options.current[Math.max(0, index - 1)]?.focus()
              } else if (event.key === "Home") {
                event.preventDefault()
                options.current[0]?.focus()
              } else if (event.key === "End") {
                event.preventDefault()
                options.current[list.length - 1]?.focus()
              }
            }}
            onClick={() => {
              onPick(session.id)
              onClose()
            }}
            className={`flex w-full items-center gap-2 border-b border-line/50 px-3 py-2 text-left transition-colors last:border-0 hover:bg-white/[0.05] ${
              session.id === activeID ? "bg-white/[0.06]" : ""
            }`}
          >
            <span className="min-w-0 flex-1 truncate text-[12px] text-text/85">
              {session.title?.trim() || t("Без названия")}
            </span>
            <span className="shrink-0 font-mono text-[10px] text-faint">{relativeTime(session.time.updated)}</span>
          </button>
        ))}
        {list.length === 0 && <p className="px-3 py-8 text-center text-[11.5px] text-faint">{t("Ничего не найдено")}</p>}
      </div>
    </Overlay>
  )
}
