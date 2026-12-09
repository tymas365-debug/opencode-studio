import type { ReactNode } from "react"
import { Overlay } from "./Overlay"
import { t } from "../lib/i18n"

/**
 * A destructive action asks first. Compaction throws away detail, so it goes
 * through the same shell every other dialog uses instead of firing on one click.
 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  hint,
  confirmLabel,
  icon,
  danger,
}: {
  open: boolean
  onClose: () => void
  onConfirm: () => void
  title: string
  hint: string
  confirmLabel: string
  icon?: ReactNode
  danger?: boolean
}) {
  return (
    <Overlay
      open={open}
      onClose={onClose}
      label={title}
      width={420}
      icon={icon}
      title={title}
      hint={hint}
      footer={
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg border border-line px-3 text-[12px] text-muted transition-colors hover:text-text"
          >
            {t("Отмена")}
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm()
              onClose()
            }}
            className={`h-8 rounded-lg border px-3 text-[12px] transition-colors ${
              danger
                ? "border-bad/45 bg-bad/15 text-bad hover:bg-bad/25"
                : "border-accent/40 bg-accent/15 text-accent hover:bg-accent/25"
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      }
    >
      <div />
    </Overlay>
  )
}
