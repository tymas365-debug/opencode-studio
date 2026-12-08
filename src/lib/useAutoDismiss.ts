import { useEffect, useRef, useState } from "react"

/**
 * Auto-dismiss with the pause WCAG 2.2.1 asks for: hovering or focusing the
 * toast stops the clock, leaving resumes with the time that was left.
 */
export function useAutoDismiss(active: boolean, dismiss: () => void, ms: number) {
  const [paused, setPaused] = useState(false)
  const left = useRef(ms)
  const started = useRef(0)

  useEffect(() => {
    if (!active) {
      left.current = ms
      return
    }
    if (paused) return
    started.current = Date.now()
    const timer = window.setTimeout(dismiss, left.current)
    return () => {
      window.clearTimeout(timer)
      left.current = Math.max(1500, left.current - (Date.now() - started.current))
    }
  }, [active, paused, dismiss, ms])

  return {
    onMouseEnter: () => setPaused(true),
    onMouseLeave: () => setPaused(false),
    onFocus: () => setPaused(true),
    onBlur: () => setPaused(false),
  }
}
