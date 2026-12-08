import { useState } from "react"
import { Check, Cpu, Sparkles } from "lucide-react"
import type { ModelInfo } from "../lib/types"
import type { Studio } from "../hooks/useStudio"
import { compact } from "../lib/format"
import { t } from "../lib/i18n"


type SortKey = "name" | "context" | "price"

function priceOf(model: ModelInfo): number {
  return (model.cost?.[0]?.input ?? 0) + (model.cost?.[0]?.output ?? 0)
}

function isFree(model: ModelInfo): boolean {
  return (model.cost?.[0]?.input ?? 0) === 0 && (model.cost?.[0]?.output ?? 0) === 0
}

export function ModelsView({
  studio,
  query,
  onUse,
}: {
  studio: Studio
  query: string
  onUse: (model: { id: string; providerID: string }) => void
}) {
  const needle = query.trim().toLowerCase()
  const [sort, setSort] = useState<SortKey>("name")
  const [onlyTools, setOnlyTools] = useState(false)
  const [onlyFree, setOnlyFree] = useState(false)

  const filtered = studio.models.filter((model) => {
    if (needle && !`${model.name} ${model.modelID} ${model.providerID}`.toLowerCase().includes(needle)) return false
    if (onlyTools && !model.capabilities?.tools) return false
    if (onlyFree && !isFree(model)) return false
    return true
  })

  const models = [...filtered].sort((a, b) => {
    if (sort === "context") return (b.limit?.context ?? 0) - (a.limit?.context ?? 0)
    if (sort === "price") return priceOf(a) - priceOf(b)
    return (a.name || a.modelID).localeCompare(b.name || b.modelID)
  })

  const filters = [
    { id: "tools", label: t("только с tools"), active: onlyTools, toggle: () => setOnlyTools((value) => !value) },
    { id: "free", label: t("только бесплатные"), active: onlyFree, toggle: () => setOnlyFree((value) => !value) },
  ]
  const sorts: { id: SortKey; label: string }[] = [
    { id: "name", label: t("имя") },
    { id: "context", label: t("контекст") },
    { id: "price", label: t("цена") },
  ]

  const current = studio.activeSession?.model ?? studio.defaultModel
  const groups = new Map<string, typeof models>()
  for (const model of models) {
    const bucket = groups.get(model.providerID) ?? []
    bucket.push(model)
    groups.set(model.providerID, bucket)
  }

  return (
    <div tabIndex={0} className="scroll-area min-h-0 flex-1 overflow-y-auto px-6 pb-6 outline-none xl:px-8">
      <div className="sticky top-0 z-10 -mx-6 mb-4 flex flex-wrap items-center gap-2 border-b border-line/60 bg-[#0b0910]/85 px-6 py-2.5 backdrop-blur-xl xl:-mx-8 xl:px-8">
        <span className="eyebrow">{t("сортировка")}</span>
        <div role="group" aria-label={t("сортировка")} className="flex overflow-hidden rounded-lg border border-line">
          {sorts.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={sort === option.id}
              onClick={() => setSort(option.id)}
              className={`h-7 px-2.5 text-[11px] transition-colors ${
                sort === option.id ? "bg-white/10 text-text" : "text-muted hover:text-text"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
        <span className="hairline h-px min-w-4 flex-1" />
        {filters.map((filter) => (
          <button
            key={filter.id}
            type="button"
            aria-pressed={filter.active}
            onClick={filter.toggle}
            className={`h-7 rounded-lg border px-2 text-[11px] transition-colors ${
              filter.active
                ? "border-accent/40 bg-accent/10 text-accent"
                : "border-line text-muted hover:text-text"
            }`}
          >
            {filter.label}
          </button>
        ))}
        <span className="font-mono text-[10.5px] text-faint">
          {models.length}/{studio.models.length}
        </span>
      </div>
      {!studio.synced && (
        <div aria-hidden="true" className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="glass h-[132px] animate-pulse rounded-2xl p-4">
              <div className="h-3 w-2/3 rounded-full bg-white/[0.07]" />
              <div className="mt-2 h-2.5 w-1/3 rounded-full bg-white/[0.05]" />
              <div className="mt-4 flex gap-1.5">
                <div className="h-4 w-14 rounded-md bg-white/[0.05]" />
                <div className="h-4 w-16 rounded-md bg-white/[0.05]" />
              </div>
            </div>
          ))}
        </div>
      )}
      {[...groups.entries()].map(([provider, items]) => (
        <section key={provider} className="mb-6">
          <div className="mb-2.5 flex items-center gap-2">
            <span className="eyebrow">{provider}</span>
            <span className="hairline flex-1" />
            <span className="font-mono text-[11px] text-faint">{items.length}</span>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {items.map((model) => {
              const active = Boolean(current) && model.id === current?.id && model.providerID === current?.providerID
              return (
                <article
                  key={`${model.providerID}:${model.id}`}
                  className={`glass group relative overflow-hidden rounded-2xl p-4 transition-transform duration-300 hover:-translate-y-0.5 ${
                    active ? "border-accent/40" : ""
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="truncate text-[13.5px] font-medium text-text">{model.name || model.modelID}</h2>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-faint">{model.modelID}</p>
                    </div>
                    <span className="grid size-7 shrink-0 place-items-center rounded-lg border border-line bg-white/[0.04] text-muted">
                      <Cpu size={13} />
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    {model.capabilities?.tools && (
                      <span className="rounded-md border border-line bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-muted">
                        tools
                      </span>
                    )}
                    {model.limit?.context ? (
                      <span className="rounded-md border border-line bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-muted">
                        {compact(model.limit.context)} ctx
                      </span>
                    ) : null}
                    {(model.cost?.[0]?.input ?? 0) === 0 && (model.cost?.[0]?.output ?? 0) === 0 ? (
                      <span className="rounded-md border border-ok/35 bg-ok/10 px-1.5 py-0.5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-ok">
                        {t("бесплатно")}
                      </span>
                    ) : null}
                    {model.limit?.output ? (
                      <span className="rounded-md border border-line bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-muted">
                        {compact(model.limit.output)} out
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-3 flex items-end justify-between border-t border-line pt-3">
                    <div className="font-mono text-[11px] leading-relaxed text-faint">
                      <div>in {model.cost?.[0]?.input ?? 0} $/M</div>
                      <div>out {model.cost?.[0]?.output ?? 0} $/M</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onUse({ id: model.id, providerID: model.providerID })}
                      className={`flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] transition-colors ${
                        active
                          ? "border-accent/40 bg-accent/15 text-accent"
                          : "border-line bg-white/[0.03] text-muted hover:border-white/25 hover:text-text"
                      }`}
                    >
                      {active ? <Check size={11} /> : <Sparkles size={11} />}
                      {active ? t("в сессии") : t("использовать")}
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        </section>
      ))}

      {models.length === 0 && (
        <div className="py-16 text-center">
          <p className="text-[13px] text-faint">
            {t(" Ничего не нашлось. Модели подтягиваются из провайдеров OpenCode. ")}</p>
          {(onlyTools || onlyFree) && (
            <button
              type="button"
              onClick={() => {
                setOnlyTools(false)
                setOnlyFree(false)
              }}
              className="mt-3 h-7 rounded-lg border border-line px-2.5 text-[11px] text-muted transition-colors hover:text-text"
            >
              {t("сбросить фильтры")}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
