import { useEffect, useMemo, useState } from "react"
import { BrainCircuit, Plus, Plug, Server, Sparkles } from "lucide-react"
import type { Studio } from "../hooks/useStudio"
import type { SkillInfo } from "../lib/types"
import { api } from "../lib/api"
import { t } from "../lib/i18n"


type McpEntry = { name: string; status?: { status?: string }; title?: string }
type PluginEntry = { id: string; source?: { type?: string } }


interface SkillsViewProps {
  studio: Studio
  query: string
  onAttach: (skill: SkillInfo) => void
}

/** Everything the installed OpenCode can do, in one place: skills with one-click attach. */
export function SkillsView({ studio, query, onAttach }: SkillsViewProps) {
  const needle = query.trim().toLowerCase()
  const [mcp, setMcp] = useState<McpEntry[] | null>(null)
  const [plugins, setPlugins] = useState<PluginEntry[] | null>(null)
  const [toolsFailed, setToolsFailed] = useState(false)

  // What the agent can actually reach: MCP servers and plugins live outside the
  // skill catalogue, but they are the same question — "what can it do here".
  useEffect(() => {
    let alive = true
    void Promise.all([api.mcp().catch(() => null), api.plugins().catch(() => null)]).then(([servers, list]) => {
      if (!alive) return
      if (!servers && !list) setToolsFailed(true)
      setMcp(servers?.data ?? [])
      setPlugins(list?.data ?? [])
    })
    return () => {
      alive = false
    }
  }, [studio.synced])

  const skills = useMemo(() => {
    const list = studio.skills ?? []
    if (!needle) return list
    return list.filter((skill) =>
      `${skill.name} ${skill.description ?? ""} ${skill.id}`.toLowerCase().includes(needle),
    )
  }, [needle, studio.skills])

  return (
    <div tabIndex={0} className="scroll-area min-h-0 flex-1 overflow-y-auto px-6 pb-6 outline-none xl:px-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">
          {studio.skills.length} {t(" скиллов · из установленного OpenCode ")}</div>
        <div className="flex items-center gap-1.5 font-mono text-[11px] text-faint">
          <Sparkles size={11} className="text-accent/80" />
          {t(" скилл прикрепляется к следующему сообщению ")}</div>
      </div>

      {!studio.synced && (
        <div aria-hidden="true" className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="glass h-[150px] animate-pulse rounded-2xl p-4">
              <div className="h-3 w-1/2 rounded-full bg-white/[0.07]" />
              <div className="mt-2.5 h-2.5 w-full rounded-full bg-white/[0.05]" />
              <div className="mt-1.5 h-2.5 w-4/5 rounded-full bg-white/[0.05]" />
            </div>
          ))}
        </div>
      )}

      {studio.synced && skills.length === 0 ? (
        <div className="glass grid place-items-center rounded-2xl px-6 py-16 text-center">
          <div className="grid size-11 place-items-center rounded-2xl border border-line bg-white/[0.04]">
            <BrainCircuit size={18} className="text-accent" />
          </div>
          <p className="mt-3 text-[13px] text-text">{needle ? t("Ничего не нашлось") : t("Скиллов пока нет")}</p>
          <p className="mt-1 max-w-[46ch] text-[12px] leading-relaxed text-muted">
            {needle
              ? t("Попробуй другой запрос.")
              : t("Скиллы появляются здесь автоматически, если они установлены в OpenCode (~/.config/opencode/skills).")}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {skills.map((skill) => (
            <article key={skill.id} className="glass group flex min-h-[132px] flex-col rounded-2xl p-4">
              <div className="flex items-start gap-2.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-white/[0.04]">
                  <BrainCircuit size={14} className="text-accent" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-[13px] font-medium text-text" title={skill.name}>
                    {skill.name}
                  </h2>
                  <div className="mt-0.5 truncate font-mono text-[10.5px] text-faint" title={skill.id}>
                    {skill.id}
                  </div>
                </div>
              </div>

              <p className="mt-2.5 line-clamp-3 min-h-[42px] text-[12px] leading-relaxed text-muted">
                {skill.description?.trim() || t("Без описания — скилл подключается к сообщению целиком.")}
              </p>

              <div className="mt-auto flex items-center justify-between gap-2 pt-3">
                <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-faint">skill</span>
                <button
                  type="button"
                  onClick={() => onAttach(skill)}
                  className="flex h-7 items-center gap-1 rounded-lg border border-line bg-white/[0.04] px-2.5 text-[11px] text-muted transition-colors hover:border-white/25 hover:text-text"
                >
                  <Plus size={11} />
                  {t(" В сообщение ")}</button>
              </div>
            </article>
          ))}
        </div>
      )}

      <section className="glass mt-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="eyebrow flex items-center gap-2">
            <Server size={12} />
            {t("MCP-серверы")}
          </div>
          <span className="font-mono text-[10.5px] text-faint">
            {mcp === null ? t("читаю…") : `${mcp.length} ${t("подключено")}`}
          </span>
        </div>

        {toolsFailed && (
          <p className="mt-2 font-mono text-[11px] text-faint">
            {t("Сервис не отдал список инструментов — обнови страницу или проверь OpenCode.")}
          </p>
        )}

        {mcp && mcp.length === 0 && !toolsFailed && (
          <p className="mt-2 font-mono text-[11px] text-faint">
            {t("MCP-серверов нет. Подключаются в OpenCode (opencode mcp add).")}
          </p>
        )}

        {mcp && mcp.length > 0 && (
          <ul className="mt-2 divide-y divide-line/50">
            {mcp.map((server) => {
              const status = server.status?.status ?? "unknown"
              const tone = status === "connected" ? "bg-ok" : status === "failed" || status === "error" ? "bg-bad" : "bg-white/25"
              return (
                <li key={server.name} className="flex items-center gap-2 py-1.5">
                  <span className={`size-1.5 shrink-0 rounded-full ${tone}`} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-text/85">{server.name}</span>
                  {server.title && <span className="min-w-0 truncate text-[10.5px] text-faint">{server.title}</span>}
                  <span className={`shrink-0 font-mono text-[10px] uppercase tracking-[0.1em] ${status === "connected" ? "text-ok" : "text-faint"}`}>
                    {status === "connected" ? t("на связи") : status}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="glass mt-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="eyebrow flex items-center gap-2">
            <Plug size={12} />
            {t("Плагины")}
          </div>
          <span className="font-mono text-[10.5px] text-faint">
            {plugins === null ? t("читаю…") : `${plugins.length}`}
          </span>
        </div>

        {plugins && plugins.length === 0 && (
          <p className="mt-2 font-mono text-[11px] text-faint">{t("Плагинов нет.")}</p>
        )}

        {plugins && plugins.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {plugins.map((plugin) => (
              <span
                key={plugin.id}
                className="rounded-md border border-line bg-white/[0.03] px-2 py-0.5 font-mono text-[10.5px] text-muted"
                title={plugin.source?.type ? t("источник: {type}", { type: plugin.source.type }) : undefined}
              >
                {plugin.id}
              </span>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
