import { useEffect, useState } from "react"
import { Target } from "lucide-react"
import { t } from "../lib/i18n"
import { Overlay } from "./Overlay"


interface GoalDialogProps {
  open: boolean
  onClose: () => void
  onStart: (goal: { text: string; maxTurns: number; maxTokens: number }) => void
}

const TURNS = [3, 5, 10, 20]
const BUDGETS = [
  { value: 0, label: t("без лимита") },
  { value: 500_000, label: "500k tok" },
  { value: 1_000_000, label: "1M tok" },
  { value: 2_000_000, label: "2M tok" },
  { value: 5_000_000, label: "5M tok" },
]

export function GoalDialog({ open, onClose, onStart }: GoalDialogProps) {
  const [text, setText] = useState("")
  const [turns, setTurns] = useState(5)
  const [budget, setBudget] = useState(1_000_000)

  useEffect(() => {
    if (!open) return
    setText("")
    setTurns(5)
    setBudget(1_000_000)
  }, [open])

  const start = () => {
    if (!text.trim()) return
    onStart({ text: text.trim(), maxTurns: turns, maxTokens: budget })
    onClose()
  }

  return (
    <Overlay
      open={open}
      onClose={onClose}
      label={t("Цель сессии")}
      width={560}
      top={14}
      icon={<Target size={15} />}
      title={t("Цель сессии")}
      hint={t(" Агент продолжит сам после каждого хода, пока не напишет «ГОТОВО». Остановится на запросе разрешения, лимите, ошибке или двух ходах без действий. ")}
      footer={
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg border border-line px-3 text-[11.5px] text-muted transition-colors hover:text-text"
          >
            {t("Отмена")}
          </button>
          <button
            type="button"
            onClick={start}
            disabled={!text.trim()}
            className="flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-[11.5px] font-medium text-on-accent disabled:opacity-40"
          >
            <Target size={11} />
            {t("Запустить цель")}
          </button>
        </div>
      }
    >
      <textarea
        data-autofocus
        autoFocus
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
            event.preventDefault()
            start()
          }
        }}
        rows={3}
        placeholder={t("Критерий готовности: что должно быть верно, когда цель выполнена")}
        className="w-full resize-none rounded-xl border border-line-field bg-white/[0.04] px-3 py-2.5 text-[12.5px] leading-relaxed text-text outline-none transition-colors placeholder:text-faint focus:border-accent/60"
      />

      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-3">
        <label className="flex items-center gap-2 text-[11.5px] text-muted">
          {t("ходов")}
          <select
            value={turns}
            onChange={(event) => setTurns(Number(event.target.value))}
            className="h-7 rounded-lg border border-line-field bg-white/[0.05] px-2 font-mono text-[11px] text-text outline-none"
          >
            {TURNS.map((value) => (
              <option key={value} value={value} className="bg-ink-800">
                {value}
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-2 text-[11.5px] text-muted">
          {t("бюджет")}
          <select
            value={budget}
            onChange={(event) => setBudget(Number(event.target.value))}
            className="h-7 rounded-lg border border-line-field bg-white/[0.05] px-2 font-mono text-[11px] text-text outline-none"
          >
            {BUDGETS.map((option) => (
              <option key={option.value} value={option.value} className="bg-ink-800">
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <span className="ml-auto font-mono text-[10.5px] text-faint">Ctrl Enter</span>
      </div>
    </Overlay>
  )
}
