import { useEffect, useMemo, useState } from "react"
import { Check, Columns3, Search } from "lucide-react"
import type { ModelInfo } from "../lib/types"
import { t } from "../lib/i18n"
import { compact } from "../lib/format"
import { Overlay } from "./Overlay"


interface MultiRunDialogProps {
  open: boolean
  onClose: () => void
  models: ModelInfo[]
  isolation: boolean
  onIsolation: (value: boolean) => void
  onStart: (input: { prompt: string; models: { id: string; providerID: string; label: string }[] }) => void
}

const MAX = 3

export function MultiRunDialog({ open, onClose, models, isolation, onIsolation, onStart }: MultiRunDialogProps) {
  const [prompt, setPrompt] = useState("")
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    setPrompt("")
    setQuery("")
    setSelected([])
  }, [open])

  const key = (model: ModelInfo) => `${model.providerID}:${model.id}`

  const list = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return models
      .filter((model) => {
        if (!needle) return true
        return `${model.name} ${model.modelID} ${model.providerID}`.toLowerCase().includes(needle)
      })
      .slice(0, 80)
  }, [models, query])

  const toggle = (model: ModelInfo) => {
    const id = key(model)
    setSelected((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id)
      if (current.length >= MAX) return current
      return [...current, id]
    })
  }

  const start = () => {
    const chosen = models
      .filter((model) => selected.includes(key(model)))
      .map((model) => ({ id: model.id, providerID: model.providerID, label: model.name || model.modelID }))
    if (!prompt.trim() || chosen.length < 2) return
    onStart({ prompt: prompt.trim(), models: chosen })
    onClose()
  }

  return (
    <Overlay
      open={open}
      onClose={onClose}
      label={t("Мультизапуск")}
      width={620}
      top={10}
      maxHeight={80}
      icon={<Columns3 size={15} />}
      title={t("Мультизапуск")}
      hint={t(" Одна задача уходит в 2–3 отдельные сессии с разными моделями. Сравни результат, цену и время, оставь лучшую. ")}
      footer={
        <div className="mt-4 flex items-center gap-2">
          <span className="min-w-0 flex-1 font-mono text-[10.5px] text-faint">
            {isolation ? t("каждая модель получит сессию в своей копии") : t("каждая модель получит отдельную сессию")}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="h-8 shrink-0 rounded-lg border border-line px-3 text-[11.5px] text-muted transition-colors hover:text-text"
          >
            {t("Отмена")}
          </button>
          <button
            type="button"
            onClick={start}
            disabled={!prompt.trim() || selected.length < 2}
            className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-[11.5px] font-medium text-on-accent disabled:opacity-40"
          >
            <Columns3 size={11} />
            {t("Запустить прогон")}
          </button>
        </div>
      }
    >
      <textarea
        data-autofocus
        autoFocus
        value={prompt}
        onChange={(event) => setPrompt(event.target.value)}
        rows={3}
        placeholder={t("Задача, которую получат все выбранные модели")}
        className="w-full shrink-0 resize-none rounded-xl border border-line-field bg-white/[0.04] px-3 py-2.5 text-[12.5px] leading-relaxed text-text outline-none transition-colors placeholder:text-faint focus:border-accent/60"
      />

      <button
        type="button"
        role="switch"
        aria-checked={isolation}
        onClick={() => onIsolation(!isolation)}
        className="mt-3 flex w-full shrink-0 items-center gap-2.5 rounded-xl border border-line px-3 py-2 text-left transition-colors hover:border-white/20"
      >
        <span
          className={`grid size-4 shrink-0 place-items-center rounded border ${
            isolation ? "border-accent/60 bg-accent/20 text-accent" : "border-line text-transparent"
          }`}
        >
          <Check size={10} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[12px] text-text/85">{t("каждая модель в своей копии проекта")}</span>
          <span className="mt-0.5 block font-mono text-[10px] leading-relaxed text-faint">
            {isolation
              ? t("копия проекта на модель: ворктри или снимок с незакоммиченными правками")
              : t("все модели пишут в одну папку и могут затереть правки друг друга")}
          </span>
        </span>
      </button>

      <div className="mt-3 flex shrink-0 items-center gap-2">
        <label className="group relative flex min-w-0 flex-1 items-center">
          <Search size={13} className="pointer-events-none absolute left-2.5 text-faint" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("Найти модель")}
            aria-label={t("Найти модель")}
            className="h-8 w-full rounded-lg border border-line-field bg-white/[0.04] pl-7 pr-2 text-[11.5px] text-text outline-none placeholder:text-faint focus:border-accent/50"
          />
        </label>
        <span className={`shrink-0 font-mono text-[10.5px] ${selected.length >= 2 ? "text-ok" : "text-faint"}`}>
          {selected.length}/{MAX}
        </span>
      </div>

      <div role="listbox" aria-multiselectable="true" aria-label={t("Модели для прогона")} className="mt-2 min-h-0 flex-1 overflow-y-auto rounded-xl border border-line">
        {list.map((model) => {
          const id = key(model)
          const active = selected.includes(id)
          const disabled = !active && selected.length >= MAX
          return (
            <button
              key={id}
              type="button"
              role="option"
              aria-selected={active}
              disabled={disabled}
              onClick={() => toggle(model)}
              className={`flex w-full items-center gap-2.5 border-b border-line/50 px-3 py-2 text-left transition-colors last:border-0 ${
                active ? "bg-accent/[0.08]" : "hover:bg-white/[0.04]"
              } ${disabled ? "opacity-35" : ""}`}
            >
              <span
                className={`grid size-4 shrink-0 place-items-center rounded border ${
                  active ? "border-accent/60 bg-accent/20 text-accent" : "border-line text-transparent"
                }`}
              >
                <Check size={10} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12px] text-text/85">{model.name || model.modelID}</span>
                <span className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-faint">
                  <span className="truncate">{model.providerID}</span>
                  {model.limit?.context ? <span className="shrink-0">· {compact(model.limit.context)} ctx</span> : null}
                  {model.cost?.[0]?.input || model.cost?.[0]?.output ? (
                    <span className="shrink-0">
                      · {model.cost[0].input}/{model.cost[0].output} $/M
                    </span>
                  ) : (
                    <span className="shrink-0">· {t("бесплатно")}</span>
                  )}
                </span>
              </span>
            </button>
          )
        })}
        {list.length === 0 && <p className="px-3 py-6 text-center text-[11.5px] text-faint">{t("Ничего не найдено")}</p>}
      </div>
    </Overlay>
  )
}
