import { useEffect, useRef, useState } from "react"

/** Counts from the previous value to the next one, so numbers feel alive but stay readable. */
export function useCountUp(value: number, duration = 720) {
  const [display, setDisplay] = useState(value)
  const previous = useRef(value)

  useEffect(() => {
    const from = previous.current
    const to = value
    if (from === to) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      previous.current = to
      setDisplay(to)
      return
    }
    const start = performance.now()
    let frame = 0
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - progress, 3)
      setDisplay(from + (to - from) * eased)
      if (progress < 1) frame = requestAnimationFrame(tick)
      else previous.current = to
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [value, duration])

  return display
}
