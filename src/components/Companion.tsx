import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { AnimatePresence, motion, useReducedMotion, useSpring, useTransform } from "motion/react"
import { t } from "../lib/i18n"


export type CompanionState =
  | "idle"
  | "thinking"
  | "streaming"
  | "tool"
  | "permission"
  | "error"
  | "done"
  | "offline"

const SPEECH: Record<CompanionState, string> = {
  idle: t("на связи"),
  thinking: t("думаю…"),
  streaming: t("пишу"),
  tool: t("зову инструмент"),
  permission: t("нужно разрешение"),
  error: t("сломалось"),
  done: t("готово"),
  offline: t("нет связи"),
}

const LINES = {
  hover: [t("привет"), t("я тут"), t("слушаю"), t("ага?")],
  poke: [t("ой!"), t("щекотать?"), t("ага-га"), t("осторожно")],
  spin: [t("ух!"), t("кружусь"), t("оп-оп")],
  idle: [t("хм…"), t("интересно"), t("продолжай"), t("я не сплю")],
  sleep: ["z-z-z", t("ммм…"), t("ещё пять минут")],
  typed: [t("мм…"), t("пиши-пиши"), t("ага")],
  done: [t("готово"), t("как тебе?"), t("сделал")],
  error: [t("ой"), t("не моя вина"), t("что-то сломалось")],
  drag: [t("эй!"), t("куда?"), t("аккуратно")],
}

const pick = (list: string[]) => list[Math.floor(Math.random() * list.length)]
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

interface CompanionProps {
  state: CompanionState
  toolName?: string
  size?: number
  className?: string
  /** Ignore pointer input (used for decorative copies). */
  passive?: boolean
  /** Santa hat for the New Year theme. */
  festive?: boolean
}

function CompanionInner({ state, toolName, size = 96, className = "", passive = false, festive = false }: CompanionProps) {
  const reduced = useReducedMotion()
  const host = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState(false)
  const [poke, setPoke] = useState(0)
  const [spin, setSpin] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [blink, setBlink] = useState(false)
  const [asleep, setAsleep] = useState(false)
  const [excited, setExcited] = useState(false)
  const [idleAction, setIdleAction] = useState<"look" | "hop" | "stretch" | null>(null)
  const [bubble, setBubble] = useState<{ id: number; text: string } | null>(null)
  const lastTouch = useRef(Date.now())
  const bubbleTimer = useRef(0)

  const lookX = useSpring(0, { stiffness: 140, damping: 13 })
  const lookY = useSpring(0, { stiffness: 140, damping: 13 })
  const tilt = useTransform(lookX, (value) => value * 1.5)
  const lean = useTransform(lookX, (value) => value * 0.7)

  const say = useCallback((text: string) => {
    setBubble({ id: Date.now(), text })
    window.clearTimeout(bubbleTimer.current)
    bubbleTimer.current = window.setTimeout(() => setBubble(null), 2800)
  }, [])

  const touch = useCallback(() => {
    lastTouch.current = Date.now()
    setAsleep(false)
  }, [])

  // Gaze follows the pointer; while typing it settles on the composer instead.
  useEffect(() => {
    if (reduced) return
    let frame = 0
    let pending: MouseEvent | null = null
    const apply = () => {
      frame = 0
      const event = pending
      pending = null
      if (!event) return
      touch()
      const box = host.current?.getBoundingClientRect()
      if (!box) return
      const dx = (event.clientX - (box.left + box.width / 2)) / Math.max(220, window.innerWidth * 0.35)
      const dy = (event.clientY - (box.top + box.height / 2)) / Math.max(180, window.innerHeight * 0.3)
      lookX.set(clamp(dx * 3.6, -3.6, 3.6))
      lookY.set(clamp(dy * 2.6, -2.6, 2.6))
    }
    // Gaming mice fire way more moves than the screen has frames: follow once per frame.
    const onMove = (event: MouseEvent) => {
      pending = event
      if (!frame) frame = requestAnimationFrame(apply)
    }
    window.addEventListener("mousemove", onMove, { passive: true })
    return () => {
      window.removeEventListener("mousemove", onMove)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [lookX, lookY, reduced, touch])

  useEffect(() => {
    const onKey = () => touch()
    const onInput = (event: Event) => {
      touch()
      const target = event.target as HTMLElement | null
      if (!host.current || !target) return
      if (target.tagName === "TEXTAREA" || target.tagName === "INPUT") {
        // Look down at the message box while the user types.
        const box = host.current.getBoundingClientRect()
        const input = target.getBoundingClientRect()
        const dx = (input.left + input.width / 2 - (box.left + box.width / 2)) / 220
        const dy = (input.top - (box.top + box.height / 2)) / 160
        if (!reduced) {
          lookX.set(clamp(dx * 3.2, -3.2, 3.2))
          lookY.set(clamp(dy * 2.4, -2.4, 2.4))
        }
        setExcited(true)
        window.setTimeout(() => setExcited(false), 380)
      }
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("input", onInput, true)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("input", onInput, true)
    }
  }, [lookX, lookY, reduced, touch])

  useEffect(() => {
    if (reduced) return
    let timer = 0
    const schedule = () => {
      timer = window.setTimeout(() => {
        setBlink(true)
        window.setTimeout(() => setBlink(false), 120)
        schedule()
      }, 3000 + Math.random() * 3600)
    }
    schedule()
    return () => window.clearTimeout(timer)
  }, [reduced])

  // Fall asleep when nothing happens for a while and the agent is quiet.
  useEffect(() => {
    if (reduced) return
    const timer = window.setInterval(() => {
      const quiet = Date.now() - lastTouch.current > 70_000
      if (quiet && (state === "idle" || state === "done")) {
        setAsleep(true)
      }
    }, 5000)
    return () => window.clearInterval(timer)
  }, [reduced, state])

  // Small spontaneous behaviours keep it from looking frozen.
  useEffect(() => {
    if (reduced || asleep || state !== "idle" || dragging) return
    let timer = 0
    let clear = 0
    const schedule = () => {
      timer = window.setTimeout(() => {
        const action = (["look", "hop", "stretch"] as const)[Math.floor(Math.random() * 3)]
        setIdleAction(action)
        if (action === "hop" && Math.random() < 0.4) say(pick(LINES.idle))
        clear = window.setTimeout(() => setIdleAction(null), 900)
        schedule()
      }, 6500 + Math.random() * 7000)
    }
    schedule()
    return () => {
      window.clearTimeout(timer)
      window.clearTimeout(clear)
    }
  }, [asleep, dragging, reduced, say, state])

  useEffect(() => {
    if (reduced || idleAction !== "look") return
    lookX.set((Math.random() > 0.5 ? 1 : -1) * 2.7)
    lookY.set(-1.1)
  }, [idleAction, lookX, lookY, reduced])

  useEffect(() => {
    if (state === "idle" || state === "offline") return
    setAsleep(false)
    if (state === "done") say(pick(LINES.done))
    if (state === "error") say(pick(LINES.error))
    if (state === "tool") say(t("зову {tool}", { tool: (toolName ?? t("инструмент")).replace(/[_-]/g, " ").slice(0, 18) }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state])

  useEffect(() => () => window.clearTimeout(bubbleTimer.current), [])

  const busy = state === "thinking" || state === "streaming" || state === "tool"
  const sleeping = asleep && !busy
  const happy = state === "done" || (hover && !busy)
  const bodyAnimation = useMemo(() => {
    if (reduced) return {}
    if (dragging) return { rotate: 6, transition: { duration: 0.2 } }
    if (idleAction === "stretch") {
      return { scaleY: [1, 1.08, 1], scaleX: [1, 0.97, 1], transition: { duration: 0.8 } }
    }
    if (idleAction === "hop") {
      return { y: [0, -9, 0], transition: { duration: 0.55, ease: "easeOut" as const } }
    }
    if (state === "permission") {
      return { rotate: [0, -3, 3, -2, 0], x: [0, -2, 2, -1, 0], transition: { duration: 0.7, repeat: Infinity, repeatDelay: 1.6 } }
    }
    if (state === "error") return { rotate: -5, y: 3, transition: { duration: 0.5 } }
    if (state === "done") return { y: [0, -8, 0], scale: [1, 1.05, 1], transition: { duration: 0.7 } }
    if (sleeping) return { y: [0, -1.4, 0], transition: { duration: 4.6, repeat: Infinity, ease: "easeInOut" as const } }
    const bob = busy ? 1.9 : 2.6
    const speed = state === "thinking" ? 1.1 : state === "tool" ? 0.85 : 2.6
    return { y: [0, -bob, 0], transition: { duration: speed, repeat: Infinity, ease: "easeInOut" as const } }
  }, [busy, dragging, idleAction, reduced, sleeping, state])

  const eyeScale = sleeping ? 0.1 : blink ? 0.12 : excited ? 1.2 : hover ? 1.08 : 1

  const pokeOnce = () => {
    if (passive) return
    touch()
    setPoke(Date.now())
    say(pick(LINES.poke))
  }

  return (
    <div
      ref={host}
      className={`relative flex flex-col items-center ${className}`}
      onMouseEnter={() => {
        setHover(true)
        touch()
        if (!busy && !asleep) say(pick(LINES.hover))
      }}
      onMouseLeave={() => setHover(false)}
    >
      <AnimatePresence>
        {bubble && (
          <motion.div
            key={bubble.id}
            initial={{ opacity: 0, y: 6, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.94 }}
            transition={{ type: "spring", stiffness: 380, damping: 26 }}
            className="pointer-events-none absolute left-1/2 top-0 z-10 max-w-[180px] -translate-x-1/2 -translate-y-[calc(100%+2px)] whitespace-nowrap rounded-lg border border-line bg-ink-800/95 px-2 py-1 font-mono text-[9.5px] uppercase tracking-[0.12em] text-text/85 shadow-xl"
          >
            {sleeping && bubble.text.startsWith("z") ? "z-z-z" : bubble.text}
          </motion.div>
        )}
      </AnimatePresence>

      <motion.button
        type="button"
        aria-label={t("Байт: {state}. Перетащи или нажми", {
          state: `${SPEECH[state]}${asleep ? t(", спит") : ""}`,
        })}
        drag={!passive && !reduced}
        dragSnapToOrigin
        dragElastic={0.28}
        dragMomentum={false}
        dragConstraints={{ left: -420, right: 40, top: -560, bottom: 40 }}
        whileDrag={{ scale: 1.05 }}
        onDragStart={() => {
          setDragging(true)
          touch()
          say(pick(LINES.drag))
        }}
        onDragEnd={() => setDragging(false)}
        onTap={pokeOnce}
        onDoubleClick={() => {
          if (passive) return
          setSpin(Date.now())
          say(pick(LINES.spin))
          window.setTimeout(() => setSpin(0), 1000)
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault()
            pokeOnce()
          }
        }}
        className="relative block cursor-grab rounded-full outline-none active:cursor-grabbing"
        style={{ width: size, height: size, touchAction: "none" }}
      >
        <motion.span
          key={poke || spin}
          initial={{ scale: 1, rotate: 0 }}
          animate={
            spin
              ? { rotate: 360, scale: 1, transition: { duration: 0.9, ease: "easeInOut" } }
              : poke
                ? { scale: [1, 1.16, 0.93, 1.03, 1], rotate: 0 }
                : undefined
          }
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="block size-full"
        >
          <svg viewBox="0 0 120 120" width={size} height={size} className="overflow-visible">
            <defs>
              <linearGradient id="comp-body" x1="0" y1="0" x2="0.4" y2="1">
                <stop offset="0%" stopColor="#54406a" />
                <stop offset="45%" stopColor="#332545" />
                <stop offset="100%" stopColor="#1e1630" />
              </linearGradient>
              <radialGradient id="comp-glow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="rgba(255,61,110,0.55)" />
                <stop offset="100%" stopColor="rgba(255,61,110,0)" />
              </radialGradient>
              <linearGradient id="comp-hat" x1="0.2" y1="0" x2="0.9" y2="1">
                <stop offset="0%" stopColor="#ef4444" />
                <stop offset="65%" stopColor="#d92b3a" />
                <stop offset="100%" stopColor="#a41623" />
              </linearGradient>
              <filter id="comp-eye-glow" x="-60%" y="-60%" width="220%" height="220%">
                <feGaussianBlur stdDeviation="2.2" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            <motion.circle
              cx="60"
              cy="64"
              r="54"
              fill="url(#comp-glow)"
              animate={reduced || !busy ? { opacity: 0.22 } : { opacity: [0.18, 0.5, 0.18] }}
              transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
            />

            <ellipse cx="60" cy="111" rx="22" ry="3.2" fill="rgba(0,0,0,0.3)" />

            <motion.g style={{ rotate: tilt, x: lean, transformBox: "fill-box", transformOrigin: "50% 70%" }}>
              <motion.g animate={bodyAnimation} style={{ transformBox: "fill-box", transformOrigin: "50% 70%" }}>
                <path
                  d="M60 22c26 0 40 18 40 44 0 24-17 38-40 38S20 90 20 66c0-26 14-44 40-44Z"
                  fill="url(#comp-body)"
                  stroke="rgba(255,255,255,0.22)"
                  strokeWidth="1.2"
                />
                <path
                  d="M31 50c3-13 14-22 29-22 8 0 15 3 20 8-8-3-17-4-26-2-11 2-19 8-23 16Z"
                  fill="rgba(255,255,255,0.09)"
                />

                {/* antenna, or a Santa hat for the New Year theme */}
                {festive ? (
                  <g>
                    <path
                      d="M32 33 C 36 17, 50 6, 70 3 C 79 2, 87 6, 89 33 Z"
                      fill="url(#comp-hat)"
                      stroke="#7f1d1d"
                      strokeOpacity="0.4"
                    />
                    <path d="M40 30 C 45 20, 54 12, 66 8" stroke="#ffffff" strokeOpacity="0.18" strokeWidth="3" fill="none" />
                    <rect x="26" y="27" width="68" height="9" rx="4.5" fill="#f8fafc" />
                    <motion.circle
                      cx="89"
                      cy="5"
                      r="6"
                      fill="#f8fafc"
                      animate={reduced ? {} : { scale: [1, 1.12, 1], y: [0, -1, 0] }}
                      transition={{ duration: 2.6, repeat: Infinity, ease: "easeInOut" }}
                      style={{ transformBox: "fill-box", transformOrigin: "center" }}
                    />
                  </g>
                ) : (
                  <>
                    <line x1="60" y1="23" x2="60" y2="11" stroke="rgba(255,255,255,0.22)" strokeWidth="1.6" />
                    <motion.circle
                      cx="60"
                      cy="8.5"
                      r="4"
                      fill="#ff5b82"
                      animate={
                        reduced
                          ? { opacity: 1 }
                          : excited
                            ? { scale: [1, 1.35, 1], opacity: 1, transition: { duration: 0.35 } }
                            : { opacity: [0.55, 1, 0.55], scale: [0.9, 1.08, 0.9] }
                      }
                      transition={{ duration: state === "thinking" ? 0.8 : 2.2, repeat: Infinity, ease: "easeInOut" }}
                      style={{ transformBox: "fill-box", transformOrigin: "center" }}
                    />
                  </>
                )}

                {/* visor */}
                <rect x="28" y="42" width="64" height="36" rx="18" fill="#0a0810" stroke="rgba(255,255,255,0.1)" />

                {state === "error" ? (
                  <g stroke="#fb7185" strokeWidth="3.2" strokeLinecap="round">
                    <line x1="43" y1="55" x2="51" y2="63" />
                    <line x1="51" y1="55" x2="43" y2="63" />
                    <line x1="69" y1="55" x2="77" y2="63" />
                    <line x1="77" y1="55" x2="69" y2="63" />
                  </g>
                ) : state === "done" || happy ? (
                  <g stroke="#ff5b82" strokeWidth="3.2" strokeLinecap="round" fill="none" filter="url(#comp-eye-glow)">
                    <motion.path
                      d="M42 61c2.4-3.8 7-3.8 9.4 0"
                      animate={reduced ? {} : { d: ["M42 61c2.4-3.8 7-3.8 9.4 0", "M42 62c2.4-5 7-5 9.4 0", "M42 61c2.4-3.8 7-3.8 9.4 0"] }}
                      transition={{ duration: 2.4, repeat: Infinity }}
                    />
                    <path d="M68 61c2.4-3.8 7-3.8 9.4 0" />
                  </g>
                ) : sleeping ? (
                  <g stroke="#ff5b82" strokeWidth="2.6" strokeLinecap="round" opacity="0.75">
                    <line x1="43" y1="59" x2="53" y2="59" />
                    <line x1="67" y1="59" x2="77" y2="59" />
                  </g>
                ) : (
                  <motion.g style={{ translateX: lookX, translateY: lookY }}>
                    {[44, 68].map((x) => (
                      <motion.rect
                        key={x}
                        x={x}
                        y="52"
                        width="8.5"
                        height="15"
                        rx="4.2"
                        fill="#ff5b82"
                        filter="url(#comp-eye-glow)"
                        animate={{ scaleY: eyeScale, opacity: state === "offline" ? 0.35 : 1 }}
                        transition={{ duration: 0.14 }}
                        style={{ transformBox: "fill-box", transformOrigin: "center" }}
                      />
                    ))}
                  </motion.g>
                )}

                {/* mouth — scaleY only: SVG height/y are not CSS properties */}
                <motion.rect
                  x="53"
                  y="71"
                  width="14"
                  height="4"
                  rx="2"
                  fill="rgba(255,255,255,0.55)"
                  animate={
                    reduced
                      ? {}
                      : state === "streaming"
                        ? { scaleY: [0.7, 1.6, 0.7], opacity: [0.5, 0.95, 0.5] }
                        : sleeping
                          ? { scaleY: 0.5, opacity: 0.25 }
                          : state === "permission"
                            ? { scaleY: 1.5, opacity: 0.75 }
                            : { scaleY: 1, opacity: 0.55 }
                  }
                  transition={{ duration: 0.55, repeat: state === "streaming" ? Infinity : 0, ease: "easeInOut" }}
                  style={{ transformBox: "fill-box", transformOrigin: "center" }}
                />

                <ellipse cx="32" cy="72" rx="5" ry="2.6" fill="rgba(255,61,110,0.18)" />
                <ellipse cx="88" cy="72" rx="5" ry="2.6" fill="rgba(255,61,110,0.18)" />

                {/* hands */}
                <motion.circle
                  cx="17"
                  cy="70"
                  r="6"
                  fill="#2a1e36"
                  stroke="rgba(255,255,255,0.12)"
                  animate={
                    reduced
                      ? {}
                      : state === "permission"
                        ? { rotate: [0, 24, 0], transition: { duration: 1.2, repeat: Infinity } }
                        : idleAction === "stretch"
                          ? { y: -6, transition: { duration: 0.4 } }
                          : dragging
                            ? { rotate: -18 }
                            : { y: [0, -1.4, 0], transition: { duration: 2.6, repeat: Infinity } }
                  }
                  style={{ transformBox: "fill-box", transformOrigin: "70% 50%" }}
                />
                <motion.circle
                  cx="103"
                  cy="70"
                  r="6"
                  fill="#2a1e36"
                  stroke="rgba(255,255,255,0.12)"
                  animate={
                    reduced
                      ? {}
                      : state === "done"
                        ? { y: [0, -9, 0], transition: { duration: 0.7 } }
                        : dragging
                          ? { rotate: 18 }
                          : { y: [0, -1.4, 0], transition: { duration: 2.6, repeat: Infinity, delay: 0.3 } }
                  }
                />

                {/* wrench while a tool runs */}
                <AnimatePresence>
                  {state === "tool" && (
                    <motion.g
                      initial={{ opacity: 0, scale: 0.5 }}
                      animate={{ opacity: 1, scale: 1, rotate: [-18, 18, -18] }}
                      exit={{ opacity: 0, scale: 0.5 }}
                      transition={{ rotate: { duration: 0.7, repeat: Infinity, ease: "easeInOut" }, opacity: { duration: 0.2 } }}
                      style={{ transformBox: "fill-box", transformOrigin: "103px 70px" }}
                    >
                      <rect x="100" y="48" width="3.4" height="15" rx="1.7" fill="#cfcad8" />
                      <circle cx="101.7" cy="46.5" r="4.2" fill="none" stroke="#cfcad8" strokeWidth="2.4" />
                    </motion.g>
                  )}
                </AnimatePresence>

                {/* magnifier while thinking */}
                <AnimatePresence>
                  {state === "thinking" && (
                    <motion.g
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0, rotate: [-8, 8, -8] }}
                      exit={{ opacity: 0, y: 4 }}
                      transition={{ rotate: { duration: 2.2, repeat: Infinity, ease: "easeInOut" } }}
                      style={{ transformBox: "fill-box", transformOrigin: "17px 70px" }}
                    >
                      <circle cx="14" cy="66" r="4.6" fill="rgba(255,138,61,0.15)" stroke="#ff8a3d" strokeWidth="1.6" />
                      <line x1="17.4" y1="69.4" x2="21" y2="73" stroke="#ff8a3d" strokeWidth="1.8" strokeLinecap="round" />
                    </motion.g>
                  )}
                </AnimatePresence>
              </motion.g>
            </motion.g>

            {/* thinking dots */}
            <AnimatePresence>
              {state === "thinking" &&
                [0, 1, 2].map((index) => (
                  <motion.circle
                    key={index}
                    cx={49 + index * 11}
                    cy={6}
                    r="2.4"
                    fill="#ff8a3d"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: [0.15, 1, 0.15], y: [0, -3, 0] }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 1.2, repeat: Infinity, delay: index * 0.16, ease: "easeInOut" }}
                  />
                ))}
            </AnimatePresence>

            {/* permission badge */}
            <AnimatePresence>
              {state === "permission" && (
                <motion.g
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0, scale: [1, 1.12, 1] }}
                  exit={{ opacity: 0 }}
                  transition={{ scale: { duration: 1, repeat: Infinity } }}
                >
                  <circle cx="98" cy="22" r="9" fill="#fbbf24" />
                  <rect x="96.6" y="16.5" width="2.8" height="7" rx="1.4" fill="#1a1206" />
                  <circle cx="98" cy="26.6" r="1.5" fill="#1a1206" />
                </motion.g>
              )}
            </AnimatePresence>

            {/* error sweat drop */}
            <AnimatePresence>
              {state === "error" && (
                <motion.path
                  d="M92 40c0 0-3 4-3 6a3 3 0 0 0 6 0c0-2-3-6-3-6Z"
                  fill="#7dd3fc"
                  initial={{ opacity: 0, y: -3 }}
                  animate={{ opacity: 1, y: [0, 3, 0] }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 2, repeat: Infinity }}
                />
              )}
            </AnimatePresence>

            {/* completion sparks */}
            <AnimatePresence>
              {state === "done" &&
                [
                  [28, 26],
                  [92, 30],
                  [20, 54],
                  [100, 58],
                ].map(([x, y], index) => (
                  <motion.path
                    key={`${x}-${y}`}
                    d={`M${x} ${y - 5}L${x + 1.6} ${y - 1.6}L${x + 5} ${y}L${x + 1.6} ${y + 1.6}L${x} ${y + 5}L${x - 1.6} ${y + 1.6}L${x - 5} ${y}L${x - 1.6} ${y - 1.6}Z`}
                    fill="#ffd08a"
                    initial={{ opacity: 0, scale: 0 }}
                    animate={{ opacity: [0, 1, 0], scale: [0.4, 1.1, 0.4] }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 1.1, repeat: Infinity, delay: index * 0.18 }}
                    style={{ transformBox: "fill-box", transformOrigin: "center" }}
                  />
                ))}
            </AnimatePresence>

            {/* sleep z's */}
            <AnimatePresence>
              {sleeping &&
                [0, 1, 2].map((index) => (
                  <motion.text
                    key={index}
                    x={86 + index * 6}
                    y={34 - index * 2}
                    fill="rgba(255,255,255,0.5)"
                    style={{ fontFamily: "var(--font-mono)", fontSize: 9 + index * 2 }}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: [0, 0.85, 0], y: [0, -10, -18], x: [0, 3, 6] }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 3, repeat: Infinity, delay: index * 0.9, ease: "easeOut" }}
                  >
                    z
                  </motion.text>
                ))}
            </AnimatePresence>

            {/* poke hearts */}
            <AnimatePresence>
              {poke > 0 && !spin &&
                [0, 1].map((index) => (
                  <motion.path
                    key={`${poke}-${index}`}
                    d="M0 0c-3-4-9-1-9 3 0 4 6 7 9 10 3-3 9-6 9-10 0-4-6-7-9-3Z"
                    fill="#ff5b82"
                    initial={{ opacity: 0, x: 52 + index * 14, y: 60, scale: 0.2 }}
                    animate={{ opacity: [0, 1, 0], y: 26 - index * 6, x: 46 + index * 18, scale: [0.3, 0.9, 0.5] }}
                    transition={{ duration: 1.1, delay: index * 0.1 }}
                  />
                ))}
            </AnimatePresence>
          </svg>
        </motion.span>
      </motion.button>
    </div>
  )
}



export const Companion = memo(CompanionInner)

