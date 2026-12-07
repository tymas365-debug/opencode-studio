import { motion } from "motion/react"
import { Activity, ArrowDownRight, ArrowUpRight, Coins, Cpu, MessagesSquare, Zap } from "lucide-react"
import type { Studio } from "../hooks/useStudio"
import { StatCard } from "../components/StatCard"
import { LimitWheel, clampPercent, type WheelRing } from "../components/LimitWheel"
import { Companion, type CompanionState } from "../components/Companion"
import { Snowman } from "../components/Snowman"
import { useCountUp } from "../hooks/useCountUp"
import { compact, money, relativeTime } from "../lib/format"
import { t } from "../lib/i18n"


const rise = {
  hidden: { opacity: 0, y: 10 },
  show: (index: number) => ({
    opacity: 1,
    y: 0,
    transition: { duration: 0.4, ease: [0.22, 1, 0.36, 1] as const, delay: index * 0.05 },
  }),
}

export function OverviewView({ studio, onOpen, festive }: { studio: Studio; onOpen: (id: string) => void; festive?: boolean }) {
  const sessions = studio.sessions
  const models = new Map(studio.models.map((model) => [`${model.providerID}:${model.id}`, model.name || model.modelID]))
  const busiest = [...sessions].sort((a, b) => (b.tokens?.output ?? 0) - (a.tokens?.output ?? 0))

  const animatedInput = useCountUp(studio.totals.input)
  const animatedOutput = useCountUp(studio.totals.output)
  const animatedCost = useCountUp(studio.totals.cost)
  const animatedSessions = useCountUp(studio.totals.sessions)

  const go = studio.limits?.go
  // Context usage is what the last request actually carried: fresh input plus
  // the cached prefix. Cumulative session tokens are billing, not context.
  const lastAssistant = [...studio.messages]
    .reverse()
    .find((message) => message.type === "assistant" && message.tokens)
  const modelRef =
    lastAssistant?.model ??
    studio.activeSession?.model ??
    (studio.defaultModel ? { id: studio.defaultModel.id, providerID: studio.defaultModel.providerID } : undefined)
  const activeModel =
    studio.models.find((model) => model.id === modelRef?.id && model.providerID === modelRef?.providerID) ??
    studio.defaultModel
  const contextLimit = activeModel?.limit?.context ?? 0
  const contextUsed = lastAssistant?.tokens
    ? (lastAssistant.tokens.input ?? 0) + (lastAssistant.tokens.cache?.read ?? 0)
    : 0

  const rings: WheelRing[] = go
    ? [
        { key: "rolling", label: t("5 часов"), used: clampPercent(go.rolling.percent), resetsAt: go.rolling.resetsAt },
        { key: "weekly", label: t("неделя"), used: clampPercent(go.weekly.percent), resetsAt: go.weekly.resetsAt },
        { key: "monthly", label: t("месяц"), used: clampPercent(go.monthly.percent), resetsAt: go.monthly.resetsAt },
      ]
    : [
        {
          key: "context",
          label: t("контекст сессии"),
          used: contextLimit ? clampPercent((contextUsed / contextLimit) * 100) : 0,
          hint: contextLimit ? compact(contextLimit) : "",
        },
      ]

  const busy = studio.status === "busy" || studio.status === "retry"
  const companion: CompanionState =
    studio.connection === "offline"
      ? "offline"
      : studio.activePermissions.length > 0
        ? "permission"
        : busy
          ? "thinking"
          : "idle"

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 xl:px-8">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {
            label: t("сессии"),
            value: String(Math.round(animatedSessions)),
            hint: t("в рабочей папке"),
            icon: MessagesSquare,
            accent: "rgba(255,61,110,0.5)",
          },
          {
            label: t("токены вход"),
            value: compact(animatedInput),
            hint: t("кэш {value}", { value: compact(studio.totals.cache) }),
            icon: Zap,
            accent: "rgba(255,138,61,0.4)",
          },
          {
            label: t("токены выход"),
            value: compact(animatedOutput),
            hint: t("рассуждения {value}", { value: compact(studio.totals.reasoning) }),
            icon: Activity,
            accent: "rgba(124,58,237,0.4)",
          },
          {
            label: t("стоимость"),
            value: money(animatedCost),
            hint: t("за всё время"),
            icon: Coins,
            accent: "rgba(52,211,153,0.35)",
          },
        ].map((card, index) => (
          <motion.div key={card.label} custom={index} variants={rise} initial="hidden" animate="show">
            <StatCard label={card.label} value={card.value} hint={card.hint} icon={card.icon} accent={card.accent} />
          </motion.div>
        ))}
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_296px_212px]">
        <motion.section
          custom={4}
          variants={rise}
          initial="hidden"
          animate="show"
          className="glass overflow-hidden rounded-2xl"
        >
          <div className="flex items-center justify-between px-4 py-3">
            <div>
              <div className="eyebrow">{t("последние сессии")}</div>
              <div className="mt-1 text-[11.5px] text-faint">{t("клик открывает диалог")}</div>
            </div>
            <span className="font-mono text-[10px] text-faint">{sessions.length} {t(" всего")}</span>
          </div>
          <div className="border-t border-line">
            <div className="grid grid-cols-[1fr_110px_80px] gap-3 px-4 py-2 font-mono text-[9px] uppercase tracking-[0.14em] text-faint">
              <span>{t("сессия")}</span>
              <span className="hidden sm:block">{t("модель")}</span>
              <span className="text-right">{t("токены")}</span>
            </div>
            {sessions.slice(0, 6).map((session) => {
              const tokens = (session.tokens?.input ?? 0) + (session.tokens?.output ?? 0)
              return (
                <button
                  key={session.id}
                  type="button"
                  onClick={() => onOpen(session.id)}
                  className="grid w-full grid-cols-[1fr_110px_80px] items-center gap-3 border-t border-line/60 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.035]"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="size-1.5 shrink-0 rounded-full bg-accent/70" />
                    <span className="min-w-0">
                      <span className="block truncate text-[12.5px] text-text/85">{session.title?.trim() || t("Без названия")}</span>
                      <span className="block font-mono text-[9.5px] text-faint">{relativeTime(session.time.updated)}</span>
                    </span>
                  </span>
                  <span className="hidden truncate font-mono text-[10.5px] text-faint sm:block">
                    {session.model ? models.get(`${session.model.providerID}:${session.model.id}`) ?? session.model.id : "—"}
                  </span>
                  <span className="text-right font-mono text-[11px] text-muted">{compact(tokens)}</span>
                </button>
              )
            })}
            {sessions.length === 0 && (
              <p className="px-4 py-8 text-center text-[12.5px] text-faint">{t("История пуста — начни разговор в разделе «Чаты».")}</p>
            )}
          </div>
        </motion.section>

        <motion.section custom={5} variants={rise} initial="hidden" animate="show" className="glass rounded-2xl p-4">
          <LimitWheel
            rings={rings}
            size={216}
            caption={go ? t("лимит OpenCode Go") : t("контекст сессии")}
            centerLabel={t("осталось")}
            footer={
              <div className="rounded-xl border border-line bg-white/[0.03] p-2.5">
                <div className="mb-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-faint">{t("за всё время")}</div>
                <div className="flex items-baseline justify-between">
                  <span className="text-[10.5px] text-faint">{t("потрачено")}</span>
                  <span className="font-mono text-[12px] text-text">{money(studio.totals.cost)}</span>
                </div>
                <div className="mt-1 flex items-baseline justify-between">
                  <span className="text-[10.5px] text-faint">{t("токенов")}</span>
                  <span className="font-mono text-[12px] text-text">{compact(studio.totals.input + studio.totals.output)}</span>
                </div>
                {studio.limits?.budgets?.length ? (
                  <div className="mt-1 flex items-baseline justify-between">
                    <span className="text-[10.5px] text-faint">{t("бюджет")}</span>
                    <span className="font-mono text-[12px] text-text">
                      {money(studio.limits.budgets[0].spent)} / {money(studio.limits.budgets[0].limit)}
                    </span>
                  </div>
                ) : null}
              </div>
            }
          />
          {!go && (
            <p className="mt-3 text-center font-mono text-[9px] leading-relaxed text-faint">
              {t(" провайдер не отдаёт квоты —")}<br />{t("показываю занятость окна модели ")}</p>
          )}
        </motion.section>

        <motion.section
          custom={6}
          variants={rise}
          initial="hidden"
          animate="show"
          className="glass flex flex-col items-center justify-between rounded-2xl p-4"
        >
          <div className="w-full">
            <div className="eyebrow">{t("байт")}</div>
            <div className="mt-1 text-[11px] leading-snug text-faint">
              {companion === "thinking"
                ? t("работает над задачей")
                : companion === "permission"
                  ? t("ждёт твоего решения")
                  : companion === "offline"
                    ? t("потерял связь")
                    : t("смотрит на курсор")}
            </div>
          </div>
          <div className="relative flex flex-1 items-center justify-center py-2">
            {festive && <Snowman size={44} className="absolute bottom-0 right-0 opacity-90" />}
            <Companion state={companion} size={148} festive={festive} />
          </div>
          <div className="w-full rounded-lg border border-line bg-white/[0.03] px-2 py-1.5 text-center font-mono text-[9px] uppercase tracking-[0.12em] text-faint">
            {t(" нажми · перетащи · дважды ")}</div>
        </motion.section>
      </div>

      <motion.section
        custom={7}
        variants={rise}
        initial="hidden"
        animate="show"
        className="glass mt-3 rounded-2xl p-4"
      >
        <div className="flex items-center justify-between">
          <div className="eyebrow">{t("выход по сессиям")}</div>
          <Cpu size={13} className="text-faint" />
        </div>
        <div className="mt-3 grid grid-cols-1 gap-x-6 gap-y-3 md:grid-cols-2">
          {busiest.slice(0, 6).map((session) => {
            const max = busiest[0]?.tokens?.output ?? 1
            const value = session.tokens?.output ?? 0
            return (
              <div key={session.id}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate text-[11.5px] text-muted">{session.title?.trim() || t("Без названия")}</span>
                  <span className="shrink-0 font-mono text-[10px] text-faint">{compact(value)}</span>
                </div>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/[0.06]">
                  <motion.div
                    className="h-full rounded-full bg-gradient-to-r from-accent/90 to-accent-soft/70"
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(3, (value / Math.max(1, max)) * 100)}%` }}
                    transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1], delay: 0.15 }}
                  />
                </div>
              </div>
            )
          })}
          {busiest.length === 0 && <p className="text-[12px] text-faint">{t("Нет данных.")}</p>}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line pt-3">
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-faint">
            {t(" кэш-хиты ")}<span className="flex items-center gap-1 text-ok">
              <ArrowUpRight size={11} /> {compact(studio.totals.cache)}
            </span>
          </span>
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-faint">
            {t(" рассуждения ")}<span className="flex items-center gap-1 text-muted">
              <ArrowDownRight size={11} /> {compact(studio.totals.reasoning)}
            </span>
          </span>
        </div>
      </motion.section>
    </div>
  )
}

