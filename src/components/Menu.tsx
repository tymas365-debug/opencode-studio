import { useEffect, useId, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { AnimatePresence, motion } from "motion/react"
import { focusablesIn, useDialog } from "../lib/useDialog"
import { claimPopover, releasePopover } from "../lib/popover"

interface DropdownProps {
  trigger: ReactNode
  children: (close: () => void) => ReactNode
  align?: "left" | "right"
  placement?: "bottom" | "top"
  title: string
  width?: number
}

export function Dropdown({ trigger, children, align = "right", placement = "bottom", title, width = 210 }: DropdownProps) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const keyboard = useRef(false)
  const id = useId()

  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    claimPopover(close)
    if (keyboard.current) focusablesIn(menu.current)[0]?.focus()
    const onDown = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        triggerRef.current?.focus()
        setOpen(false)
        return
      }
      if (!menu.current?.contains(document.activeElement)) return
      const items = focusablesIn(menu.current)
      if (items.length === 0) return
      const index = items.indexOf(document.activeElement as HTMLElement)
      if (event.key === "ArrowDown") {
        event.preventDefault()
        items[(index + 1 + items.length) % items.length].focus()
      } else if (event.key === "ArrowUp") {
        event.preventDefault()
        items[(index - 1 + items.length) % items.length].focus()
      } else if (event.key === "Home") {
        event.preventDefault()
        items[0].focus()
      } else if (event.key === "End") {
        event.preventDefault()
        items[items.length - 1].focus()
      }
    }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      releasePopover(close)
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  const above = placement === "top"

  return (
    <div ref={box} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={title}
        onClick={() => {
          keyboard.current = false
          setOpen((state) => !state)
        }}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
          event.preventDefault()
          keyboard.current = true
          setOpen(true)
        }}
        className="flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white/[0.04] px-2 text-muted transition-colors hover:border-white/25 hover:text-text"
      >
        {trigger}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            ref={menu}
            id={id}
            role="menu"
            aria-label={title}
            initial={{ opacity: 0, y: above ? 4 : -4, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: above ? 4 : -4, scale: 0.97 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            style={{
              width,
              transformOrigin: `${above ? "bottom" : "top"} ${align === "right" ? "right" : "left"}`,
            }}
            className={`glass-pop absolute z-40 overflow-hidden rounded-xl p-1.5 ${
              above ? "bottom-full mb-2" : "top-full mt-2"
            } ${align === "right" ? "right-0" : "left-0"}`}
          >
            {children(() => setOpen(false))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

interface MenuItemProps {
  icon: ReactNode
  label: string
  hint?: string
  danger?: boolean
  onClick: () => void
}

export function MenuItem({ icon, label, hint, danger, onClick }: MenuItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] transition-colors ${
        danger ? "text-bad hover:bg-bad/10" : "text-muted hover:bg-white/[0.06] hover:text-text"
      }`}
    >
      <span className="shrink-0 opacity-80">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {hint && <span className="shrink-0 font-mono text-[10.5px] text-faint">{hint}</span>}
    </button>
  )
}

interface DialogProps {
  open: boolean
  title: string
  description?: string
  size?: "sm" | "lg"
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
}

export function Dialog({ open, title, description, size = "sm", onClose, children, footer }: DialogProps) {
  const panel = useDialog<HTMLDivElement>(open, onClose)

  if (typeof document === "undefined") return null

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-[60] grid place-items-center bg-black/55 p-4 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            tabIndex={-1}
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            onClick={(event) => event.stopPropagation()}
            className={`glass w-full rounded-2xl p-5 outline-none ${size === "lg" ? "max-w-[620px]" : "max-w-[420px]"}`}
          >
            <h2 className="font-display text-[17px] font-medium tracking-tight text-text">{title}</h2>
            {description && <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">{description}</p>}
            <div className="mt-4">{children}</div>
            {footer && <div className="mt-5 flex justify-end gap-2">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

