import { useEffect, useState } from "react"
import { Copy, MessageSquareHeart, Star } from "lucide-react"
import { t } from "../lib/i18n"

/**
 * Feedback that never leaves the machine on its own.
 *
 * The studio has no telemetry and no backend, so "send" means: build the text
 * here, open a pre-filled GitHub issue in the real browser, and let the person
 * press the button there. Everything else is a copy button.
 */

const DRAFT_KEY = "ocstudio.feedbackDraft"
const ISSUE_URL = "https://github.com/tymas365-debug/opencode-studio/issues/new"
const TEXT_LIMIT = 2000

interface Draft {
  rating: number
  text: string
}

function readDraft(): Draft {
  try {
    const saved = JSON.parse(window.localStorage.getItem(DRAFT_KEY) || "null") as Partial<Draft> | null
    const rating = Number(saved?.rating)
    return {
      rating: Number.isFinite(rating) ? Math.max(0, Math.min(5, Math.round(rating))) : 0,
      text: typeof saved?.text === "string" ? saved.text.slice(0, TEXT_LIMIT) : "",
    }
  } catch {
    return { rating: 0, text: "" }
  }
}

export function FeedbackPanel({
  appVersion,
  platform,
  serviceVersion,
}: {
  appVersion?: string
  platform?: string
  serviceVersion?: string
}) {
  const [draft, setDraft] = useState<Draft>(readDraft)
  const [attach, setAttach] = useState(() => {
    try {
      return window.localStorage.getItem("ocstudio.feedbackAttach") !== "0"
    } catch {
      return true
    }
  })
  const [copied, setCopied] = useState<"idle" | "done" | "failed">("idle")

  // A half-written review must survive a reload or a section switch.
  useEffect(() => {
    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft))
    } catch {
      /* private mode */
    }
  }, [draft])

  useEffect(() => {
    try {
      window.localStorage.setItem("ocstudio.feedbackAttach", attach ? "1" : "0")
    } catch {
      /* private mode */
    }
  }, [attach])

  const rating = draft.rating
  const stars = rating > 0 ? `${"★".repeat(rating)}${"☆".repeat(5 - rating)} (${rating}/5)` : t("без оценки")
  const environment = [
    `OpenCode Studio ${appVersion ?? "dev"}`,
    platform,
    serviceVersion ? `OpenCode ${serviceVersion}` : null,
  ]
    .filter(Boolean)
    .join(" · ")

  const body = [
    `${t("Оценка")}: ${stars}`,
    "",
    t("Что улучшить:"),
    draft.text.trim() || t("(без текста)"),
    ...(attach ? ["", "---", environment] : []),
  ].join("\n")

  const title = rating > 0 ? `${t("Отзыв")} ${rating}/5` : t("Отзыв о OpenCode Studio")
  const issueLink = `${ISSUE_URL}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`
  const ready = rating > 0 || draft.text.trim().length > 0

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(body)
      setCopied("done")
    } catch {
      setCopied("failed")
    }
    window.setTimeout(() => setCopied("idle"), 2500)
  }

  return (
    <section className="glass mt-3 rounded-2xl p-5">
      <div className="min-w-0">
        <div className="eyebrow">{t("оценка и отзыв")}</div>
        <p className="mt-2 max-w-[74ch] text-[12px] leading-relaxed text-muted">
          {t(" Что мешает, чего не хватает, что сломалось — всё сюда. Ничего не отправляется само: отзыв собирается здесь и открывается на GitHub, отправляете вы. Нет аккаунта — скопируйте текст и пришлите любым удобным способом. ")}</p>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-3">
        <div role="group" aria-label={t("Оценка")} className="flex items-center gap-1">
          {[1, 2, 3, 4, 5].map((value) => {
            const active = value <= rating
            return (
              <button
                key={value}
                type="button"
                aria-label={t("{n} из 5", { n: value })}
                aria-pressed={active}
                onClick={() => setDraft((current) => ({ ...current, rating: current.rating === value ? 0 : value }))}
                className={`grid size-8 place-items-center rounded-lg border transition-colors ${
                  active
                    ? "border-accent/45 bg-accent/10 text-accent"
                    : "border-line text-faint hover:border-white/25 hover:text-text"
                }`}
              >
                <Star size={14} fill={active ? "currentColor" : "none"} />
              </button>
            )
          })}
        </div>
        <span className="font-mono text-[10.5px] text-faint">{stars}</span>
      </div>

      <textarea
        value={draft.text}
        onChange={(event) => setDraft((current) => ({ ...current, text: event.target.value.slice(0, TEXT_LIMIT) }))}
        rows={4}
        placeholder={t("Что улучшить или что мешает работать?")}
        aria-label={t("Текст отзыва")}
        className="mt-3 w-full resize-y rounded-xl border border-line-field bg-white/[0.04] px-3 py-2.5 text-[12.5px] leading-relaxed text-text outline-none transition-colors placeholder:text-faint focus:border-accent/60"
      />

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <label className="flex items-center gap-2 text-[11.5px] text-muted">
          <input
            type="checkbox"
            checked={attach}
            onChange={(event) => setAttach(event.target.checked)}
            className="size-3.5 accent-[var(--color-accent)]"
          />
          {t("приложить версию и платформу")}
        </label>
        <span className="font-mono text-[10px] text-faint">{attach ? environment : t("без технических данных")}</span>
        <span className="ml-auto font-mono text-[10px] text-faint">
          {draft.text.length}/{TEXT_LIMIT}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <a
          href={issueLink}
          target="_blank"
          rel="noreferrer"
          aria-disabled={!ready}
          onClick={(event) => {
            if (!ready) event.preventDefault()
          }}
          className={`flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[12px] transition-colors ${
            ready
              ? "border-accent/40 bg-accent/15 text-accent hover:bg-accent/25"
              : "pointer-events-none border-line text-faint opacity-50"
          }`}
        >
          <MessageSquareHeart size={12} />
          {t(" Открыть отзыв на GitHub ")}</a>
        <button
          type="button"
          onClick={() => void copy()}
          disabled={!ready}
          className="flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-[12px] text-muted transition-colors hover:border-white/25 hover:text-text disabled:opacity-40"
        >
          <Copy size={12} />
          {t("Скопировать текст")}
        </button>
        {copied !== "idle" && (
          <span role="status" className={`font-mono text-[10.5px] uppercase tracking-[0.1em] ${copied === "done" ? "text-ok" : "text-bad"}`}>
            {copied === "done" ? t("скопировано") : t("не удалось скопировать")}
          </span>
        )}
      </div>
    </section>
  )
}
