import { useEffect, useState } from "react"
import { Check, FileInput, Loader2, TriangleAlert } from "lucide-react"
import { local, type CopyChange } from "../lib/local"
import { t } from "../lib/i18n"
import { Overlay } from "./Overlay"

/**
 * "Take the work": the copy exists, the agent wrote in it, and now the changes
 * have to come back to the real project. Files are copied, never merged: an
 * overwrite is visible in the list before it happens.
 */
export function ApplyCopyDialog({
  open,
  worktreeID,
  label,
  onClose,
  onApplied,
}: {
  open: boolean
  worktreeID: string | null
  label: string
  onClose: () => void
  onApplied: (count: number) => void
}) {
  const [files, setFiles] = useState<CopyChange[]>([])
  const [skipped, setSkipped] = useState<string[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open || !worktreeID) return
    setFiles([])
    setSelected(new Set())
    setSkipped([])
    setError(null)
    setLoading(true)
    void local
      .worktreeChanges(worktreeID)
      .then((answer) => {
        if (!answer.ok) {
          setError(t("Не удалось прочитать изменения копии"))
          return
        }
        setFiles((answer.files ?? []).filter((file) => file.status !== "D"))
        setSkipped((answer.files ?? []).filter((file) => file.status === "D").map((file) => file.path))
      })
      .catch(() => setError(t("Не удалось прочитать изменения копии")))
      .finally(() => setLoading(false))
  }, [open, worktreeID])

  const toggle = (path: string) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  const apply = async () => {
    if (!worktreeID) return
    const paths = [...selected]
    if (!paths.length) return
    setBusy(true)
    setError(null)
    try {
      const answer = await local.applyWorktree(worktreeID, paths)
      if (!answer.ok) {
        setError(t("Не удалось перенести файлы"))
        return
      }
      onApplied(answer.copied?.length ?? 0)
      onClose()
    } catch {
      setError(t("Не удалось перенести файлы"))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Overlay
      open={open}
      onClose={onClose}
      label={t("Изменения копии")}
      width={620}
      top={10}
      maxHeight={80}
      icon={<FileInput size={15} />}
      title={t("Взять изменения из копии")}
      hint={t(" Файлы копируются в проект поверх текущих. Слияния нет: то, что вы отметите, заменит файл целиком. Удаления не переносятся. ")}
      footer={
        <div className="mt-4 flex items-center gap-2">
          <span className="min-w-0 flex-1 font-mono text-[10.5px] text-faint">
            {label ? t("копия: {label}", { label }) : ""}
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
            onClick={() => void apply()}
            disabled={busy || selected.size === 0}
            className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-[11.5px] font-medium text-on-accent disabled:opacity-40"
          >
            {busy ? <Loader2 size={11} className="animate-spin" /> : <Check size={11} />}
            {t("Перенести в проект ({n})", { n: selected.size })}
          </button>
        </div>
      }
    >
      {loading && (
        <p className="flex items-center gap-2 py-6 text-[12px] text-muted">
          <Loader2 size={12} className="animate-spin" />
          {t("читаю изменения…")}
        </p>
      )}

      {!loading && error && (
        <p className="flex items-start gap-2 rounded-lg border border-bad/30 bg-bad/[0.07] px-3 py-2 text-[11.5px] text-bad">
          <TriangleAlert size={12} className="mt-0.5 shrink-0" />
          {error}
        </p>
      )}

      {!loading && !error && files.length === 0 && (
        <p className="py-6 text-center text-[11.5px] text-faint">{t("Копия не изменилась: переносить нечего.")}</p>
      )}

      {files.length > 0 && (
        <div className="max-h-[46vh] overflow-y-auto rounded-xl border border-line">
          {files.map((file) => {
            const active = selected.has(file.path)
            return (
              <button
                key={file.path}
                type="button"
                aria-pressed={active}
                onClick={() => toggle(file.path)}
                className={`flex w-full items-center gap-2.5 border-b border-line/50 px-3 py-1.5 text-left transition-colors last:border-0 ${
                  active ? "bg-accent/[0.07]" : "hover:bg-white/[0.04]"
                }`}
              >
                <span
                  className={`grid size-4 shrink-0 place-items-center rounded border ${
                    active ? "border-accent/60 bg-accent/20 text-accent" : "border-line text-transparent"
                  }`}
                >
                  <Check size={10} />
                </span>
                <span className="w-4 shrink-0 font-mono text-[10.5px] text-faint">{file.status}</span>
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-text/80">{file.path}</span>
              </button>
            )
          })}
        </div>
      )}

      {skipped.length > 0 && (
        <p className="mt-2 text-[11px] leading-relaxed text-faint">
          {t("Удалённые файлы не переносятся: {list}", { list: skipped.join(", ") })}
        </p>
      )}
    </Overlay>
  )
}
