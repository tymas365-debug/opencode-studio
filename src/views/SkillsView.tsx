import { useMemo } from "react"
import { BrainCircuit, Plus, Sparkles } from "lucide-react"
import type { Studio } from "../hooks/useStudio"
import type { SkillInfo } from "../lib/types"
import { t } from "../lib/i18n"


interface SkillsViewProps {
  studio: Studio
  query: string
  onAttach: (skill: SkillInfo) => void
}

/** Everything the installed OpenCode can do, in one place: skills with one-click attach. */
export function SkillsView({ studio, query, onAttach }: SkillsViewProps) {
  const needle = query.trim().toLowerCase()
  const skills = useMemo(() => {
    const list = studio.skills ?? []
    if (!needle) return list
    return list.filter((skill) =>
      `${skill.name} ${skill.description ?? ""} ${skill.id}`.toLowerCase().includes(needle),
    )
  }, [needle, studio.skills])

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 xl:px-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-faint">
          {studio.skills.length} {t(" скиллов · из установленного OpenCode ")}</div>
        <div className="flex items-center gap-1.5 font-mono text-[10px] text-faint">
          <Sparkles size={11} className="text-accent/80" />
          {t(" скилл прикрепляется к следующему сообщению ")}</div>
      </div>

      {skills.length === 0 ? (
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
                  <h3 className="truncate text-[13px] font-medium text-text" title={skill.name}>
                    {skill.name}
                  </h3>
                  <div className="mt-0.5 truncate font-mono text-[9.5px] text-faint" title={skill.id}>
                    {skill.id}
                  </div>
                </div>
              </div>

              <p className="mt-2.5 line-clamp-3 min-h-[42px] text-[12px] leading-relaxed text-muted">
                {skill.description?.trim() || t("Без описания — скилл подключается к сообщению целиком.")}
              </p>

              <div className="mt-auto flex items-center justify-between gap-2 pt-3">
                <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-faint">skill</span>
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
    </div>
  )
}
