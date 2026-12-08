import type { CSSProperties, ReactNode } from "react"
import { createPortal } from "react-dom"
import { AnimatePresence, motion } from "motion/react"
import { X } from "lucide-react"
import { t } from "../lib/i18n"
import { useDialog } from "../lib/useDialog"

/**
 * One shell for every floating panel: scrim, entrance, focus contract, header
 * and footer. Dialogs stopped drifting apart — same width clamp, same shadow,
 * same close button — and the palette reuses it by supplying its own header.
 */
interface OverlayProps {
  open: boolean
  onClose: () => void
  /** Accessible name, announced by screen readers. */
  label: string
  /** Panel width in px, clamped to the viewport. */
  width?: number
  /** Distance from the top of the viewport, in vh. */
  top?: number
  /** Optional cap on the panel height, in vh. */
  maxHeight?: number
  icon?: ReactNode
  title?: ReactNode
  hint?: ReactNode
  /** Replaces the default icon/title/close header (the palette brings its own field). */
  header?: ReactNode
  /** Rendered as-is, so the caller keeps its own alignment and spacing. */
  footer?: ReactNode
  /** Panel padding. Turn off for edge-to-edge lists that draw their own separators. */
  pad?: boolean
  className?: string
  bodyClassName?: string
  children: ReactNode
}

export function Overlay({
  open,
  onClose,
  label,
  width = 560,
  top = 12,
  maxHeight,
  icon,
  title,
  hint,
  header,
  footer,
  pad = true,
  className = "",
  bodyClassName = "",
  children,
}: OverlayProps) {
  const panel = useDialog<HTMLDivElement>(open, onClose)

  if (typeof document === "undefined") return null

  const style: CSSProperties = {
    width: `min(${width}px, calc(100vw - 32px))`,
    top: `${top}vh`,
    maxHeight: maxHeight ? `${maxHeight}vh` : undefined,
  }

  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={onClose}
            className="fixed inset-0 z-[70] bg-black/45 backdrop-blur-[2px]"
          />
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-label={label}
            tabIndex={-1}
            initial={{ opacity: 0, y: 8, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.15 }}
            style={style}
            className={`fixed left-1/2 z-[71] flex -translate-x-1/2 flex-col rounded-2xl border border-line bg-[#0b0910]/97 shadow-[0_40px_90px_-30px_rgba(0,0,0,0.95)] backdrop-blur-2xl outline-none ${
              pad ? "p-5" : "overflow-hidden"
            } ${className}`}
          >
            {header ?? (
              <div className="flex items-start gap-3">
                {icon && (
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-accent/30 bg-accent/10 text-accent">
                    {icon}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] text-text">{title}</div>
                  {hint && <div className="mt-1 text-[11.5px] leading-relaxed text-muted">{hint}</div>}
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t("Закрыть")}
                  className="grid size-7 shrink-0 place-items-center rounded-md text-faint transition-colors hover:text-text"
                >
                  <X size={13} />
                </button>
              </div>
            )}

            <div className={`flex min-h-0 flex-1 flex-col ${pad ? "mt-4" : ""} ${bodyClassName}`}>{children}</div>

            {footer}
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body,
  )
}
