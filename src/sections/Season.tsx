import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Rise, Split } from '../engine/Reveal'
import { REVEAL, TYPE, easeInOutSine, easeOutCubic, easeOutQuad } from '../engine/spring'
import { useMedia, useVisibleLoop } from '../engine/hooks'
import { CAP_30, reducedMotion, subscribe } from '../engine/ticker'
import { Arrow, Shards, Title, readToken } from '../components/Shared'
import { CERTS, ISSUERS, PROJECTS } from '../data'
import { logo } from '../logos'
import { follow, url } from '../router'
import {
  CIRCUIT_MARKERS, CIRCUIT_PATH, CIRCUIT_STEP, CUMULATIVE, getDots, DOT_LATTICE, type DotField, DOT_RADIUS, FLAG, TOTAL, TRACK_BOX, TRACK_D, distanceAtTime,
} from './circuit'

type Rgb = readonly [number, number, number]
const ACCENT: Rgb = [46, 230, 125]
const WHITE: Rgb = [235, 255, 242]
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t),
]
const BRIGHT = mix(ACCENT, WHITE, 0.55)
const rgba = ([r, g, b]: Rgb, alpha: number) => `rgb(${r} ${g} ${b} / ${alpha})`
const css = ([r, g, b]: Rgb) => `rgb(${r} ${g} ${b})`
const WHITE_CSS = css(WHITE)
const BRIGHT_CSS = css(BRIGHT)
const HEAT_LUT_SIZE = 32
const HEAT_LUT = Array.from({ length: HEAT_LUT_SIZE }, (_, i) => css(mix(ACCENT, BRIGHT, 0.34 + (i / (HEAT_LUT_SIZE - 1)) * 0.16)))

/* ---------- The lap trace ---------- */
const LAP_MS = 6000
const COOL_MS = 800
const LINE_WIDTH = 5.9
const GLOW_WIDTH = 15
const HEAD_UNITS = 210
const MARKER_POP_UNITS = 90
const CUT_ALONG = 20
const CUT_ACROSS = 22

const trailState = { count: 0, tipX: 0, tipY: 0, hasTip: false }
const trailUpTo = (distance: number) => {
  let count = 0
  let tipX = 0
  let tipY = 0
  let hasTip = false
  for (let i = 0; i < CIRCUIT_PATH.length; i += 1) {
    if (CUMULATIVE[i] <= distance) {
      count = i + 1
      continue
    }
    if (i > 0) {
      const a = CIRCUIT_PATH[i - 1], b = CIRCUIT_PATH[i]
      const ratio = (distance - CUMULATIVE[i - 1]) / (CUMULATIVE[i] - CUMULATIVE[i - 1])
      tipX = a[0] + (b[0] - a[0]) * ratio
      tipY = a[1] + (b[1] - a[1]) * ratio
      hasTip = true
    }
    break
  }
  if (!hasTip && count > 0) {
    const last = CIRCUIT_PATH[count - 1]
    tipX = last[0]
    tipY = last[1]
  }
  trailState.count = count
  trailState.tipX = tipX
  trailState.tipY = tipY
  trailState.hasTip = hasTip
  return trailState
}
const strokeTrail = (c: CanvasRenderingContext2D, count: number, tipX: number, tipY: number, hasTip: boolean, from = 0) => {
  const total = count + (hasTip ? 1 : 0)
  if (total - from < 2) return
  c.beginPath()
  if (from < count) {
    c.moveTo(CIRCUIT_PATH[from][0], CIRCUIT_PATH[from][1])
    for (let i = from + 1; i < count; i += 1) c.lineTo(CIRCUIT_PATH[i][0], CIRCUIT_PATH[i][1])
    if (hasTip) c.lineTo(tipX, tipY)
  } else {
    c.moveTo(tipX, tipY)
  }
  c.stroke()
}
const drawTrail = (c: CanvasRenderingContext2D, count: number, tipX: number, tipY: number, hasTip: boolean, heat: number) => {
  const total = count + (hasTip ? 1 : 0)
  if (total < 2) return
  c.lineCap = 'round'
  c.lineJoin = 'round'
  c.save()
  c.globalCompositeOperation = 'lighter'
  c.strokeStyle = rgba(ACCENT, 0.05)
  c.lineWidth = GLOW_WIDTH
  strokeTrail(c, count, tipX, tipY, hasTip)
  c.strokeStyle = rgba(ACCENT, 0.1)
  c.lineWidth = GLOW_WIDTH * 0.45
  strokeTrail(c, count, tipX, tipY, hasTip)
  c.restore()
  const head = Math.max(2, Math.round(HEAD_UNITS / CIRCUIT_STEP))
  const from = Math.max(0, total - head)
  const fromPt = CIRCUIT_PATH[Math.min(from, count - 1)]
  const hot = c.createLinearGradient(fromPt[0], fromPt[1], tipX, tipY)
  hot.addColorStop(0, rgba(ACCENT, 0))
  hot.addColorStop(0.45, rgba(ACCENT, 0.9))
  hot.addColorStop(1, rgba(mix(ACCENT, BRIGHT, heat), 1))
  c.strokeStyle = hot
  c.lineWidth = LINE_WIDTH
  strokeTrail(c, count, tipX, tipY, hasTip, from)
  const coreFrom = Math.max(0, total - Math.round(head * 0.42))
  if (total - coreFrom > 1) {
    const corePt = CIRCUIT_PATH[Math.min(coreFrom, count - 1)]
    const core = c.createLinearGradient(corePt[0], corePt[1], tipX, tipY)
    core.addColorStop(0, rgba(BRIGHT, 0))
    core.addColorStop(1, rgba(WHITE, 0.95 * heat))
    c.strokeStyle = core
    c.lineWidth = LINE_WIDTH * 0.38
    strokeTrail(c, count, tipX, tipY, hasTip, coreFrom)
  }
}

/* ---------- The halftone + reticle ---------- */
const MIN_LEVEL = 0.02
const THRESHOLD = 0.34
const FADE = 0.9
const POINTER_HEAT = 0.95
const RETICLE_OPEN = 236
const RETICLE_SETTLE = 506
const SPREAD_OPEN = 0.38
const SPREAD_SHUT = 0.09
const RETICLE_ARM = 0.82
const RETICLE_CORE = 30
const POINTER_TRAIL = 0.07
const POINTER_RISE = 0.14
const POINTER_FALL = 0.3
const CHEQUER_FILL = 1
const CHEQUER_SEED = 0.7
const approach = (from: number, to: number, dt: number, tau: number) => to + (from - to) * Math.exp(-dt / Math.max(tau, 1e-4))
const falloff = (t: number) => (t >= 1 ? 0 : (1 - t) * (1 - t))

// Assigned by the gate below before the field first renders.
let DOTS: DotField

/** Waits until the block is near the viewport, then builds the dot field in idle time. */
function Halftone(props: { armed: boolean; sectionRef: React.RefObject<HTMLElement | null> }) {
  const probe = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const el = probe.current
    if (!el) return
    let cancelIdle = () => {}
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return
        io.disconnect()
        const load = () => {
          DOTS = getDots()
          setReady(true)
        }
        if (typeof requestIdleCallback === 'function') {
          const id = requestIdleCallback(load, { timeout: 600 })
          cancelIdle = () => cancelIdleCallback(id)
        } else {
          const id = window.setTimeout(load, 0)
          cancelIdle = () => clearTimeout(id)
        }
      },
      { rootMargin: '100% 0px' },
    )
    io.observe(el)
    return () => {
      io.disconnect()
      cancelIdle()
    }
  }, [])
  return ready ? <HalftoneField {...props} /> : <div ref={probe} className="halftone" aria-hidden="true" />
}

function HalftoneField({ armed, sectionRef }: { armed: boolean; sectionRef: React.RefObject<HTMLElement | null> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null)
  const baked = useRef<HTMLCanvasElement | null>(null)
  const wake = useRef<() => void>(() => {})
  const { level, active, inList } = useMemo(() => ({
    level: new Float32Array(DOTS.count),
    active: new Int32Array(DOTS.count),
    inList: new Uint8Array(DOTS.count),
  }), [])
  const activeCount = useRef(0)
  const pointer = useRef({ x: 0, y: 0, heat: 0 })
  const target = useRef({ x: 0, y: 0, on: false })
  const spread = useRef(0)
  const dirty = useRef(true)
  const armedRef = useRef(armed)
  armedRef.current = armed

  const index = useMemo(() => {
    const { columns, rows, count } = DOTS
    let minI = Infinity, maxI = -Infinity, minJ = Infinity, maxJ = -Infinity
    for (let i = 0; i < count; i += 1) {
      minI = Math.min(minI, columns[i]); maxI = Math.max(maxI, columns[i])
      minJ = Math.min(minJ, rows[i]); maxJ = Math.max(maxJ, rows[i])
    }
    const w = maxI - minI + 1, h = maxJ - minJ + 1
    const cell = new Int32Array(w * h).fill(-1)
    for (let i = 0; i < count; i += 1) cell[(rows[i] - minJ) * w + (columns[i] - minI)] = i
    return { cell, w, h, minI, minJ }
  }, [])

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    const bake = baked.current
    if (!canvas || !bake || !canvas.width) return
    const c = ctxRef.current ?? (ctxRef.current = canvas.getContext('2d'))
    if (!c) return
    const scale = canvas.width / 1440
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.clearRect(0, 0, canvas.width, canvas.height)
    c.setTransform(scale, 0, 0, scale, 0, 0)
    c.drawImage(bake, 0, 0, 1440, 800)
    const { points, columns, rows } = DOTS
    const count = activeCount.current
    const box = DOT_RADIUS * 2 + 1
    const span = 1 - THRESHOLD
    let drew = 0
    for (let k = 0; k < count; k++) {
      const idx = active[k]
      if (level[idx] < THRESHOLD) continue
      c.clearRect(points[idx * 2] - DOT_RADIUS - 0.5, points[idx * 2 + 1] - DOT_RADIUS - 0.5, box, box)
      drew++
    }
    if (!drew) return
    for (let k = 0; k < count; k++) {
      const idx = active[k]
      const value = level[idx]
      if (value < THRESHOLD) continue
      if ((columns[idx] + rows[idx]) & 1) continue
      const t = Math.min(1, (value - THRESHOLD) / span)
      const side = DOT_LATTICE.pitchX * (CHEQUER_SEED + (CHEQUER_FILL - CHEQUER_SEED) * t)
      if (value > 0.8) c.fillStyle = WHITE_CSS
      else if (value > 0.5) c.fillStyle = BRIGHT_CSS
      else {
        const li = Math.max(0, Math.min(HEAT_LUT_SIZE - 1, Math.round(((value - 0.34) / 0.16) * (HEAT_LUT_SIZE - 1))))
        c.fillStyle = HEAT_LUT[li]
      }
      c.fillRect(points[idx * 2] - side / 2, points[idx * 2 + 1] - side / 2, side, side)
    }
  }, [active, level])

  const bake = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const width = canvas.clientWidth, height = canvas.clientHeight
    if (!width || !height) return
    const coarse = window.matchMedia('(hover: none) and (pointer: coarse)').matches
    const ratio = Math.min(window.devicePixelRatio || 1, coarse ? 0.75 : 1)
    const w = Math.round(width * ratio), h = Math.round(height * ratio)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    const b = baked.current ?? document.createElement('canvas')
    baked.current = b
    b.width = w
    b.height = h
    const c = b.getContext('2d')!
    c.setTransform(w / 1440, 0, 0, w / 1440, 0, 0)
    c.fillStyle = readToken('--map-dot')
    c.beginPath()
    const { points, count } = DOTS
    for (let i = 0; i < count; i++) {
      const x = points[i * 2], y = points[i * 2 + 1]
      c.moveTo(x + DOT_RADIUS, y)
      c.arc(x, y, DOT_RADIUS, 0, Math.PI * 2)
    }
    c.fill()
    dirty.current = true
    draw()
  }, [draw])

  useEffect(() => {
    const ro = new ResizeObserver(bake)
    if (canvasRef.current) ro.observe(canvasRef.current)
    return () => ro.disconnect()
  }, [bake])

  // Pointer: mouse only, inside the section, not on touch or under reduced motion.
  useEffect(() => {
    if (reducedMotion || window.matchMedia('(hover: none)').matches) return
    const section = sectionRef.current
    if (!section) return
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || !armedRef.current) return
      target.current.x = e.clientX
      target.current.y = e.clientY
      target.current.on = true
      wake.current()
    }
    const off = () => {
      target.current.on = false
      if (pointer.current.heat > 0 || activeCount.current > 0) wake.current()
    }
    section.addEventListener('pointermove', onMove, { passive: true })
    section.addEventListener('pointerleave', off)
    window.addEventListener('blur', off)
    return () => {
      section.removeEventListener('pointermove', onMove)
      section.removeEventListener('pointerleave', off)
      window.removeEventListener('blur', off)
    }
  }, [sectionRef])

  useEffect(() => {
    let last = 0
    const { points } = DOTS
    const add = (i: number, value: number) => {
      if (value <= MIN_LEVEL) return
      if (value > level[i]) level[i] = value
      if (!inList[i]) {
        inList[i] = 1
        active[activeCount.current++] = i
      }
    }
    const addPoint = (sx: number, sy: number, heat: number, reach: number) => {
      const { cell, w, h, minI, minJ } = index
      const i0 = Math.floor((sx - reach - DOT_LATTICE.originX) / DOT_LATTICE.pitchX)
      const i1 = Math.ceil((sx + reach - DOT_LATTICE.originX) / DOT_LATTICE.pitchX)
      const j0 = Math.floor((sy - reach - DOT_LATTICE.originY) / DOT_LATTICE.pitchY)
      const j1 = Math.ceil((sy + reach - DOT_LATTICE.originY) / DOT_LATTICE.pitchY)
      const reachSq = reach * reach
      for (let j = Math.max(minJ, j0); j <= Math.min(minJ + h - 1, j1); j++) {
        const row = (j - minJ) * w
        for (let i = Math.max(minI, i0); i <= Math.min(minI + w - 1, i1); i++) {
          const idx = cell[row + (i - minI)]
          if (idx < 0) continue
          const dx = points[idx * 2] - sx
          const dy = points[idx * 2 + 1] - sy
          const d2 = dx * dx + dy * dy
          if (d2 >= reachSq) continue
          add(idx, falloff(Math.sqrt(d2) / reach) * heat)
        }
      }
    }
    const addReticle = () => {
      const src = pointer.current
      if (src.heat <= 0.01) return
      const { cell, w, h, minI, minJ } = index
      const ci = Math.round((src.x - DOT_LATTICE.originX) / DOT_LATTICE.pitchX)
      const cj = Math.round((src.y - DOT_LATTICE.originY) / DOT_LATTICE.pitchY)
      const arm = RETICLE_ARM * src.heat
      const reach = RETICLE_OPEN * spread.current
      if (reach > 1 && cj >= minJ && cj < minJ + h) {
        const row = (cj - minJ) * w
        const span = Math.ceil(reach / DOT_LATTICE.pitchX)
        for (let i = Math.max(minI, ci - span); i <= Math.min(minI + w - 1, ci + span); i++) {
          const idx = cell[row + (i - minI)]
          if (idx < 0) continue
          add(idx, (1 - Math.abs(points[idx * 2] - src.x) / reach) * arm)
        }
      }
      if (reach > 1 && ci >= minI && ci < minI + w) {
        const span = Math.ceil(reach / DOT_LATTICE.pitchY)
        for (let j = Math.max(minJ, cj - span); j <= Math.min(minJ + h - 1, cj + span); j++) {
          const idx = cell[(j - minJ) * w + (ci - minI)]
          if (idx < 0) continue
          add(idx, (1 - Math.abs(points[idx * 2 + 1] - src.y) / reach) * arm)
        }
      }
      addPoint(src.x, src.y, src.heat, RETICLE_CORE)
    }
    const frame = (now: number) => {
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0
      last = now
      const p = pointer.current, t = target.current
      const rect = t.on ? canvasRef.current?.getBoundingClientRect() : null
      const inside = rect && t.x >= rect.left && t.x <= rect.right && t.y >= rect.top && t.y <= rect.bottom
      const wanted = inside ? POINTER_HEAT : 0
      const x = inside ? ((t.x - rect.left) / rect.width) * 1440 : p.x
      const y = inside ? ((t.y - rect.top) / rect.height) * 800 : p.y
      if (p.heat <= 0.001 && wanted > 0) {
        p.x = x
        p.y = y
      } else if (dt > 0) {
        const px = p.x, py = p.y
        p.x = approach(px, x, dt, POINTER_TRAIL)
        p.y = approach(py, y, dt, POINTER_TRAIL)
        const speed = Math.hypot(p.x - px, p.y - py) / dt
        const wantedSpread = Math.max(0, 1 - speed / RETICLE_SETTLE)
        spread.current = approach(spread.current, wantedSpread, dt, wantedSpread > spread.current ? SPREAD_OPEN : SPREAD_SHUT)
      }
      p.heat = approach(p.heat, wanted, dt, wanted > p.heat ? POINTER_RISE : POINTER_FALL)
      if (p.heat < 0.005) {
        p.heat = 0
        spread.current = 0
      }
      const decay = Math.exp(-dt / Math.max(0.05, FADE / 3))
      let write = 0
      for (let k = 0; k < activeCount.current; k++) {
        const idx = active[k]
        const value = level[idx] * decay
        if (value > MIN_LEVEL) {
          level[idx] = value
          active[write++] = idx
        } else {
          level[idx] = 0
          inList[idx] = 0
        }
      }
      const before = activeCount.current
      activeCount.current = write
      addReticle()
      // Nothing lit, no light, no cursor: go to sleep until the pointer wakes us.
      if (activeCount.current === 0 && p.heat === 0 && !wanted) {
        unsub?.()
        unsub = null
        last = 0
      }
      if (activeCount.current === 0 && before === 0 && !dirty.current) return
      dirty.current = false
      draw()
    }
    let unsub: (() => void) | null = null
    wake.current = () => {
      if (!unsub) unsub = subscribe(frame, () => CAP_30)
    }
    return () => unsub?.()
  }, [active, draw, index, inList, level])

  return <canvas ref={canvasRef} className="halftone" aria-hidden="true" />
}

/* ---------- The stage: map, lap, markers ---------- */
function Stage({ sectionRef }: { sectionRef: React.RefObject<HTMLElement | null> }) {
  const frameRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const trace = useRef<HTMLCanvasElement>(null)
  const traceCtx = useRef<CanvasRenderingContext2D | null>(null)
  const lapMask = useRef<SVGPathElement>(null)
  const ping = useRef<SVGCircleElement>(null)
  const grid = useRef<SVGGElement>(null)
  const lap = useRef(0)
  const heat = useRef(1)
  const elapsed = useRef(0)
  const previousFrame = useRef(0)
  const lastPassed = useRef(-1)
  const lastDistance = useRef(-1)
  const [armed, setArmed] = useState(false)
  const [lit, setLit] = useState(0)
  const narrow = useMedia('(max-width: 1023px)')

  const render = useCallback(() => {
    const canvas = trace.current
    if (!canvas) return
    const c = traceCtx.current ?? (traceCtx.current = canvas.getContext('2d'))
    if (!c) return
    c.setTransform(canvas.width / 1440, 0, 0, canvas.height / 800, 0, 0)
    const padding = 40
    c.clearRect(TRACK_BOX.x - padding, TRACK_BOX.y - padding, TRACK_BOX.width + padding * 2, TRACK_BOX.height + padding * 2)
    const distance = distanceAtTime(lap.current)
    const { count, tipX, tipY, hasTip } = trailUpTo(distance)
    const h = heat.current
    if (count + (hasTip ? 1 : 0) > 1) {
      drawTrail(c, count, tipX, tipY, hasTip, h)
      c.save()
      c.globalCompositeOperation = 'lighter'
      const spark = c.createRadialGradient(tipX, tipY, 0, tipX, tipY, LINE_WIDTH * 2.6)
      spark.addColorStop(0, rgba(WHITE, 0.85 * h))
      spark.addColorStop(0.35, rgba(BRIGHT, 0.4 * h))
      spark.addColorStop(1, rgba(ACCENT, 0))
      c.fillStyle = spark
      c.beginPath()
      c.arc(tipX, tipY, LINE_WIDTH * 2.6, 0, Math.PI * 2)
      c.fill()
      c.restore()
    }
    c.save()
    c.translate(FLAG.x, FLAG.y)
    c.rotate((FLAG.angle * Math.PI) / 180)
    c.clearRect(-CUT_ALONG / 2, -CUT_ACROSS / 2, CUT_ALONG, CUT_ACROSS)
    c.restore()
    let passed = 0
    for (const m of CIRCUIT_MARKERS) {
      if (distance < m.d) continue
      passed++
      const age = Math.min(1, (distance - m.d) / MARKER_POP_UNITS)
      const radius = 12 + (1 - age) * 14
      const g = c.createRadialGradient(m.x, m.y, 0, m.x, m.y, radius)
      g.addColorStop(0, rgba(BRIGHT, 0.5 + 0.45 * (1 - age)))
      g.addColorStop(0.45, rgba(ACCENT, 0.32))
      g.addColorStop(1, rgba(ACCENT, 0))
      c.save()
      c.globalCompositeOperation = 'lighter'
      c.fillStyle = g
      c.beginPath()
      c.arc(m.x, m.y, radius, 0, Math.PI * 2)
      c.fill()
      c.restore()
      if (age < 1) {
        c.strokeStyle = rgba(BRIGHT, (1 - age) * 0.6)
        c.lineWidth = 1
        c.beginPath()
        c.arc(m.x, m.y, 9 + age * 20, 0, Math.PI * 2)
        c.stroke()
      }
    }
    if (lastPassed.current !== passed) {
      lastPassed.current = passed
      setLit(passed)
    }
    if (lapMask.current && lastDistance.current !== distance) {
      lastDistance.current = distance
      lapMask.current.style.strokeDashoffset = String(TOTAL - distance)
    }
  }, [])

  // The lap runs once and pauses whenever the track leaves the viewport.
  useEffect(() => {
    if (reducedMotion) {
      lap.current = 1
      heat.current = 0
      setArmed(true)
      render()
    }
  }, [render])
  useVisibleLoop(frameRef, (now) => {
    const delta = now - previousFrame.current
    if (previousFrame.current && delta < 150) elapsed.current += delta
    previousFrame.current = now
    lap.current = easeInOutSine(Math.min(1, elapsed.current / LAP_MS))
    heat.current = 1 - easeOutCubic(Math.min(1, Math.max(0, (elapsed.current - LAP_MS) / COOL_MS)))
    render()
    if (heat.current === 0) setArmed(true)
  }, () => CAP_30, !armed && !reducedMotion)

  // The grid crawls and the hub pings, only while the map is on screen.
  useVisibleLoop(
    frameRef,
    (now) => {
      grid.current?.style.setProperty('stroke-dashoffset', String(-((now % 7000) / 7000) * 20.5 * 0.5619))
      const e = easeOutQuad((now % 4200) / 4200)
      ping.current?.setAttribute('r', String(6 + e * 48))
      ping.current?.setAttribute('opacity', String(0.4 * (1 - e) * (1 - e)))
    },
    () => CAP_30,
    !reducedMotion,
  )

  // Fit: cover from 1024 up, the track box to the width below it.
  useEffect(() => {
    const frame = frameRef.current!
    const stage = stageRef.current!
    const canvas = trace.current!
    const fit = () => {
      const w = frame.clientWidth
      let scale: number
      if (narrow) {
        scale = w / TRACK_BOX.width
        frame.style.height = `${TRACK_BOX.height * scale}px`
        stage.style.transform = `translate(${-TRACK_BOX.x * scale}px, ${-TRACK_BOX.y * scale}px) scale(${scale})`
      } else {
        frame.style.height = ''
        const h = frame.clientHeight
        scale = Math.max(w / 1440, h / 800)
        // Centred, unless that crops the track's right end (squarer windows): then slide left just enough.
        const x = Math.min((w - 1440 * scale) / 2, w - (TRACK_BOX.x + TRACK_BOX.width) * scale)
        stage.style.transform = `translate(${x}px, ${(h - 800 * scale) / 2}px) scale(${scale})`
      }
      const ratio = Math.min(1, scale * Math.min(window.devicePixelRatio || 1, 1.5))
      const width = Math.max(1, Math.round(1440 * ratio))
      if (canvas.width !== width || canvas.height === 150) {
        canvas.width = width
        canvas.height = Math.max(1, Math.round(800 * ratio))
        render()
      }
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(frame)
    return () => ro.disconnect()
  }, [narrow, render])

  const axesX = [575, 930, 1285]
  const hub = { x: 930, y: 405 }
  const marks: [number, number][] = [[36.7, 45.9], [1389.5, 45.9], [36.7, 525.5], [1389.5, 525.5], [649.3, 757], [778.1, 757]]

  return (
    <div ref={frameRef} className="season-frame" aria-hidden="true">
      <div ref={stageRef} className="season-stage">
        <Halftone armed={armed} sectionRef={sectionRef} />
        <svg className="season-map" viewBox="0 0 1440 800">
          <defs>
            <mask id="flag-cut" maskUnits="userSpaceOnUse" x="-100" y="-100" width="1640" height="1000">
              <rect x="-100" y="-100" width="1640" height="1000" fill="#fff" />
              <rect x={-CUT_ALONG / 2} y={-CUT_ACROSS / 2} width={CUT_ALONG} height={CUT_ACROSS} fill="#000" transform={`translate(${FLAG.x} ${FLAG.y}) rotate(${FLAG.angle})`} />
            </mask>
          </defs>
          <g ref={grid} className="map-grid" strokeDasharray={`${12.15 * 0.5619} ${8.35 * 0.5619}`}>
            {axesX.map((x) => (
              <line key={x} x1={x} x2={x} y1={-2250} y2={3050} />
            ))}
            <line x1={-2250} x2={3690} y1={hub.y} y2={hub.y} />
          </g>
          <circle cx={hub.x} cy={hub.y} r={39.25} className="map-ring" strokeWidth={1.7} />
          <circle cx={hub.x} cy={hub.y} r={200} className="map-ring-ghost" strokeWidth={1.2} />
          <circle cx={hub.x} cy={hub.y} r={248.7} className="map-ring-ghost" strokeWidth={1.2} />
          <g transform={`translate(${hub.x} ${hub.y})`} className="map-ring-ghost" strokeWidth={1.2}>
            {[0, 45, 90, 135, 180, 225, 270, 315].map((d) => (
              <path key={d} d={d % 90 ? 'M0 -118 10 -52 0 -39 -10 -52Z' : 'M0 -176 14 -56 0 -39 -14 -56Z'} transform={`rotate(${d})`} />
            ))}
          </g>
          <circle ref={ping} cx={hub.x} cy={hub.y} r={6} fill="none" stroke="var(--accent)" strokeWidth={1.2} opacity={0} />
          <circle cx={hub.x} cy={hub.y} r={6} fill="var(--map-mark)" />
          {marks.map(([x, y]) => (
            <path key={`${x}-${y}`} d="M0 -7 2 -2 7 0 2 2 0 7 -2 2 -7 0 -2 -2Z" transform={`translate(${x + 4.7} ${y + 4.7})`} fill="var(--map-mark)" />
          ))}
          <g mask="url(#flag-cut)">
            <path d={TRACK_D} className="map-track" />
            <path ref={lapMask} d={TRACK_D} className="map-lap" strokeDasharray={`${TOTAL} ${TOTAL + 60}`} style={{ strokeDashoffset: TOTAL }} />
          </g>
          <g transform={`translate(${FLAG.x} ${FLAG.y}) rotate(${FLAG.angle})`} fill="var(--map-mark)">
            <path d="M0 -11 4 0 0 11 -4 0Z" />
            <path d="M-11 0 0 -4 11 0 0 4Z" />
          </g>
          <g className="map-markers">
            {CIRCUIT_MARKERS.map((m, i) => {
              return (
                <g key={i}>
                  <path d="M0 -9 9 0 0 9 -9 0Z" transform={`translate(${m.x} ${m.y})`} className="map-node" />
                  <text
                    x={m.x + m.dx}
                    y={m.y + m.dy}
                    textAnchor={m.anchor}
                    dominantBaseline="middle"
                    className={`map-label${i < lit ? ' is-lit' : ''}`}
                  >
                    {CERTS[i].date} · {CERTS[i].short}
                  </text>
                </g>
              )
            })}
          </g>
        </svg>
        <canvas ref={trace} className="season-trace" />
      </div>
    </div>
  )
}

/* ---------- The small sigil in the plate ---------- */
function Globe() {
  return (
    <svg className="plate-globe" viewBox="0 0 36 36" aria-hidden="true">
      <circle cx="18" cy="18" r="15.5" stroke="var(--gold)" strokeWidth="1" opacity="0.65" />
      <rect className="plate-globe-outer" x="7.5" y="7.5" width="21" height="21" stroke="var(--accent)" strokeWidth="1.1" />
      <rect className="plate-globe-inner" x="7.5" y="7.5" width="21" height="21" stroke="var(--gold)" strokeWidth="1" opacity="0.85" />
      <circle cx="18" cy="18" r="3" fill="var(--accent)" stroke="none" />
    </svg>
  )
}

export default function Season() {
  const section = useRef<HTMLElement>(null)
  const rows = [
    { k: String(CERTS.length).padStart(2, '0'), v: 'certificates' },
    { k: String(PROJECTS.length).padStart(2, '0'), v: 'builds' },
    { k: '3rd', v: 'at ai+x' },
  ]
  return (
    <section ref={section} data-season className="season" id="season" aria-labelledby="season-title">
      <Stage sectionRef={section} />
      <Shards carry="cloak" />
      <div className="season-column">
        <div className="season-head">
          <Title id="season-title" lines={['the record', 'so far']} />
          <Rise as="p" className="lede season-intro" delay={340}>
            One line through every certificate, in the order they were earned.
          </Rise>
        </div>

        <div className="season-foot">
          <Rise className="results" delay={200}>
            <p className="eyebrow results-title">issued by</p>
            <ul className="results-logos" aria-label="Issued by">
              {[...new Set(CERTS.map((c) => c.from))].map((key) => (
                <li key={key} className={`results-logo${ISSUERS[key].wide ? ' results-logo-wide' : ''}`}>
                  <img src={logo(ISSUERS[key].logo)} alt={ISSUERS[key].name} loading="lazy" decoding="async" />
                </li>
              ))}
            </ul>
            <a className="text-link" href={url('/certificates')} onClick={(e) => follow('/certificates', e)}>
              see them all
              <Arrow />
            </a>
          </Rise>

          <Rise className="forged plate" delay={260} config={REVEAL}>
            <div className="plate-badge">
              <Globe />
              <span className="plate-mark">
                <Split text="CV" by="letters" stagger={22} config={TYPE} delay={430} className="plate-white" />
                <Split text="/ 2026" by="letters" stagger={22} config={TYPE} delay={490} className="plate-accent" />
              </span>
            </div>
            <dl className="plate-stats">
              {rows.map((r, i) => (
                <div key={r.v}>
                  <Split as="dt" text={r.k} by="letters" stagger={22} config={TYPE} delay={430 + i * 110} />
                  <Split as="dd" text={r.v} by="letters" stagger={22} config={TYPE} delay={430 + i * 110 + 70} />
                </div>
              ))}
            </dl>
          </Rise>
        </div>
      </div>
    </section>
  )
}
