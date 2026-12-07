import { useEffect, useRef } from "react"

interface Flake {
  x: number
  y: number
  r: number
  vy: number
  drift: number
  phase: number
  gold: boolean
  alpha: number
}

/** Canvas snow that reacts to the pointer: flakes get pushed aside. */
export function Snow({ count = 80 }: { count?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const context = canvas.getContext("2d")
    if (!context) return

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const pointer = { x: -9999, y: -9999 }
    const flakes: Flake[] = []
    let width = 0
    let height = 0
    let raf = 0
    let running = true

    const spawn = (top = false): Flake => ({
      x: Math.random() * width,
      y: top ? -12 : Math.random() * height,
      r: 0.8 + Math.random() * 2.1,
      vy: 14 + Math.random() * 34,
      drift: 8 + Math.random() * 24,
      phase: Math.random() * Math.PI * 2,
      gold: Math.random() < 0.08,
      alpha: 0.32 + Math.random() * 0.55,
    })

    const resize = () => {
      const dpr = Math.min(1.5, window.devicePixelRatio || 1)
      width = window.innerWidth
      height = window.innerHeight
      canvas.width = Math.floor(width * dpr)
      canvas.height = Math.floor(height * dpr)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
      if (flakes.length === 0) for (let index = 0; index < count; index++) flakes.push(spawn())
    }

    const paint = (flake: Flake) => {
      context.beginPath()
      context.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2)
      context.fillStyle = flake.gold
        ? `rgba(255, 209, 102, ${flake.alpha})`
        : `rgba(236, 245, 255, ${flake.alpha})`
      context.fill()
    }

    const draw = (time: number) => {
      context.clearRect(0, 0, width, height)
      for (const flake of flakes) {
        flake.x += (Math.sin(time / 1400 + flake.phase) * flake.drift) / 60
        flake.y += flake.vy / 60

        const dx = flake.x - pointer.x
        const dy = flake.y - pointer.y
        const distance = Math.hypot(dx, dy)
        if (distance < 132) {
          const push = (132 - distance) / 132
          flake.x += (dx / (distance || 1)) * push * 2.8
          flake.y += (dy / (distance || 1)) * push * 1.5
        }

        if (flake.y > height + 10 || flake.x < -24 || flake.x > width + 24) {
          Object.assign(flake, spawn(true), { x: Math.random() * width })
        }
        paint(flake)
      }
      if (running) raf = requestAnimationFrame(draw)
    }

    const onMove = (event: PointerEvent) => {
      pointer.x = event.clientX
      pointer.y = event.clientY
    }
    const onLeave = () => {
      pointer.x = -9999
      pointer.y = -9999
    }

    resize()
    if (reduce) {
      for (const flake of flakes) paint(flake)
    } else {
      raf = requestAnimationFrame(draw)
    }

    window.addEventListener("resize", resize)
    window.addEventListener("pointermove", onMove, { passive: true })
    document.addEventListener("pointerleave", onLeave)

    return () => {
      running = false
      cancelAnimationFrame(raf)
      window.removeEventListener("resize", resize)
      window.removeEventListener("pointermove", onMove)
      document.removeEventListener("pointerleave", onLeave)
    }
  }, [count])

  return <canvas ref={ref} className="snowfall" aria-hidden="true" />
}

