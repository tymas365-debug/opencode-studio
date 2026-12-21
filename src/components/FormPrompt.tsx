import { useMemo, useState } from "react"
import { MessageCircleQuestion, Send, X } from "lucide-react"
import type { FormAnswer, FormField, FormInfo, FormOption, FormValue } from "../lib/types"
import { openBrowser } from "../lib/browserPanel"
import { t, useLang } from "../lib/i18n"

function defaultValue(field: FormField): FormValue | undefined {
  if ("default" in field && field.default !== undefined) return field.default as FormValue
  return undefined
}

function filled(value: FormValue | undefined): boolean {
  if (value === undefined || value === null) return false
  if (typeof value === "string") return value.trim().length > 0
  if (Array.isArray(value)) return value.length > 0
  if (typeof value === "boolean") return value
  return true
}

function Options({
  options,
  value,
  multiple,
  onChange,
}: {
  options: FormOption[]
  value: FormValue | undefined
  multiple: boolean
  onChange: (next: FormValue) => void
}) {
  const selected = Array.isArray(value)
    ? value
    : value === undefined || value === null
      ? []
      : [String(value)]
  return (
    <div role={multiple ? "group" : "radiogroup"} className="mt-1.5 flex flex-col gap-1">
      {options.map((option) => {
        const active = selected.includes(option.value)
        return (
          <button
            key={option.value}
            type="button"
            role={multiple ? "checkbox" : "radio"}
            aria-checked={active}
            onClick={() => {
              if (!multiple) {
                onChange(option.value)
                return
              }
              const next = active ? selected.filter((item) => item !== option.value) : [...selected, option.value]
              onChange(next)
            }}
            className={`flex w-full items-start gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[12px] transition-colors ${
              active
                ? "border-accent/50 bg-accent/12 text-text"
                : "border-line bg-white/[0.03] text-muted hover:border-white/25 hover:text-text"
            }`}
          >
            <span
              aria-hidden="true"
              className={`mt-0.5 grid size-3.5 shrink-0 place-items-center border ${
                multiple ? "rounded-[4px]" : "rounded-full"
              } ${active ? "border-accent bg-accent" : "border-line-strong bg-transparent"}`}
            >
              {active && <span className={`size-1.5 ${multiple ? "rounded-[1px]" : "rounded-full"} bg-on-accent`} />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block">{option.label}</span>
              {option.description && <span className="mt-0.5 block text-[11px] text-faint">{option.description}</span>}
            </span>
          </button>
        )
      })}
    </div>
  )
}

function Field({
  field,
  value,
  onChange,
}: {
  field: FormField
  value: FormValue | undefined
  onChange: (next: FormValue) => void
}) {
  if (field.hidden) return null

  const label = (
    <div className="flex items-baseline gap-1.5">
      <span className="text-[12px] font-medium text-text">{field.title || field.key}</span>
      {field.required && <span className="font-mono text-[10px] text-bad">*</span>}
    </div>
  )
  const description = field.description ? (
    <p className="mt-0.5 text-[11px] leading-relaxed text-faint">{field.description}</p>
  ) : null

  if (field.type === "multiselect") {
    return (
      <div>
        {label}
        {description}
        <Options
          options={field.options}
          value={value}
          multiple={field.maxItems !== 1}
          onChange={(next) => onChange(Array.isArray(next) ? next : [String(next)])}
        />
      </div>
    )
  }

  if (field.type === "string" || field.type === "number" || field.type === "integer") {
    const numeric = field.type !== "string"
    const multiple = field.type === "string" ? field.options?.length : undefined
    return (
      <div>
        {label}
        {description}
        {multiple && field.type === "string" && field.options ? (
          <Options options={field.options} value={value} multiple={false} onChange={onChange} />
        ) : (
          <input
            type={numeric ? "number" : "text"}
            value={value === undefined ? "" : String(value)}
            placeholder={field.type === "string" ? field.placeholder : undefined}
            onChange={(event) => onChange(numeric ? Number(event.target.value) : event.target.value)}
            className="mt-1.5 h-8 w-full rounded-lg border border-line-field bg-white/[0.04] px-2.5 text-[12px] text-text outline-none placeholder:text-faint focus:border-accent/60"
          />
        )}
      </div>
    )
  }

  if (field.type === "boolean") {
    return (
      <div>
        {label}
        {description}
        <div role="radiogroup" className="mt-1.5 flex gap-1.5">
          {[
            { key: true, text: t("Да") },
            { key: false, text: t("Нет") },
          ].map((option) => (
            <button
              key={String(option.key)}
              type="button"
              role="radio"
              aria-checked={value === option.key}
              onClick={() => onChange(option.key)}
              className={`h-8 rounded-lg border px-3 text-[12px] transition-colors ${
                value === option.key
                  ? "border-accent/50 bg-accent/12 text-text"
                  : "border-line bg-white/[0.03] text-muted hover:border-white/25 hover:text-text"
              }`}
            >
              {option.text}
            </button>
          ))}
        </div>
      </div>
    )
  }

  if (field.type === "external") {
    return (
      <div>
        {label}
        {description}
        <a
          href={field.url}
          onClick={(event) => {
            if (!/^https?:\/\//i.test(field.url)) return
            event.preventDefault()
            openBrowser(field.url)
          }}
          className="mt-1.5 inline-block text-[12px] text-accent underline-offset-2 hover:underline"
        >
          {field.url}
        </a>
      </div>
    )
  }

  return null
}

function FormCard({
  form,
  onReply,
  onCancel,
}: {
  form: FormInfo
  onReply: (form: FormInfo, answer: FormAnswer) => void
  onCancel: (form: FormInfo) => void
}) {
  useLang()
  const initial = useMemo(() => {
    const start: Record<string, FormValue> = {}
    for (const field of form.fields) {
      const value = defaultValue(field)
      if (value === undefined) continue
      // A multiselect answer is always a string array, even with one choice.
      if (field.type === "multiselect" && !Array.isArray(value)) start[field.key] = [String(value)]
      else start[field.key] = value
    }
    return start
  }, [form])
  const [answers, setAnswers] = useState<Record<string, FormValue>>(initial)

  const ready = form.fields.every((field) => !field.required || field.hidden || filled(answers[field.key]))

  return (
    <div className="rounded-xl border border-accent/30 bg-accent/[0.055] p-3">
      <div className="flex items-start gap-2">
        <MessageCircleQuestion size={15} className="mt-0.5 shrink-0 text-accent" />
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-medium text-text">{form.title}</p>
          <p className="mt-0.5 text-[11px] text-faint">{t("Агент ждёт ответа, чтобы продолжить.")}</p>
        </div>
        <button
          type="button"
          onClick={() => onCancel(form)}
          aria-label={t("Закрыть вопрос")}
          title={t("Закрыть вопрос")}
          className="grid size-6 shrink-0 place-items-center rounded text-faint transition-colors hover:text-text"
        >
          <X size={12} />
        </button>
      </div>

      <div className="mt-2.5 space-y-3">
        {form.fields.map((field) => (
          <Field
            key={field.key}
            field={field}
            value={answers[field.key]}
            onChange={(next) => setAnswers((current) => ({ ...current, [field.key]: next }))}
          />
        ))}
      </div>

      <div className="mt-3 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => onCancel(form)}
          className="h-8 rounded-lg border border-line px-3 text-[11.5px] text-muted transition-colors hover:text-text"
        >
          {t("Отмена")}
        </button>
        <button
          type="button"
          disabled={!ready}
          onClick={() => onReply(form, answers)}
          className="flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-[11.5px] font-medium text-on-accent transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send size={12} />
          {t("Ответить")}
        </button>
      </div>
    </div>
  )
}

export function FormPrompt({
  forms,
  onReply,
  onCancel,
}: {
  forms: FormInfo[]
  onReply: (form: FormInfo, answer: FormAnswer) => void
  onCancel: (form: FormInfo) => void
}) {
  if (forms.length === 0) return null
  return (
    <div className="border-t border-line/70 px-4 py-3">
      <div className="w-full space-y-2">
        {forms.map((form) => (
          <FormCard key={form.id} form={form} onReply={onReply} onCancel={onCancel} />
        ))}
      </div>
    </div>
  )
}
