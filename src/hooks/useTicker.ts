import { useEffect, useState } from "react"

/** A cheap shared clock for elapsed-time labels: ticks only while `active`. */
export function useTicker(active: boolean, interval = 1000): number {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), interval)
    return () => window.clearInterval(timer)
  }, [active, interval])

  return now
}
