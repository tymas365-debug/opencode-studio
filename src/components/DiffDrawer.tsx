import { createPortal } from "react-dom"
import { AnimatePresence, motion } from "motion/react"
import { FileDiff as FileDiffIcon, RefreshCw, X } from "lucide-react"
import type { FileDiff } from "../lib/types"
import { t } from "../lib/i18n"


interface DiffDrawerProps {
  open: boolean
  diffs: FileDiff[]
  loading: boolean
  onClose: () => void
  onRefresh: () => void
}

const STATUS: Record<FileDiff["status"], { label: string; tone: string }> = {
  added: { label: t("новый"), tone: "text-ok" },
  deleted: { label: t("удалён"), tone: "text-bad" },
  modified: { label: t("изменён"), tone: "text-warn" },
}

export function DiffDrawer({ open, diffs, loading, onClose, onRefresh }: DiffDrawerProps) {
  const additions = diffs.reduce((sum, item) => sum + item.additions, 0)
  const deletions = diffs.reduce((sum, item) => sum + item.deletions, 0)

  if (typeof document === "undefined") return null

  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]"
          />
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 320, damping: 34 }}
            className="fixed right-0 top-0 z-50 flex h-dvh w-full max-w-[560px] flex-col border-l border-line bg-[#0b0910]/95 backdrop-blur-2xl"
            aria-label={t("Изменения файлов")}
          >
            <div className="flex items-center gap-3 border-b border-line px-5 py-4">
              <span className="grid size-8 place-items-center rounded-lg border border-line bg-white/[0.04] text-muted">
                <FileDiffIcon size={14} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] text-text">{t("Изменения сессии")}</div>
                <div className="mt-0.5 font-mono text-[10px] text-faint">
                  {diffs.length} {t(" файлов · ")}<span className="text-ok">+{additions}</span>{" "}
                  <span className="text-bad">−{deletions}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={onRefresh}
                className="grid size-8 place-items-center rounded-lg border border-line text-muted transition-colors hover:text-text"
                aria-label={t("Обновить изменения")}
              >
                <RefreshCw size={13} />
              </button>
              <button
                type="button"
                onClick={onClose}
                className="grid size-8 place-items-center rounded-lg border border-line text-muted transition-colors hover:text-text"
                aria-label={t("Закрыть")}
              >
                <X size={14} />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
              {loading && <p className="py-10 text-center text-[12.5px] text-faint">{t("Собираю диф…")}</p>}
              {!loading && diffs.length === 0 && (
                <p className="py-10 text-center text-[12.5px] text-faint">{t("В этой сессии файлы не менялись.")}</p>
              )}
              <div className="space-y-3">
                {diffs.map((diff) => {
                  const status = STATUS[diff.status] ?? STATUS.modified
                  return (
                    <details key={diff.file} className="group overflow-hidden rounded-xl border border-line bg-white/[0.02]">
                      <summary className="flex cursor-pointer items-center gap-2 px-3 py-2.5 text-[12px]">
                        <span className={`font-mono text-[9px] uppercase tracking-[0.12em] ${status.tone}`}>{status.label}</span>
                        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-text/85" title={diff.file}>
                          {diff.file}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-ok">+{diff.additions}</span>
                        <span className="shrink-0 font-mono text-[10px] text-bad">−{diff.deletions}</span>
                      </summary>
                      <pre className="max-h-[420px] overflow-auto border-t border-line bg-black/40 px-3 py-2.5 font-mono text-[11px] leading-relaxed">
                        {diff.patch.split("\n").map((line, index) => (
                          <div
                            key={index}
                            className={
                              line.startsWith("+")
                                ? "text-ok/90"
                                : line.startsWith("-")
                                  ? "text-bad/90"
                                  : line.startsWith("@@")
                                    ? "text-accent/80"
                                    : "text-muted/80"
                            }
                          >
                            {line || " "}
                          </div>
                        ))}
                      </pre>
                    </details>
                  )
                })}
              </div>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>,
    document.body,
  )
}
