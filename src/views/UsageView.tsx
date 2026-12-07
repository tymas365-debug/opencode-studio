import type { Studio } from "../hooks/useStudio"
import { compact, money, relativeTime } from "../lib/format"
import { t } from "../lib/i18n"


export function UsageView({ studio, query, onOpen }: { studio: Studio; query: string; onOpen: (id: string) => void }) {
  const needle = query.trim().toLowerCase()
  const sessions = studio.sessions
    .filter((session) => (needle ? (session.title ?? "").toLowerCase().includes(needle) : true))
    .sort((a, b) => b.time.updated - a.time.updated)

  const models = new Map(studio.models.map((model) => [`${model.providerID}:${model.id}`, model.name || model.modelID]))

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 xl:px-8">
      <section className="glass overflow-hidden rounded-2xl">
        <div className="grid grid-cols-[1fr_110px_80px_80px_90px_70px] gap-3 border-b border-line px-4 py-2.5 font-mono text-[9px] uppercase tracking-[0.14em] text-faint">
          <span>{t("сессия")}</span>
          <span className="hidden md:block">{t("модель")}</span>
          <span className="text-right">{t("вход")}</span>
          <span className="text-right">{t("выход")}</span>
          <span className="text-right">{t("кэш")}</span>
          <span className="text-right">{t("цена")}</span>
        </div>

        {sessions.map((session) => (
          <button
            key={session.id}
            type="button"
            onClick={() => onOpen(session.id)}
            className="grid w-full grid-cols-[1fr_110px_80px_80px_90px_70px] items-center gap-3 border-b border-line/50 px-4 py-2.5 text-left transition-colors last:border-0 hover:bg-white/[0.035]"
          >
            <span className="min-w-0">
              <span className="block truncate text-[12.5px] text-text/85">{session.title?.trim() || t("Без названия")}</span>
              <span className="block font-mono text-[9.5px] text-faint">{relativeTime(session.time.updated)}</span>
            </span>
            <span className="hidden truncate font-mono text-[10.5px] text-faint md:block">
              {session.model ? models.get(`${session.model.providerID}:${session.model.id}`) ?? session.model.id : "—"}
            </span>
            <span className="text-right font-mono text-[11px] text-muted">{compact(session.tokens?.input)}</span>
            <span className="text-right font-mono text-[11px] text-text/85">{compact(session.tokens?.output)}</span>
            <span className="text-right font-mono text-[11px] text-faint">{compact(session.tokens?.cache?.read)}</span>
            <span className="text-right font-mono text-[11px] text-muted">{money(session.cost)}</span>
          </button>
        ))}

        {sessions.length === 0 && <p className="px-4 py-12 text-center text-[12.5px] text-faint">{t("Нет данных за выбранный фильтр.")}</p>}

        <div className="grid grid-cols-[1fr_110px_80px_80px_90px_70px] items-center gap-3 border-t border-line bg-white/[0.025] px-4 py-3">
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-faint">{t("итого")}</span>
          <span />
          <span className="text-right font-mono text-[11.5px] text-text">{compact(studio.totals.input)}</span>
          <span className="text-right font-mono text-[11.5px] text-text">{compact(studio.totals.output)}</span>
          <span className="text-right font-mono text-[11.5px] text-ok">{compact(studio.totals.cache)}</span>
          <span className="text-right font-mono text-[11.5px] text-text">{money(studio.totals.cost)}</span>
        </div>
      </section>

      <p className="mt-3 px-1 font-mono text-[10px] leading-relaxed text-faint">
        {t(" Кэш — прочитанные из кэша входные токены: они дешевле обычного входа и сильно меняют итоговую цену. ")}</p>
    </div>
  )
}
