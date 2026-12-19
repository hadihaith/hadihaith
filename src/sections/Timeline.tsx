import { useEffect, useRef, useState } from 'react'
import { Rise, Split } from '../engine/Reveal'
import { COPY, YEAR } from '../engine/spring'
import { useEnabled, useMedia, useScrub } from '../engine/hooks'
import { reducedMotion } from '../engine/ticker'
import { Parallax, Shards, Sigil, Title } from '../components/Shared'
import PixelIcon from '../components/PixelIcon'
import { type PlateMedia, type TimelineEntry } from '../data'
import { photo } from '../media'

export const px = (v: number) => `${((v / 1440) * 100).toFixed(4)}cqw`
const ROW_HEIGHT = { side: 250, centre: 462, scatter: 640 }
/** Logo rows need less room than photographs. */
const LOGO_HEIGHT = 340
const PLATE_WIDTH = { side: 333, centre: 710, scatter: 560 }
const PARALLAX = { plate: { side: 40, centre: 14, scatter: 14 }, copy: 64 }
/** Where the France photos land around the copy, in design pixels, and how far each drifts. */
const SCATTER = [
  { left: 56, top: 40, width: 300, rot: -6, travel: 150 },
  { left: 1070, top: 410, width: 300, rot: 5, travel: -70 },
]
const MARK_RISE = 50

function PlateMediaView({ media }: { media: PlateMedia }) {
  if (media.kind === 'pixels') return <PixelIcon frames={media.frames} size="100%" off="rgb(255 255 255 / 0.07)" label={media.label} />
  const p = photo(media.name)
  if (media.kind === 'logo')
    return (
      <span className="tl-seal">
        <Sigil />
        <span className="tl-logo">
        <img src={p.small} width={p.w} height={p.h} alt={media.label} loading="lazy" decoding="async" />
        </span>
      </span>
    )
  return (
    <img
      className="tl-photo"
      src={p.small}
      srcSet={p.srcSet}
      sizes="(max-width: 639px) 82vw, 50vw"
      width={p.w}
      height={p.h}
      alt={media.label}
      loading="lazy"
      decoding="async"
      style={{ objectPosition: media.focus ?? '50% 40%' }}
    />
  )
}

/** A forged plate holding a photograph, a logo or an LED screen. */
function Plate({ entry, column }: { entry: TimelineEntry; column: boolean }) {
  const slot = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  useScrub(slot, 'top_bottom', 'top_center', (p) => {
    // From top: -10% down to 0, as a transform (no relayout): 10p% of the slot is 10p/1.1% of the 110%-tall media.
    if (inner.current) inner.current.style.transform = `translate3d(0, ${((10 * p) / 1.1).toFixed(3)}%, 0)`
  }, false, !column && !reducedMotion)
  return (
    <div className="forged tl-plate">
      <div ref={slot} className="tl-plate-fill">
        <div ref={inner} className={`tl-plate-media tl-media-${entry.media.kind}`}>
          <PlateMediaView media={entry.media} />
        </div>
      </div>
    </div>
  )
}

function Year({ text, enabled, column }: { text: string; enabled: boolean; column: boolean }) {
  return column ? <span>{text}</span> : <Split text={text} by="letters" stagger={26} config={YEAR} enabled={enabled} />
}

function Row({ entry, index, hovered, setHovered, column }: { entry: TimelineEntry; index: number; hovered: number | null; setHovered: (i: number | null) => void; column: boolean }) {
  const ref = useRef<HTMLLIElement>(null)
  const seen = useEnabled(ref, 'once', '0% 0% -25% 0%')
  const centre = entry.frame !== 'side'
  const travel = PARALLAX.plate[entry.frame]
  const side = centre ? 'centre' : entry.align === 'left' ? 'left' : 'right'
  const dim = hovered !== null && hovered !== index
  return (
    <li
      ref={ref}
      className={`tl-row tl-${entry.frame} tl-${side} tl-m-${entry.media.kind}${index % 2 ? ' tl-odd' : ''}`}
      style={{ height: column ? undefined : px(entry.media.kind === 'logo' ? LOGO_HEIGHT : ROW_HEIGHT[entry.frame]), opacity: dim ? 0.3 : 1 }}
    >
      <Parallax travel={column ? 0 : travel} className="tl-layer tl-layer-plate">
        <div
          className="tl-plate-box"
          style={{ width: column ? undefined : px(PLATE_WIDTH[entry.frame]) }}
          onPointerEnter={() => window.matchMedia('(hover: hover)').matches && setHovered(index)}
          onPointerLeave={() => setHovered(null)}
        >
          <Plate entry={entry} column={column} />
        </div>
        <span className="tl-year">
          <Year text={entry.year} enabled={seen} column={column} />
        </span>
      </Parallax>
      {centre && entry.copy && (
        <Parallax travel={column ? 0 : PARALLAX.copy} className="tl-layer tl-layer-copy">
          <Rise
            as="p"
            className="tl-copy"
            enabled={seen}
            delay={220}
            config={COPY}
            style={{ '--copy-w': px(entry.copyWidth ?? 260) } as React.CSSProperties}
          >
            <strong>{entry.lead}</strong> {entry.copy}
            {entry.meta && <span className="tl-meta">{entry.meta}</span>}
          </Rise>
        </Parallax>
      )}
      {entry.scatter?.map((s, i) => {
        const spot = SCATTER[i % SCATTER.length]
        const p = photo(s.name)
        return (
          <Parallax key={s.name} travel={column ? 0 : spot.travel} className="tl-layer tl-layer-scatter">
            <figure
              className="tl-polaroid"
              style={{ left: px(spot.left), top: px(spot.top), width: px(spot.width), '--rot': `${spot.rot}deg` } as React.CSSProperties}
            >
              <img src={p.small} srcSet={p.srcSet} sizes="(max-width: 639px) 40vw, 21vw" width={p.w} height={p.h} alt={s.label} loading="lazy" decoding="async" />
            </figure>
          </Parallax>
        )
      })}
    </li>
  )
}

function Rail({ wrapRef, lastRef }: { wrapRef: React.RefObject<HTMLDivElement | null>; lastRef: React.RefObject<HTMLOListElement | null> }) {
  const ref = useRef<HTMLDivElement>(null)
  const thread = useRef<SVGRectElement>(null)
  const mark = useRef<SVGRectElement>(null)
  const [geo, setGeo] = useState({ w: 16, h: 1000, rest: 900, unit: 1, mark: 9 })
  const narrow = useMedia('(max-width: 1023px)')

  useEffect(() => {
    const measure = () => {
      const rail = ref.current, list = lastRef.current
      if (!rail || !list) return
      const r = rail.getBoundingClientRect()
      const last = list.lastElementChild as HTMLElement | null
      if (!last) return
      const unit = (wrapRef.current?.clientWidth ?? 1440) / 1440
      const l = last.getBoundingClientRect()
      const rest = l.top - r.top + l.height / 2 - MARK_RISE * unit
      setGeo({ w: r.width, h: r.height, rest, unit, mark: (narrow ? 20 : 9) * unit })
    }
    measure()
    const ro = new ResizeObserver(measure)
    if (ref.current) ro.observe(ref.current)
    return () => ro.disconnect()
  }, [wrapRef, lastRef, narrow])

  useScrub(
    ref,
    'top_center',
    'bottom_bottom',
    (p) => {
      const run = Math.max(0, p) * geo.rest
      thread.current?.setAttribute('height', String(run))
      mark.current?.setAttribute('transform', `translate(${geo.w / 2} ${run}) rotate(45)`)
    },
    true,
  )

  const u = geo.unit
  return (
    <div ref={ref} className="tl-rail" aria-hidden="true">
      <svg viewBox={`0 0 ${geo.w} ${geo.h}`} preserveAspectRatio="none">
        <line x1={geo.w / 2} x2={geo.w / 2} y1={0} y2={98 * u} className="tl-rail-line" />
        <line x1={geo.w / 2} x2={geo.w / 2} y1={102 * u} y2={geo.rest} className="tl-rail-line" strokeDasharray={`${6 * u} ${6 * u}`} />
        <rect ref={thread} x={geo.w / 2 - 0.5} y={0} width={1} height={0} fill="var(--accent)" />
        <rect ref={mark} x={-geo.mark / 2} y={-geo.mark / 2} width={geo.mark} height={geo.mark} fill="var(--gold)" transform={`translate(${geo.w / 2} 0)`} />
      </svg>
    </div>
  )
}

export default function Timeline({ entries, heading }: { entries: TimelineEntry[]; heading: [string, string] }) {
  const wrap = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLOListElement>(null)
  const [hovered, setHovered] = useState<number | null>(null)
  const column = useMedia('(max-width: 639px)')
  return (
    <section className="timeline" id="journey" aria-labelledby="journey-title">
      <Shards carry="cloak" />
      <div ref={wrap} className="tl-wrap">
        <Title id="journey-title" lines={heading} className="tl-title" />
        <div className="tl-body">
        {!column && <Rail wrapRef={wrap} lastRef={list} />}
        <ol ref={list} className="tl-rows">
          {entries.map((entry, i) => (
            <Row key={entry.year} entry={entry} index={i} hovered={hovered} setHovered={setHovered} column={column} />
          ))}
        </ol>
        </div>
      </div>
    </section>
  )
}
