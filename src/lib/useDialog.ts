import { useEffect, useRef } from "react"

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function focusablesIn(node: HTMLElement | null): HTMLElement[] {
  if (!node) return []
  return Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement,
  )
}

/**
 * Modal keyboard contract shared by every overlay: focus moves in on open,
 * Tab cycles inside, Escape closes, and focus returns to the trigger.
 * Pair it with role="dialog" aria-modal="true".
 *
 * `onClose` is read through a ref on purpose: callers pass an inline arrow, and
 * a dependency on it re-ran the effect on every parent render — which stole
 * focus back to the first button while the user was typing (see critique F1).
 */
export function useDialog<T extends HTMLElement>(open: boolean, onClose: () => void) {
  const ref = useRef<T>(null)
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    if (!open) return
    const node = ref.current
    const previous = document.activeElement as HTMLElement | null
    const preferred = node?.querySelector<HTMLElement>("[data-autofocus]")
    const first = preferred ?? focusablesIn(node)[0] ?? node
    first?.focus?.()

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation()
        close.current()
        return
      }
      if (event.key !== "Tab") return
      const items = focusablesIn(node)
      if (items.length === 0) return
      const head = items[0]
      const tail = items[items.length - 1]
      if (!event.shiftKey && document.activeElement === tail) {
        event.preventDefault()
        head.focus()
      } else if (event.shiftKey && document.activeElement === head) {
        event.preventDefault()
        tail.focus()
      }
    }

    document.addEventListener("keydown", onKey, true)
    return () => {
      document.removeEventListener("keydown", onKey, true)
      if (previous && document.contains(previous)) previous.focus()
    }
  }, [open])

  return ref
}
