import { Check, Copy, RefreshCw, Square } from "lucide-react"
import { useState } from "react"
import { compact, duration, money, shortenPath } from "../lib/format"
import type { ModelInfo, ModelRef, SessionInfo, SessionStatus } from "../lib/types"
import { t } from "../lib/i18n"


interface InspectorProps {
  session: SessionInfo | null
  models: ModelInfo[]
  fallbackModel: ModelRef | null
  contextUsed: number
  status: SessionStatus
  pending: number
  onStop: () => void
  onRefresh: () => void
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <span className="shrink-0 text-[11.5px] text-faint">{label}</span>
      <span className={`min-w-0 truncate text-right text-[11.5px] text-text/85 ${mono ? "font-mono" : ""}`} title={value}>
        {value}
      </span>
    </div>
  )
}

const STATUS_LABEL: Record<SessionStatus, { text: string; tone: string }> = {
  idle: { text: t("ожидает"), tone: "text-ok" },
  busy: { text: t("выполняется"), tone: "text-warn" },
  retry: { text: t("повтор"), tone: "text-warn" },
  unknown: { text: "—", tone: "text-faint" },
}

export function Inspector({ session, models, fallbackModel, contextUsed, status, pending, onStop, onRefresh }: InspectorProps) {
  const [copied, setCopied] = useState(false)

  if (!session) {
    return (
      <aside className="hidden w-[300px] shrink-0 xl:block">
        <div className="glass rounded-2xl p-5">
          <div className="eyebrow">{t("инспектор")}</div>
          <p className="mt-3 text-[12.5px] leading-relaxed text-faint">
            {t(" Выбери сессию, чтобы увидеть модель, токены, стоимость и папку проекта. ")}</p>
        </div>
      </aside>
    )
  }

  const modelRef = session.model ?? fallbackModel
  const model = models.find((item) => item.id === modelRef?.id && item.providerID === modelRef?.providerID)
  const tokens = session.tokens ?? {}
  const statusInfo = STATUS_LABEL[status]
  const total = (tokens.input ?? 0) + (tokens.output ?? 0)

  return (
    <aside className="hidden w-[300px] shrink-0 flex-col gap-3 xl:flex">
      <div className="glass rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <span className="eyebrow">{t("сессия")}</span>
          <span className={`flex items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-[0.12em] ${statusInfo.tone}`}>
            <span className={`size-1 rounded-full bg-current ${status === "busy" ? "pulse-dot" : ""}`} />
            {statusInfo.text}
          </span>
        </div>
        <h2 className="mt-2.5 line-clamp-2 text-[14px] font-medium leading-snug text-text">
          {session.title?.trim() || t("Без названия")}
        </h2>
        <div className="mt-1 flex items-center gap-1.5">
          <span className="font-mono text-[9.5px] text-faint">{session.id.slice(0, 18)}…</span>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(session.id).then(() => {
                setCopied(true)
                window.setTimeout(() => setCopied(false), 1400)
              })
            }}
            className="grid size-5 place-items-center rounded text-faint transition-colors hover:text-text"
            aria-label={t("Скопировать ID сессии")}
          >
            {copied ? <Check size={11} className="text-ok" /> : <Copy size={11} />}
          </button>
        </div>

        <div className="my-3 hairline" />

        <Row label={t("Модель")} value={model?.name || modelRef?.id || "—"} />
        <Row label={t("Агент")} value={session.agent || "build"} />
        <Row label={t("Папка")} value={shortenPath(session.location?.directory)} mono />
        <Row label={t("Обновлена")} value={duration(session.time.created, session.time.updated)} />
      </div>

      <div className="glass rounded-2xl p-4">
        <div className="eyebrow">{t("токены")}</div>
        <div className="mt-2.5">
          <Row label={t("вход")} value={compact(tokens.input)} mono />
          <Row label={t("выход")} value={compact(tokens.output)} mono />
          <Row label={t("рассуждения")} value={compact(tokens.reasoning)} mono />
          <Row label={t("из кэша")} value={compact(tokens.cache?.read)} mono />
        </div>
        <div className="my-3 hairline" />
        <div className="flex items-end justify-between">
          <div>
            <div className="text-[10px] uppercase tracking-[0.12em] text-faint">{t("итого")}</div>
            <div className="font-display text-[20px] leading-tight text-text">{compact(total)}</div>
          </div>
          <div className="text-right">
            <div className="text-[10px] uppercase tracking-[0.12em] text-faint">{t("стоимость")}</div>
            <div className="font-mono text-[13px] text-text/85">{money(session.cost)}</div>
          </div>
        </div>
        {model?.limit?.context ? (
          <div className="mt-3">
            <div className="h-1 overflow-hidden rounded-full bg-white/[0.07]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-accent to-accent-soft"
                style={{ width: `${Math.min(100, (contextUsed / model.limit.context) * 100).toFixed(1)}%` }}
              />
            </div>
            <div className="mt-1.5 flex justify-between font-mono text-[9.5px] text-faint">
              <span>{t("контекст")}</span>
              <span>
                {compact(contextUsed)} / {compact(model.limit.context)}
              </span>
            </div>
          </div>
        ) : null}
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={onStop}
          disabled={status !== "busy"}
          className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-line bg-white/[0.03] text-[12px] text-muted transition-colors hover:border-bad/40 hover:text-bad disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Square size={11} />
          {t(" Стоп ")}</button>
        <button
          type="button"
          onClick={onRefresh}
          className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-line bg-white/[0.03] text-[12px] text-muted transition-colors hover:border-white/25 hover:text-text"
        >
          <RefreshCw size={11} />
          {t(" Обновить ")}</button>
      </div>

      {pending > 0 && (
        <div className="rounded-xl border border-warn/35 bg-warn/[0.08] px-3 py-2.5 text-[11.5px] text-warn">
          {t(" Запрошено разрешений: ")}{pending}{t(". Ответь в ленте, иначе агент будет ждать. ")}</div>
      )}
    </aside>
  )
}

