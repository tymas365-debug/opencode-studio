import { useEffect, useMemo, useRef, useState } from "react"
import type { Studio } from "../hooks/useStudio"
import { compact, money, relativeTime } from "../lib/format"
import { local, type UsageDay } from "../lib/local"
import { t } from "../lib/i18n"


function dayNumber(date: string): string {
  const [, month, day] = date.split("-")
  return `${day}.${month}`
}

export function UsageView({ studio, query, onOpen }: { studio: Studio; query: string; onOpen: (id: string) => void }) {
  const needle = query.trim().toLowerCase()
  const sessions = studio.sessions
    .filter((session) => (needle ? (session.title ?? "").toLowerCase().includes(needle) : true))
    .sort((a, b) => b.time.updated - a.time.updated)

  const models = new Map(studio.models.map((model) => [`${model.providerID}:${model.id}`, model.name || model.modelID]))
  const [days, setDays] = useState<UsageDay[]>([])
  const sessionsRef = useRef(studio.sessions)
  sessionsRef.current = studio.sessions
  const lastSent = useRef(0)

  // Only the cumulative totals are sent: the server books the delta, so a
  // reload, a pruned list or a crashed session cannot double-count a day.
  const signature = useMemo(
    () =>
      studio.sessions
        .map((session) => `${session.id}:${session.cost ?? 0}:${session.tokens?.input ?? 0}:${session.tokens?.output ?? 0}:${session.tokens?.cache?.read ?? 0}:${session.time.updated}`)
        .join("|"),
    [studio.sessions],
  )

  useEffect(() => {
    void local.usage().then((result) => setDays(result.days)).catch(() => undefined)
  }, [])

  useEffect(() => {
    if (!studio.synced) return
    if (Date.now() - lastSent.current < 60_000) return
    lastSent.current = Date.now()
    const payload = sessionsRef.current.map((session) => ({
      id: session.id,
      cost: session.cost ?? 0,
      input: session.tokens?.input ?? 0,
      output: session.tokens?.output ?? 0,
      cache: session.tokens?.cache?.read ?? 0,
      updated: session.time.updated,
    }))
    if (!payload.length) return
    void local
      .recordUsage(payload)
      .then((result) => setDays(result.days))
      .catch(() => undefined)
  }, [signature, studio.synced])

  const chart = days.slice(-14)
  // A flat-rate plan reports cost 0 for every session: tokens are the honest
  // measure there, so the chart switches instead of drawing an empty grid.
  const useCost = days.some((day) => day.cost > 0)
  const measure = (day: UsageDay) => (useCost ? day.cost : day.input + day.cache + day.output)
  const amount = (value: number) => (useCost ? money(value) : `${compact(value)} tok`)
  const peak = Math.max(1, ...chart.map(measure))
  const today = days[days.length - 1]
  const last7 = days.slice(-7).reduce((sum, day) => sum + measure(day), 0)
  const last30 = days.reduce((sum, day) => sum + measure(day), 0)
  // A flat-rate plan reports cost 0 everywhere; a column of zeros is noise,
  // so the table drops the price column instead of pretending the number exists.
  const hasPrice = studio.sessions.some((session) => (session.cost ?? 0) > 0) || (studio.totals.cost ?? 0) > 0
  const cols = hasPrice ? "grid-cols-[1fr_160px_80px_80px_90px_80px]" : "grid-cols-[1fr_160px_80px_80px_90px]"
  const cacheRead = days.reduce((sum, day) => sum + day.cache, 0)
  const promptTokens = days.reduce((sum, day) => sum + day.cache + day.input, 0)
  const cacheRate = promptTokens > 0 ? Math.round((cacheRead / promptTokens) * 100) : 0

  return (
    <div tabIndex={0} className="scroll-area min-h-0 flex-1 overflow-y-auto px-6 pb-6 outline-none xl:px-8">
      <section className="glass rounded-2xl p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="eyebrow">{t("история расхода")}</div>
          <div className="flex flex-wrap items-center gap-4 font-mono text-[11px] text-faint">
            <span>
              {t("сегодня")} <span className="text-text">{amount(today ? measure(today) : 0)}</span>
            </span>
            <span>
              {t("7 дней")} <span className="text-text">{amount(last7)}</span>
            </span>
            <span>
              {t("30 дней")} <span className="text-text">{amount(last30)}</span>
            </span>
            <span>
              {t("макс")} <span className="text-text">{amount(peak)}</span>
            </span>
            <span>
              {t("кэш")} <span className={cacheRate >= 50 ? "text-ok" : "text-muted"}>{cacheRate}%</span>
            </span>
          </div>
        </div>
        {!useCost && days.length > 0 && (
          <p className="mt-1.5 font-mono text-[10.5px] text-faint">
            {t("провайдер не выставляет цену — считаем токены, а не деньги")}</p>
        )}

        <div className="mt-3 flex h-[92px] items-end gap-1.5" role="img" aria-label={t("Стоимость по дням за две недели")}>
          {chart.map((day) => {
            const value = measure(day)
            const height = Math.max(4, Math.round((value / peak) * 84))
            return (
              <div
                key={day.date}
                className="group relative flex min-w-0 flex-1 flex-col items-center justify-end gap-1"
                title={`${dayNumber(day.date)} · ${amount(value)} · ${day.sessions} ${t("записей")}`}
              >
                <div
                  className={`w-full rounded-t-[3px] transition-colors ${value > 0 ? "bg-accent/45 group-hover:bg-accent/80" : "bg-white/[0.06]"}`}
                  style={{ height }}
                />
                <span className="font-mono text-[9px] text-faint/70">{dayNumber(day.date).slice(0, 2)}</span>
              </div>
            )
          })}
          {chart.length === 0 && <p className="w-full text-center font-mono text-[11px] text-faint">{t("История появится после первых ходов.")}</p>}
        </div>
      </section>

      <section className="glass mt-3 overflow-hidden rounded-2xl">
        <div className={`grid ${cols} gap-3 border-b border-line px-4 py-2.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-faint`}>
          <span>{t("сессия")}</span>
          <span className="hidden md:block">{t("модель")}</span>
          <span className="text-right">{t("вход")}</span>
          <span className="text-right">{t("выход")}</span>
          <span className="text-right">{t("кэш")}</span>
          {hasPrice && <span className="text-right">{t("цена")}</span>}
        </div>

        {!studio.synced &&
          Array.from({ length: 8 }).map((_, index) => (
            <div key={index} aria-hidden="true" className={`grid ${cols} items-center gap-3 border-b border-line/50 px-4 py-3`}>
              <div className="h-2.5 w-2/3 animate-pulse rounded-full bg-white/[0.06]" />
              <div className="h-2.5 w-16 animate-pulse rounded-full bg-white/[0.04]" />
              <div className="h-2.5 w-10 animate-pulse justify-self-end rounded-full bg-white/[0.04]" />
              <div className="h-2.5 w-10 animate-pulse justify-self-end rounded-full bg-white/[0.04]" />
              <div className="h-2.5 w-10 animate-pulse justify-self-end rounded-full bg-white/[0.04]" />
              {hasPrice && <div className="h-2.5 w-8 animate-pulse justify-self-end rounded-full bg-white/[0.04]" />}
            </div>
          ))}

        {sessions.map((session) => (
          <button
            key={session.id}
            type="button"
            onClick={() => onOpen(session.id)}
            className={`grid w-full ${cols} items-center gap-3 border-b border-line/50 px-4 py-2.5 text-left transition-colors last:border-0 hover:bg-white/[0.035]`}
          >
            <span className="min-w-0">
              <span className="block truncate text-[12.5px] text-text/85">{session.title?.trim() || t("Без названия")}</span>
              <span className="block font-mono text-[10.5px] text-faint">{relativeTime(session.time.updated)}</span>
            </span>
            <span
              className="hidden truncate font-mono text-[10.5px] text-faint md:block"
              title={session.model ? models.get(`${session.model.providerID}:${session.model.id}`) ?? session.model.id : ""}
            >
              {session.model ? models.get(`${session.model.providerID}:${session.model.id}`) ?? session.model.id : "—"}
            </span>
            <span className="text-right font-mono text-[11px] text-muted">{compact(session.tokens?.input)}</span>
            <span className="text-right font-mono text-[11px] text-text/85">{compact(session.tokens?.output)}</span>
            <span className="text-right font-mono text-[11px] text-faint">{compact(session.tokens?.cache?.read)}</span>
            {hasPrice && <span className="text-right font-mono text-[11px] text-muted">{money(session.cost)}</span>}
          </button>
        ))}

        {sessions.length === 0 && <p className="px-4 py-12 text-center text-[12.5px] text-faint">{t("Нет данных за выбранный фильтр.")}</p>}

        <div className={`grid ${cols} items-center gap-3 border-t border-line bg-white/[0.025] px-4 py-3`}>
          <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">{t("итого")}</span>
          <span />
          <span className="text-right font-mono text-[11.5px] text-text">{compact(studio.totals.input)}</span>
          <span className="text-right font-mono text-[11.5px] text-text">{compact(studio.totals.output)}</span>
          <span className="text-right font-mono text-[11.5px] text-ok">{compact(studio.totals.cache)}</span>
          {hasPrice && <span className="text-right font-mono text-[11.5px] text-text">{money(studio.totals.cost)}</span>}
        </div>
      </section>

      <p className="mt-3 px-1 font-mono text-[11px] leading-relaxed text-faint">
        {t(" Кэш — прочитанные из кэша входные токены: они дешевле обычного входа и сильно меняют итоговую цену. ")}</p>
    </div>
  )
}
