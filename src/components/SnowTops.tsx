import { useEffect } from "react"

interface Cap {
  host: HTMLElement
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  left: number
  top: number
  width: number
  step: number
  heights: number[]
  targets: number[]
  lit: number[]
  phase: number
}

interface Crumb {
  cap: Cap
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
// The canvas starts above the panel so the drift can rise over the edge.
const PAD = 14
const HEIGHT = 150
const BASE = PAD + 6

/**
 * Snow that settles on the top edge of every glass panel.
 *
 * One canvas per panel, appended inside it, instead of one full-screen overlay:
 * the drift then shares the panel's stacking context, so tooltips and popovers
 * opened from that panel stay above the snow, and the cap is clipped by the
 * panel's own rounded shape.
 */
export function SnowTops() {
  useEffect(() => {
    const caps: Cap[] = []
    const crumbs: Crumb[] = []
    const puffs: { cap: Cap; x: number; y: number; r: number; life: number; max: number }[] = []
    const pointer = { x: -9999, y: -9999, vx: 0, vy: 0 }
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const restored: { host: HTMLElement; position: string }[] = []
    const restoredContent: { el: HTMLElement; position: string; zIndex: string }[] = []
    const lifted = new WeakSet<HTMLElement>()
    let raf = 0
    let last = 0
    let timer = 0
    let running = true
    let dirty = true
    let quiet = 0
    let signature = ""
    let layoutDirty = true

    const dpr = () => Math.min(1.5, window.devicePixelRatio || 1)

    const surface = (cap: Cap, index: number) => BASE - cap.heights[index]

    const waves = (width: number, previous?: Cap) => {
      const step = 7
      const count = Math.max(4, Math.ceil(width / step) + 1)
      const heights: number[] = []
      const targets: number[] = []
      const lit: number[] = []
      const phase = Math.random() * Math.PI * 2
      const reuse = previous && previous.heights.length === count ? previous.heights : null
      const reuseLit = previous && previous.lit.length === count ? previous.lit : null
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
        lit.push(reuseLit?.[index] ?? 0)
      }
      return { step, heights, targets, lit, phase }
    }

    const build = (host: HTMLElement, width: number, previous?: Cap): Cap => {
      const { step, heights, targets, lit, phase } = waves(width, previous)
      const canvas = document.createElement("canvas")
      canvas.setAttribute("aria-hidden", "true")
      Object.assign(canvas.style, {
        position: "absolute",
        left: "0",
        top: `${-PAD}px`,
        width: "100%",
        height: `${HEIGHT}px`,
        pointerEvents: "none",
        // The drift sits on the panel edge, under the panel content: a caption or
        // a KPI must never be crossed by a snowflake.
        zIndex: "0",
        borderRadius: "inherit",
      })
      const ratio = dpr()
      canvas.width = Math.max(1, Math.floor(width * ratio))
      canvas.height = Math.floor(HEIGHT * ratio)
      const ctx = canvas.getContext("2d")
      if (!ctx) {
        canvas.remove()
        throw new Error("no 2d context")
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      host.appendChild(canvas)

      return { host, canvas, ctx, left: 0, top: 0, width, step, heights, targets, lit, phase }
    }

    const resizeCap = (cap: Cap, width: number) => {
      const ratio = dpr()
      cap.width = width
      cap.canvas.width = Math.max(1, Math.floor(width * ratio))
      cap.canvas.height = Math.floor(HEIGHT * ratio)
      cap.ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    }

    const sync = () => {
      for (const cap of caps) {
        const rect = cap.host.getBoundingClientRect()
        cap.left = rect.left
        cap.top = rect.top
      }
    }

    const liftContent = (host: HTMLElement) => {
      for (const child of Array.from(host.children)) {
        if (!(child instanceof HTMLElement) || child.tagName === "CANVAS" || lifted.has(child)) continue
        lifted.add(child)
        restoredContent.push({ el: child, position: child.style.position, zIndex: child.style.zIndex })
        const computed = getComputedStyle(child)
        if (computed.position === "static") child.style.position = "relative"
        if (computed.zIndex === "auto" || computed.position === "static") child.style.zIndex = "1"
      }
    }

    const refresh = () => {
      const found = Array.from(document.querySelectorAll(".glass"))
      const keep = new Set<Element>()
      for (const el of found) {
        if (!(el instanceof HTMLElement)) continue
        if (el.closest("[data-no-snow]")) continue
        const rect = el.getBoundingClientRect()
        if (rect.width < 90 || rect.height < 46) continue
        if (rect.bottom < -60 || rect.top > window.innerHeight + 60) continue
        keep.add(el)

        let cap = caps.find((entry) => entry.host === el)
        if (!cap) {
          const position = getComputedStyle(el).position
          if (position === "static") {
            restored.push({ host: el, position })
            el.style.position = "relative"
          }
          try {
            cap = build(el, rect.width)
            caps.push(cap)
          } catch {
            continue
          }
        } else if (Math.abs(cap.width - rect.width) >= 5) {
          resizeCap(cap, rect.width)
          const rebuilt = waves(rect.width, cap)
          cap.heights = rebuilt.heights
          cap.targets = rebuilt.targets
          cap.lit = rebuilt.lit
        }
        // Every direct child paints above the cap, so a caption or a KPI is never
        // crossed by a flake. New children (data that arrived later) are lifted too.
        liftContent(el)
        cap.left = rect.left
        cap.top = rect.top
      }

      // Panels that went away take their canvas with them; drop the records.
      for (let index = caps.length - 1; index >= 0; index -= 1) {
        if (keep.has(caps[index].host)) continue
        caps[index].canvas.remove()
        caps.splice(index, 1)
      }

      // A lifted child that left the DOM never needs its styles restored; dropping
      // the record keeps a long session from holding detached subtrees alive.
      for (let index = restoredContent.length - 1; index >= 0; index -= 1) {
        if (!restoredContent[index].el.isConnected) restoredContent.splice(index, 1)
      }

      const key = caps.map((cap) => `${Math.round(cap.left)},${Math.round(cap.top)},${Math.round(cap.width)}`).join("|")
      if (key !== signature) {
        signature = key
        layoutDirty = true
        dirty = true
        ensureLoop()
      }
    }

    const crumb = (cap: Cap, x: number, y: number, power: number) => {
      if (crumbs.length > 380) crumbs.shift()
      const life = 0.6 + Math.random() * 0.6
      crumbs.push({
        cap,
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

    const localX = (cap: Cap, clientX: number) => clientX - cap.left
    const localY = (cap: Cap, clientY: number) => clientY - cap.top + PAD
    const within = (cap: Cap, x: number, y: number) => x >= -18 && x <= cap.width + 18 && y >= -32 && y <= HEIGHT

    const erode = (dt: number) => {
      if (pointer.x < -1000) return false
      const motion = Math.min(1.8, Math.hypot(pointer.vx, pointer.vy) / 4)
      if (motion < 0.15) return false
      let bitten = false
      for (const cap of caps) {
        const x = localX(cap, pointer.x)
        const y = localY(cap, pointer.y)
        if (!within(cap, x, y)) continue
        const reach = 36
        const from = Math.max(0, Math.floor((x - reach) / cap.step))
        const to = Math.min(cap.heights.length - 1, Math.ceil((x + reach) / cap.step))
        let budget = 14
        for (let index = from; index <= to && budget > 0; index++) {
          const cx = (index + 0.5) * cap.step
          const cy = surface(cap, index)
          const distance = Math.hypot(cx - x, (cy - y) * 1.5)
          if (distance > reach) continue
          const strength = (1 - distance / reach) * motion
          const bite = Math.min(cap.heights[index], 380 * strength * dt)
          if (bite < 0.015) continue
          cap.heights[index] -= bite
          bitten = true
          if (Math.random() < strength * bite * 0.9) {
            crumb(cap, cx, cy, (cx - x) * 1.7)
            budget -= 1
          }
          if (Math.random() < strength * dt * 12) {
            if (puffs.length > 60) puffs.shift()
            puffs.push({ cap, x: cx, y: cy, r: 4 + Math.random() * 6, life: 0.35, max: 0.35 })
          }
        }
      }
      return bitten
    }

    const traceEdge = (cap: Cap) => {
      const ctx = cap.ctx
      const count = cap.heights.length
      ctx.beginPath()
      ctx.moveTo(0, surface(cap, 0))
      for (let index = 1; index < count - 1; index++) {
        const x = (index + 0.5) * cap.step
        const y = (surface(cap, index) + surface(cap, index + 1)) / 2
        ctx.quadraticCurveTo(index * cap.step, surface(cap, index), x, y)
      }
      ctx.lineTo((count - 1) * cap.step, surface(cap, count - 1))
    }

    const traceCap = (cap: Cap, base: number) => {
      traceEdge(cap)
      cap.ctx.lineTo((cap.heights.length - 1) * cap.step, base)
      cap.ctx.lineTo(0, base)
      cap.ctx.closePath()
    }

    const drawCap = (cap: Cap) => {
      const ctx = cap.ctx
      ctx.clearRect(0, 0, cap.width, HEIGHT)
      const base = BASE
      const left = 4
      const right = cap.width - 4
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

        for (let index = 2; index < cap.heights.length - 2; index += 7) {
          const x = index * cap.step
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
        const x = padding + (span * index) / (count - 1)
        const sample = Math.max(0, Math.min(cap.heights.length - 1, Math.round(x / cap.step)))
        anchors.push({ x, y: surface(cap, sample) - 2.3 })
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

    const renderCrumbs = (cap: Cap) => {
      const ctx = cap.ctx
      for (let index = puffs.length - 1; index >= 0; index--) {
        const puff = puffs[index]
        if (puff.cap !== cap) continue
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
        if (item.cap !== cap) continue
        const alpha = Math.min(1, item.life / (item.max * 0.7))
        ctx.beginPath()
        ctx.arc(item.x, item.y, item.r, 0, Math.PI * 2)
        ctx.fillStyle = item.gold ? `rgba(255, 209, 102, ${alpha})` : `rgba(240, 248, 255, ${alpha})`
        ctx.fill()
      }
    }

    const render = () => {
      for (const cap of caps) {
        drawCap(cap)
        renderCrumbs(cap)
      }
    }

    const frame = (now: number) => {
      raf = 0
      const dt = Math.min(0.05, (now - (last || now)) / 1000)
      last = now

      if (layoutDirty) {
        sync()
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
        if (item.life <= 0 || item.y > HEIGHT + 24) crumbs.splice(index, 1)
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
          const x = index * cap.step
          const distance = Math.hypot(x - localX(cap, pointer.x), BASE - localY(cap, pointer.y))
          if (distance < 44) continue
          cap.heights[index] = Math.min(cap.targets[index], cap.heights[index] + dt * (0.9 + Math.random() * 0.9))
          animating = true
        }
        if (cap.width >= 150) {
          const padding = 22
          const span = cap.width - padding * 2
          const count = Math.max(2, Math.round(span / 54) + 1)
          for (let index = 0; index < count; index++) {
            const x = padding + (span * index) / (count - 1)
            const sample = Math.max(0, Math.min(cap.heights.length - 1, Math.round(x / cap.step)))
            const y = surface(cap, sample) - 3.4
            const distance = Math.hypot(x - localX(cap, pointer.x), y - localY(cap, pointer.y))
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
        const x = localX(cap, event.clientX)
        const y = localY(cap, event.clientY)
        if (!within(cap, x, y)) continue
        for (let burst = 0; burst < 14; burst++) {
          const offset = (Math.random() - 0.5) * 46
          const sample = Math.max(0, Math.min(cap.heights.length - 1, Math.round((x + offset) / cap.step)))
          crumb(cap, (sample + 0.5) * cap.step, surface(cap, sample), offset * 2.2)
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

    refresh()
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

    window.addEventListener("pointermove", onMove, { passive: true })
    window.addEventListener("pointerdown", onDown, { passive: true })
    document.addEventListener("pointerleave", onLeave)
    window.addEventListener("scroll", onScroll, true)

    return () => {
      running = false
      cancelAnimationFrame(raf)
      window.clearInterval(timer)
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerdown", onDown)
      document.removeEventListener("pointerleave", onLeave)
      window.removeEventListener("scroll", onScroll, true)
      for (const cap of caps) cap.canvas.remove()
      for (const entry of restored) entry.host.style.position = entry.position
      for (const entry of restoredContent) {
        entry.el.style.position = entry.position
        entry.el.style.zIndex = entry.zIndex
      }
    }
  }, [])

  return null
}

function hexToRgba(hex: string, alpha: number): string {
  const value = Number.parseInt(hex.slice(1), 16)
  const r = (value >> 16) & 255
  const g = (value >> 8) & 255
  const b = value & 255
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}
