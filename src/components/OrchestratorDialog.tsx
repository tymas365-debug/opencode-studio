import { useEffect, useState } from "react"
import { Workflow } from "lucide-react"
import { t } from "../lib/i18n"
import { Overlay } from "./Overlay"

export function OrchestratorDialog({
  open,
  onClose,
  onStart,
}: {
  open: boolean
  onClose: () => void
  onStart: (text: string) => void
}) {
  const [text, setText] = useState("")

  useEffect(() => {
    if (open) setText("")
  }, [open])

  const start = () => {
    if (!text.trim()) return
    onStart(text.trim())
    onClose()
  }

  return (
    <Overlay
      open={open}
      onClose={onClose}
      label={t("Дирижёр")}
      width={560}
      top={14}
      icon={<Workflow size={15} />}
      title={t("Дирижёр")}
      hint={t("Дирижёр — это отдельный чат, который сам запускает другие сессии и копии проекта, следит за ними и возвращается к тебе с итогом.")}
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
            <Workflow size={11} />
            {t("Запустить дирижёра")}
          </button>
        </div>
      }
    >
      <textarea
        autoFocus
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if ((event.ctrlKey || event.metaKey) && event.key === "Enter") start()
        }}
        rows={5}
        placeholder={t("Опиши большую цель: что нужно сделать целиком")}
        aria-label={t("Цель для дирижёра")}
        className="w-full resize-none rounded-xl border border-line-field bg-white/[0.04] px-3 py-2.5 text-[12.5px] leading-relaxed text-text outline-none transition-colors placeholder:text-faint focus:border-accent/60"
      />
    </Overlay>
  )
}
