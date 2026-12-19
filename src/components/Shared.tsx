import { useCallback, useEffect, useRef } from 'react'
import { Rise, Split } from '../engine/Reveal'
import { useScrub } from '../engine/hooks'
import { reducedMotion } from '../engine/ticker'

export const readToken = (token: string) => {
  const probe = document.createElement('span')
  probe.style.cssText = `position:absolute;visibility:hidden;color:var(${token})`
  document.body.appendChild(probe)
  const resolved = getComputedStyle(probe).color
  probe.remove()
  return resolved
}

/* ---------- Section title: two lines of steel and an emerald full stop ---------- */
export function Title({ id, lines, className = '' }: { id: string; lines: [string, string]; className?: string }) {
  return (
    <h2 id={id} className={`title ${className}`}>
      <Split text={lines[0]} delay={0} />
      <span className="title-last">
        <Split text={lines[1]} delay={130} />
        <Rise as="span" className="title-stop" delay={240} fadeOnly>
          .
        </Rise>
      </span>
    </h2>
  )
}

/* ---------- The sigil: the cloak clasp's eight-point sunburst, engraved ---------- */
const around = (n: number, f: (deg: number, i: number) => React.ReactNode) => Array.from({ length: n }, (_, i) => f((i * 360) / n, i))

/**
 * Two counter-rotating layers, each its own element, so the browser turns them
 * on the compositor without repainting. Decorative, and still under reduced motion.
 */
export function Sigil({ className = '' }: { className?: string }) {
  return (
    <span className={`sigil ${className}`} aria-hidden="true">
      <svg className="sigil-ring" viewBox="-100 -100 200 200" fill="none" stroke="currentColor">
        <circle r="98" strokeWidth="0.5" />
        <circle r="88" strokeWidth="0.3" />
        {around(72, (d, i) => (
          <path key={d} d={i % 9 ? 'M0 -95V-91.5' : 'M0 -98V-88'} strokeWidth={i % 9 ? 0.3 : 0.7} transform={`rotate(${d})`} />
        ))}
        {around(8, (d) => (
          <path key={d} d="M0 -86L1.8 -82.5 0 -79 -1.8 -82.5Z" fill="currentColor" stroke="none" transform={`rotate(${d + 22.5})`} />
        ))}
      </svg>
      <svg className="sigil-star" viewBox="-100 -100 200 200" fill="none" stroke="currentColor">
        <circle r="76" strokeWidth="0.3" />
        <path d="M-53.7 -53.7H53.7V53.7H-53.7Z" strokeWidth="0.4" />
        <path d="M-53.7 -53.7H53.7V53.7H-53.7Z" strokeWidth="0.4" transform="rotate(45)" />
        {around(8, (d, i) => (
          <path key={d} d={i % 2 ? 'M0 -54L5 -22 0 -16 -5 -22ZM0 -54V-16' : 'M0 -74L7.5 -24 0 -16 -7.5 -24ZM0 -74V-16'} strokeWidth="0.4" transform={`rotate(${d})`} />
        ))}
        <circle r="16" strokeWidth="0.5" />
        <circle r="5" strokeWidth="0.5" />
      </svg>
    </span>
  )
}

/* ---------- Shards: one section's surface breaking up over the next ---------- */
const SIDE = 54
const SOLID_UNTIL = 0.1
const LIFT = 1.1
const noise = (x: number, y: number) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}

/**
 * A lattice of triangles in the colour of the section above. They thin out
 * downwards and fall away as the section scrolls in; a few keep only a gold or
 * emerald edge. It sits behind the section's content, never over its text.
 */
export function Shards({ carry }: { carry: 'cloak' | 'obsidian' }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null)
  const progress = useRef(0)
  const lastDraw = useRef({ progress: -1, width: 0, height: 0 })
  const colours = useRef<{ surface: string; accent: string; gold: string } | null>(null)
  // Measured by the ResizeObserver, not on each draw: reading the size inside
  // a scroll frame would force a layout after the other effects' writes.
  const size = useRef({ width: 0, height: 0 })

  const render = useCallback(() => {
    const canvas = ref.current
    if (!canvas) return
    const { width, height } = size.current
    if (!width || !height) return
    const p = progress.current
    const last = lastDraw.current
    if (last.progress === p && last.width === width && last.height === height) return
    last.progress = p
    last.width = width
    last.height = height

    const ratio = Math.min(window.devicePixelRatio || 1, 1.5)
    const cw = Math.round(width * ratio)
    const ch = Math.round(height * ratio)
    if (canvas.width !== cw) canvas.width = cw
    if (canvas.height !== ch) canvas.height = ch
    const c = ctxRef.current ?? (ctxRef.current = canvas.getContext('2d'))
    if (!c) return
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.clearRect(0, 0, canvas.width, canvas.height)
    c.setTransform(ratio, 0, 0, ratio, 0, 0)
    // Read once: a token lookup forces a style recalc, and this runs on every scroll frame.
    colours.current ??= { surface: readToken(carry === 'cloak' ? '--background' : '--surface-black'), accent: readToken('--accent'), gold: readToken('--gold') }
    const { surface, accent, gold } = colours.current

    const side = width < 640 ? SIDE * 0.72 : SIDE
    const half = side / 2
    const tall = side * 0.866
    const rows = Math.floor(height / tall)
    const columns = Math.ceil(width / half) + 1
    const solid = new Path2D()
    const lines = [new Path2D(), new Path2D()]
    for (let y = 0; y < rows; y += 1) {
      const depth = y / Math.max(1, rows - 1) + p * LIFT
      if (depth > 1) break
      const fade = Math.min(1, Math.max(0, 1 - (depth - SOLID_UNTIL) / (1 - SOLID_UNTIL)))
      const top = y * tall
      for (let x = -1; x < columns; x += 1) {
        const roll = noise(x, y)
        // Just past the edge of the break: an outline where a shard has already gone.
        const edge = roll > fade && roll < fade + 0.07
        if (roll > fade && !edge) continue
        const down = ((x + y) & 1) === 0
        const left = x * half
        const path = edge ? lines[noise(x + 101, y + 57) < 0.5 ? 0 : 1] : solid
        const inset = edge ? 5 : 0
        path.moveTo(left + inset * 1.7, down ? top + inset : top + tall - inset)
        path.lineTo(left + side - inset * 1.7, down ? top + inset : top + tall - inset)
        path.lineTo(left + half, down ? top + tall - inset * 2 : top + inset * 2)
        path.closePath()
      }
    }
    c.fillStyle = surface
    c.fill(solid)
    // A hairline in the same colour closes the antialiased seams between shards.
    c.strokeStyle = surface
    c.lineWidth = 1
    c.stroke(solid)
    c.globalAlpha = 0.55
    c.strokeStyle = gold
    c.stroke(lines[0])
    c.strokeStyle = accent
    c.stroke(lines[1])
    c.globalAlpha = 1
  }, [carry])

  useScrub(
    ref,
    'top_bottom',
    'top_top',
    (p) => {
      progress.current = p
      render()
    },
    true,
    !reducedMotion,
  )

  useEffect(() => {
    const ro = new ResizeObserver(([entry]) => {
      size.current = { width: entry.contentRect.width, height: entry.contentRect.height }
      render()
    })
    if (ref.current) ro.observe(ref.current)
    return () => ro.disconnect()
  }, [render])

  return <canvas ref={ref} className="shards" aria-hidden="true" />
}

/* ---------- Buttons ---------- */
export const ARROW_PATH = 'M0 5.35355H13M8 10.3536L13 5.35355L8 0.353553'
export function Arrow() {
  return (
    <svg className="cta-arrow" viewBox="0 0 13.7071 10.7071" aria-hidden="true">
      <path d={ARROW_PATH} fill="none" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  )
}

/** The site's button, as a link: cut corners, a gold edge, and emerald flooding in on hover. */
export function Cta({
  href,
  label,
  primary,
  className = '',
  external,
  onClick,
  onPointerEnter,
  onPointerLeave,
}: {
  href: string
  label: string
  /** The one emerald button a screen gets. */
  primary?: boolean
  className?: string
  external?: boolean
  onClick?: (e: React.MouseEvent) => void
  onPointerEnter?: () => void
  onPointerLeave?: () => void
}) {
  return (
    <a
      href={href}
      className={`btn${primary ? ' btn-primary' : ''} ${className}`}
      target={external ? '_blank' : undefined}
      rel={external ? 'noreferrer' : undefined}
      onClick={onClick}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <span>{label}</span>
      <Arrow />
    </a>
  )
}

/* ---------- Parallax layer: moves its content with a transform ---------- */
export function Parallax({
  travel,
  start = 'top_bottom',
  end = 'bottom_top',
  from,
  to,
  className = '',
  children,
}: {
  travel?: number
  start?: Parameters<typeof useScrub>[1]
  end?: Parameters<typeof useScrub>[2]
  from?: number
  to?: number
  className?: string
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const a = from ?? travel ?? 0
  const b = to ?? -(travel ?? 0)
  useScrub(ref, start, end, (p) => {
    // A transform, not `top`: moving it never re-lays out the page.
    if (inner.current) inner.current.style.transform = `translate3d(0, ${(((a + (b - a) * p) / 1440) * 100).toFixed(4)}cqw, 0)`
  }, false, !reducedMotion && (a !== 0 || b !== 0))
  return (
    <div ref={ref} className={`parallax ${className}`}>
      <div ref={inner} className="parallax-inner">
        {children}
      </div>
    </div>
  )
}
