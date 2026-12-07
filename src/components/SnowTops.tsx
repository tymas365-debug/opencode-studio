import { useEffect, useRef } from "react"

interface Cap {
  el: Element
  scroller: HTMLElement | null
  left: number
  top: number
  width: number
  height: number
  clipTop: number
  clipBottom: number
  step: number
  heights: number[]
  targets: number[]
  lit: number[]
  phase: number
}

interface Crumb {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  life: number
  max: number
  gold: boolean
}

const BULBS = ["#ff5d6c", "#ffd166", "#4fd1c5", "#ffb703"]

/**
 * Snow that settles on the top edge of every glass panel.
 * Moving the pointer through it wipes the drift and knocks crumbs off the ledge;
 * a small garland lies along the same edge and lights up as the pointer passes.
 */
export function SnowTops() {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return

    const caps: Cap[] = []
    const crumbs: Crumb[] = []
    const puffs: { x: number; y: number; r: number; life: number; max: number }[] = []
    const pointer = { x: -9999, y: -9999, vx: 0, vy: 0 }
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    let width = 0
    let height = 0
    let raf = 0
    let last = 0
    let timer = 0
    let running = true
    let dirty = true
    let quiet = 0
    let signature = ""
    let layoutDirty = true

    // Panels inside a scrolling view move with it: caps must follow the same
    // container and disappear once the panel edge is clipped by it.
    const scrollerFor = (el: Element): HTMLElement | null => {
      let node = el.parentElement
      while (node) {
        const style = getComputedStyle(node)
        if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 4) return node
        node = node.parentElement
      }
      return null
    }

    const updateClip = (cap: Cap) => {
      if (!cap.scroller) {
        cap.clipTop = 0
        cap.clipBottom = height
        return
      }
      const rect = cap.scroller.getBoundingClientRect()
      cap.clipTop = Math.max(0, rect.top)
      cap.clipBottom = Math.min(height, rect.bottom)
    }

    const syncRects = () => {
      for (const cap of caps) {
        const rect = cap.el.getBoundingClientRect()
        cap.left = rect.left
        cap.top = rect.top
        cap.width = rect.width
        cap.height = rect.height
        updateClip(cap)
      }
    }

    const build = (el: Element, rect: DOMRect, previous?: Cap): Cap => {
      const step = 7
      const count = Math.max(4, Math.ceil(rect.width / step) + 1)
      const heights: number[] = []
      const targets: number[] = []
      const lit: number[] = []
      const phase = Math.random() * Math.PI * 2
      const reuse = previous && previous.heights.length === count ? previous.heights : null
      for (let index = 0; index < count; index++) {
        const wave =
          7.6 +
          3.6 * Math.sin(index * 0.085 + phase) +
          2.3 * Math.sin(index * 0.24 + phase * 1.7) +
          0.9 * Math.sin(index * 0.71 + phase * 0.61)
        const edge = Math.min(1, index / 3.4, (count - 1 - index) / 3.4)
        const target = Math.max(0.3, Math.min(15, wave) * (0.3 + 0.7 * edge))
        targets.push(target)
        heights.push(reuse ? (reuse[index] ?? target) : target * (0.3 + Math.random() * 0.7))
        lit.push(0)
      }
      const cap: Cap = {
        el,
        scroller: scrollerFor(el),
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
        clipTop: 0,
        clipBottom: height,
        step,
        heights,
        targets,
        lit,
        phase,
      }
      updateClip(cap)
      return cap
    }

    const refresh = () => {
      const found = Array.from(document.querySelectorAll(".glass"))
      const next: Cap[] = []
      for (const el of found) {
        if (el.closest("[data-no-snow]")) continue
        const rect = el.getBoundingClientRect()
        if (rect.width < 90 || rect.height < 46) continue
        if (rect.bottom < -60 || rect.top > height + 60) continue
        const existing = caps.find((cap) => cap.el === el)
        if (existing && Math.abs(existing.width - rect.width) < 5) {
          existing.left = rect.left
          existing.top = rect.top
          existing.width = rect.width
          existing.height = rect.height
          existing.scroller = scrollerFor(el)
          updateClip(existing)
          next.push(existing)
        } else {
          next.push(build(el, rect, existing))
        }
      }
      caps.length = 0
      caps.push(...next)

      // Repaint only when the panels actually moved: scrolling and resizing count,
      // an idle timer tick does not.
      const key = next.map((cap) => `${Math.round(cap.left)},${Math.round(cap.top)},${Math.round(cap.width)}`).join("|")
      if (key !== signature) {
        signature = key
        layoutDirty = true
        dirty = true
        ensureLoop()
      }
    }

    const resize = () => {
      const dpr = Math.min(1.5, window.devicePixelRatio || 1)
      width = window.innerWidth
      height = window.innerHeight
      canvas.width = Math.floor(width * dpr)
      canvas.height = Math.floor(height * dpr)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      refresh()
      if (reduce) render()
    }

    const BASE = 6
    const surface = (cap: Cap, index: number) => cap.top + BASE - cap.heights[index]

    const crumb = (x: number, y: number, power: number) => {
      if (crumbs.length > 380) crumbs.shift()
      const life = 0.6 + Math.random() * 0.6
      crumbs.push({
        x: x + (Math.random() - 0.5) * 6,
        y: y + Math.random() * 2.6,
        vx: power * 1.5 + (Math.random() - 0.5) * 52,
        vy: 14 + Math.random() * 58,
        r: 0.95 + Math.random() * 1.7,
        life,
        max: life,
        gold: Math.random() < 0.1,
      })
    }

    const erode = (dt: number) => {
      if (pointer.x < -1000) return false
      const motion = Math.min(1.8, Math.hypot(pointer.vx, pointer.vy) / 4)
      if (motion < 0.15) return false
      let bitten = false
      for (const cap of caps) {
        if (pointer.x < cap.left - 36 || pointer.x > cap.left + cap.width + 36) continue
        if (pointer.y < cap.top - 46 || pointer.y > cap.top + 26) continue
        const reach = 36
        const from = Math.max(0, Math.floor((pointer.x - reach - cap.left) / cap.step))
        const to = Math.min(cap.heights.length - 1, Math.ceil((pointer.x + reach - cap.left) / cap.step))
        let budget = 14
        for (let index = from; index <= to && budget > 0; index++) {
          const x = cap.left + index * cap.step
          const y = surface(cap, index)
          const distance = Math.hypot(x - pointer.x, (y - pointer.y) * 1.5)
          if (distance > reach) continue
          const strength = (1 - distance / reach) * motion
          const bite = Math.min(cap.heights[index], 380 * strength * dt)
          if (bite < 0.015) continue
          cap.heights[index] -= bite
          bitten = true
          if (Math.random() < strength * bite * 0.9) {
            crumb(x, y, (x - pointer.x) * 1.7)
            budget -= 1
          }
          if (Math.random() < strength * dt * 12) {
            if (puffs.length > 60) puffs.shift()
            puffs.push({ x, y, r: 4 + Math.random() * 6, life: 0.35, max: 0.35 })
          }
        }
      }
      return bitten
    }

    const traceEdge = (cap: Cap) => {
      const count = cap.heights.length
      ctx.beginPath()
      ctx.moveTo(cap.left, surface(cap, 0))
      for (let index = 1; index < count - 1; index++) {
        const x = cap.left + (index + 0.5) * cap.step
        const y = (surface(cap, index) + surface(cap, index + 1)) / 2
        ctx.quadraticCurveTo(cap.left + index * cap.step, surface(cap, index), x, y)
      }
      ctx.lineTo(cap.left + (count - 1) * cap.step, surface(cap, count - 1))
    }

    const traceCap = (cap: Cap, base: number) => {
      traceEdge(cap)
      ctx.lineTo(cap.left + (cap.heights.length - 1) * cap.step, base)
      ctx.lineTo(cap.left, base)
      ctx.closePath()
    }

    const drawCap = (cap: Cap) => {
      if (cap.top < cap.clipTop - 0.6 || cap.top > cap.clipBottom + 0.6) return
      const base = cap.top + BASE
      const left = cap.left + 4
      const right = cap.left + cap.width - 4
      if (right - left < 10) return

      let peak = 0
      for (const value of cap.heights) if (value > peak) peak = value

      if (peak > 1.2) {
        traceCap(cap, base)
        const gradient = ctx.createLinearGradient(0, base - 16, 0, base + 1)
        gradient.addColorStop(0, "rgba(253, 255, 255, 0.99)")
        gradient.addColorStop(0.5, "rgba(233, 243, 255, 0.96)")
        gradient.addColorStop(1, "rgba(196, 214, 237, 0.86)")
        ctx.save()
        ctx.shadowColor = "rgba(2, 7, 20, 0.55)"
        ctx.shadowBlur = 8
        ctx.shadowOffsetY = 3
        ctx.fillStyle = gradient
        ctx.fill()
        ctx.restore()

        traceEdge(cap)
        ctx.strokeStyle = "rgba(255, 255, 255, 0.12)"
        ctx.lineWidth = 5
        ctx.stroke()

        traceEdge(cap)
        ctx.strokeStyle = "rgba(255, 255, 255, 0.5)"
        ctx.lineWidth = 1.1
        ctx.stroke()

        // a light scatter of loose crystals keeps the drift from reading as a solid bar
        for (let index = 2; index < cap.heights.length - 2; index += 7) {
          const x = cap.left + index * cap.step
          const y = surface(cap, index) - 1.2
          ctx.beginPath()
          ctx.arc(x, y, 0.55 + (index % 3) * 0.2, 0, Math.PI * 2)
          ctx.fillStyle = "rgba(255, 255, 255, 0.5)"
          ctx.fill()
        }
      }

      if (cap.width < 150) return
      const padding = 22
      const span = cap.width - padding * 2
      if (span < 40) return
      const count = Math.max(2, Math.round(span / 54) + 1)
      const anchors: { x: number; y: number }[] = []
      for (let index = 0; index < count; index++) {
        const x = cap.left + padding + (span * index) / (count - 1)
        const sample = Math.max(0, Math.min(cap.heights.length - 1, Math.round((x - cap.left) / cap.step)))
        const sway = 0
        anchors.push({ x, y: surface(cap, sample) - 2.3 + sway })
        if (cap.lit[index] === undefined) cap.lit[index] = 0
      }

      ctx.beginPath()
      ctx.moveTo(anchors[0].x, anchors[0].y + 1.6)
      for (let index = 1; index < anchors.length; index++) {
        const prev = anchors[index - 1]
        const point = anchors[index]
        ctx.quadraticCurveTo((prev.x + point.x) / 2, (prev.y + point.y) / 2 + 1.4, point.x, point.y + 1.6)
      }
      ctx.strokeStyle = "rgba(255, 209, 102, 0.3)"
      ctx.lineWidth = 0.9
      ctx.stroke()

      for (let index = 0; index < anchors.length; index++) {
        const point = anchors[index]
        const lit = cap.lit[index] ?? 0
        const color = BULBS[index % BULBS.length]
        const glow = ctx.createRadialGradient(point.x, point.y, 0, point.x, point.y, 9 + lit * 13)
        glow.addColorStop(0, hexToRgba(color, 0.5 + lit * 0.42))
        glow.addColorStop(0.42, hexToRgba(color, 0.16 + lit * 0.32))
        glow.addColorStop(1, hexToRgba(color, 0))
        ctx.fillStyle = glow
        ctx.beginPath()
        ctx.arc(point.x, point.y, 9 + lit * 13, 0, Math.PI * 2)
        ctx.fill()

        ctx.fillStyle = hexToRgba(color, 0.96)
        ctx.beginPath()
        ctx.ellipse(point.x, point.y, 2.15 + lit * 0.6, 2.65 + lit * 0.65, 0, 0, Math.PI * 2)
        ctx.fill()

        ctx.fillStyle = "rgba(255, 255, 255, 0.8)"
        ctx.beginPath()
        ctx.arc(point.x - 0.65, point.y - 0.75, 0.62, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    const render = () => {
      ctx.clearRect(0, 0, width, height)
      for (const cap of caps) drawCap(cap)
      for (let index = puffs.length - 1; index >= 0; index--) {
        const puff = puffs[index]
        const fade = Math.max(0, puff.life / puff.max)
        const cloud = ctx.createRadialGradient(puff.x, puff.y, 0, puff.x, puff.y, puff.r * (2.2 - fade))
        cloud.addColorStop(0, `rgba(255, 255, 255, ${0.2 * fade})`)
        cloud.addColorStop(1, "rgba(255, 255, 255, 0)")
        ctx.fillStyle = cloud
        ctx.beginPath()
        ctx.arc(puff.x, puff.y, puff.r * (2.2 - fade), 0, Math.PI * 2)
        ctx.fill()
      }
      for (const item of crumbs) {
        const alpha = Math.min(1, item.life / (item.max * 0.7))
        ctx.beginPath()
        ctx.arc(item.x, item.y, item.r, 0, Math.PI * 2)
        ctx.fillStyle = item.gold ? `rgba(255, 209, 102, ${alpha})` : `rgba(240, 248, 255, ${alpha})`
        ctx.fill()
      }
    }

    const frame = (now: number) => {
      raf = 0
      const dt = Math.min(0.05, (now - (last || now)) / 1000)
      last = now

      if (layoutDirty) {
        syncRects()
        layoutDirty = false
        dirty = true
      }

      let animating = erode(dt)
      pointer.vx *= 0.5
      pointer.vy *= 0.5

      const puffsBefore = puffs.length
      for (let index = puffs.length - 1; index >= 0; index--) {
        puffs[index].life -= dt
        if (puffs[index].life <= 0) puffs.splice(index, 1)
      }

      const crumbsBefore = crumbs.length
      for (let index = crumbs.length - 1; index >= 0; index--) {
        const item = crumbs[index]
        item.vy += 820 * dt
        item.vx *= 0.988
        item.x += item.vx * dt
        item.y += item.vy * dt
        item.life -= dt
        if (item.life <= 0 || item.y > height + 24) crumbs.splice(index, 1)
      }
      if (puffsBefore > 0 || crumbsBefore > 0) animating = true

      for (const cap of caps) {
        for (let index = 0; index < cap.lit.length; index++) {
          if (cap.lit[index] <= 0) continue
          cap.lit[index] = Math.max(0, cap.lit[index] - dt * 1.7)
          animating = true
        }
        for (let index = 0; index < cap.heights.length; index++) {
          if (cap.heights[index] >= cap.targets[index]) continue
          const x = cap.left + index * cap.step
          const distance = Math.hypot(x - pointer.x, cap.top - pointer.y)
          if (distance < 44) continue
          cap.heights[index] = Math.min(cap.targets[index], cap.heights[index] + dt * (0.9 + Math.random() * 0.9))
          animating = true
        }
        if (cap.width >= 150) {
          const padding = 22
          const span = cap.width - padding * 2
          const count = Math.max(2, Math.round(span / 54) + 1)
          for (let index = 0; index < count; index++) {
            const x = cap.left + padding + (span * index) / (count - 1)
            const sample = Math.max(0, Math.min(cap.heights.length - 1, Math.round((x - cap.left) / cap.step)))
            const y = surface(cap, sample) - 3.4
            const distance = Math.hypot(x - pointer.x, y - pointer.y)
            if (distance < 46) {
              cap.lit[index] = Math.max(cap.lit[index] ?? 0, 1 - distance / 46)
              animating = true
            }
          }
        }
      }

      if (animating) dirty = true
      if (dirty) {
        render()
        dirty = false
        quiet = now
      }

      // Nothing moves → let the canvas sleep; pointer or layout changes wake it.
      if (running && now - quiet < 2200) raf = requestAnimationFrame(frame)
    }

    const ensureLoop = () => {
      if (reduce || raf || !running) return
      last = 0
      raf = requestAnimationFrame(frame)
    }

    const onMove = (event: PointerEvent) => {
      pointer.vx += event.clientX - pointer.x
      pointer.vy += event.clientY - pointer.y
      pointer.x = event.clientX
      pointer.y = event.clientY
      if (reduce) {
        render()
        return
      }
      dirty = true
      ensureLoop()
    }
    const onDown = (event: PointerEvent) => {
      pointer.x = event.clientX
      pointer.y = event.clientY
      pointer.vx = 0
      pointer.vy = 0
      if (reduce) return
      dirty = true
      ensureLoop()
      for (const cap of caps) {
        if (event.clientX < cap.left - 20 || event.clientX > cap.left + cap.width + 20) continue
        if (event.clientY < cap.top - 46 || event.clientY > cap.top + 26) continue
        for (let burst = 0; burst < 14; burst++) {
          const offset = (Math.random() - 0.5) * 46
          const sample = Math.max(
            0,
            Math.min(cap.heights.length - 1, Math.round((event.clientX + offset - cap.left) / cap.step)),
          )
          crumb(event.clientX + offset, surface(cap, sample), offset * 2.2)
          cap.heights[sample] = Math.max(0, cap.heights[sample] - 2.4)
        }
      }
    }
    const onLeave = () => {
      pointer.x = -9999
      pointer.y = -9999
    }
    const onScroll = () => {
      layoutDirty = true
      ensureLoop()
    }

    resize()
    if (!reduce) {
      quiet = performance.now()
      ensureLoop()
      timer = window.setInterval(refresh, 320)
    } else {
      render()
      timer = window.setInterval(() => {
        refresh()
        render()
      }, 600)
    }

    window.addEventListener("resize", resize)
    window.addEventListener("pointermove", onMove, { passive: true })
    window.addEventListener("pointerdown", onDown, { passive: true })
    document.addEventListener("pointerleave", onLeave)
    window.addEventListener("scroll", onScroll, true)

    return () => {
      running = false
      cancelAnimationFrame(raf)
      window.clearInterval(timer)
      window.removeEventListener("resize", resize)
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerdown", onDown)
      document.removeEventListener("pointerleave", onLeave)
      window.removeEventListener("scroll", onScroll, true)
    }
  }, [])

  return <canvas ref={ref} className="snow-tops" aria-hidden="true" />
}

function hexToRgba(hex: string, alpha: number): string {
  const value = hex.replace("#", "")
  const r = parseInt(value.slice(0, 2), 16)
  const g = parseInt(value.slice(2, 4), 16)
  const b = parseInt(value.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}


