import { useEffect, useRef, useState } from 'react'
import { Rise, Split } from '../engine/Reveal'
import { FIGURE, REVEAL } from '../engine/spring'
import { useMedia } from '../engine/hooks'
import { onScrollFrame, subscribe } from '../engine/ticker'
import { Cta, Sigil } from '../components/Shared'
import PixelIcon from '../components/PixelIcon'
import { CERTS, LINKS, PROJECTS } from '../data'
import Masthead from '../components/Masthead'
import { follow, url } from '../router'
import { backpack, swap } from '../pixels'
import doomMask from '../media/doom-mask.svg'

const backpackFrames = [backpack, swap(backpack, 'p', 'a')]
const PLAY_ANCHOR = '#project-ttt'
/** The scene's eyes, while it is running: the main button wakes them. */
let wakeEyes: (on: boolean) => void = () => {}

function Scene({ boxRef }: { boxRef: React.RefObject<HTMLDivElement | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  const reducedMotion = useMedia('(prefers-reduced-motion: reduce)')

  useEffect(() => {
    const el = canvas.current
    if (!el || reducedMotion || failed) return

    let cancelled = false
    let dispose = () => {}
    // Start fetching the scene module immediately while deferring GPU setup until after paint.
    const sceneModule = import('./heroScene')
    const frame = requestAnimationFrame(() => {
      void sceneModule.then(({ HeroScene, PARAMS, SUBJECT_BOTTOM, SUBJECT_TOP }) => {
        if (cancelled) return
        const scene = new HeroScene(el)
        let stopped = false
        let inView = false
        let height = 0
        let unsub: (() => void) | null = null

        const onMove = (e: PointerEvent) => {
          scene.setPointer((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1)
        }
        // A click on the scene itself (not on a link or a panel's text) sends a ring out from that point.
        const onClick = (e: MouseEvent) => {
          if ((e.target as Element).closest('a, button, .forged')) return
          const box = el.getBoundingClientRect()
          scene.strike(((e.clientX - box.left) / box.width) * 2 - 1, ((e.clientY - box.top) / box.height) * 2 - 1)
        }
        el.closest('.hero')!.addEventListener('click', onClick as EventListener)
        wakeEyes = (on) => scene.setBoost(on)
        const sync = () => {
          const want = scene.ready && !stopped && !document.hidden && inView && window.scrollY < height
          if (want && !unsub) {
            unsub = subscribe((time) => scene.update(time), () => scene.frameInterval())
          } else if (!want && unsub) {
            unsub()
            unsub = null
          }
          if (want && scene.tier.pointerEnabled) window.addEventListener('pointermove', onMove, { passive: true })
          else window.removeEventListener('pointermove', onMove)
        }

        const fail = () => {
          stopped = true
          sync()
          scene.dispose()
          setFailed(true)
        }
        const onLost = () => fail()
        el.addEventListener('webglcontextlost', onLost)
        scene.onReady = () => {
          el.dataset.ready = ''
          scene.beginRise()
          sync()
        }
        scene.onError = fail

        const container = el.parentElement!
        const fit = () => {
          if (stopped) return
          const width = container.clientWidth
          height = container.clientHeight || 1
          const box = boxRef.current
          scene.retune()
          scene.resize(width, height)
          let y = PARAMS.subjectY
          let scale = PARAMS.subjectScale
          if (box?.offsetParent) {
            const span = SUBJECT_TOP - SUBJECT_BOTTOM
            const byWidth = (0.94 * box.clientWidth * 2) / (1.32 * height)
            scale = Math.min((box.clientHeight * 1.94) / (height * span), 1.32, byWidth)
            const top = box.offsetTop + box.parentElement!.offsetTop
            const centre = 1 - ((top + box.clientHeight / 2) / height) * 2
            y = centre - ((SUBJECT_TOP + SUBJECT_BOTTOM) / 2) * scale
          } else if (width / height < 1.6) {
            scale = Math.max(1.0, (width / height / 1.778) * PARAMS.subjectScale)
          }
          scene.setFit({ x: 0, y, scale })
          if (width <= 1279) scene.setParams({ ...PARAMS, riseDistance: 12, subjectParallax: 0.008 })
          else scene.setParams(PARAMS)
          sync()
        }
        fit()
        const ro = new ResizeObserver(fit)
        ro.observe(container)
        if (boxRef.current) ro.observe(boxRef.current)
        const io = new IntersectionObserver(([entry]) => {
          inView = entry.isIntersecting
          sync()
        })
        io.observe(container)
        const offScroll = onScrollFrame(sync)
        document.addEventListener('visibilitychange', sync)

        dispose = () => {
          stopped = true
          sync()
          wakeEyes = () => {}
          el.closest('.hero')?.removeEventListener('click', onClick as EventListener)
          offScroll()
          ro.disconnect()
          io.disconnect()
          document.removeEventListener('visibilitychange', sync)
          el.removeEventListener('webglcontextlost', onLost)
          scene.dispose()
          delete el.dataset.ready
        }
      }).catch(() => {
        if (!cancelled) setFailed(true)
      })
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
      dispose()
    }
  }, [boxRef, reducedMotion, failed])

  return (
    <div className="hero-scene" aria-hidden="true">
      <canvas ref={canvas} hidden={failed || reducedMotion} />
      {(failed || reducedMotion) && (
        <div className="hero-fallback"><Sigil className="hero-sigil" /><img src={doomMask} alt="" width={1024} height={1024} decoding="async" /></div>
      )}
    </div>
  )
}

/* ---------- The block ---------- */
export default function Hero() {
  const box = useRef<HTMLDivElement>(null)

  const current = PROJECTS.find((p) => p.id === 'pix')!
  const meta = [
    { icon: <span className="flag-kw" role="img" aria-label="Kuwait" />, label: 'kuwait' },
    { icon: <StarIcon />, label: 'kuwait university' },
    { icon: <CodeIcon />, label: 'full-stack engineer' },
  ]
  const stats = [
    { label: 'builds', value: String(PROJECTS.length) },
    { label: 'certs', value: String(CERTS.length) },
    { label: 'ai+x', value: '3rd' },
  ]

  return (
    <section data-hero className="hero" id="top">
      <Scene boxRef={box} />
      <div className="hero-ramp" aria-hidden="true" />

      <div className="hero-column">
        <Masthead />

        <div className="hero-middle">
          <div className="identity">
            <div>
              <Rise as="p" className="eyebrow identity-id" enabled delay={0} fadeOnly>
                @hadihaith
              </Rise>
              <h1 className="hero-name"><span>hadi</span>{' '}<span>haidar</span></h1>
            </div>
            <ul className="identity-meta">
              {meta.map((m, i) => (
                <Rise as="li" key={m.label} enabled delay={90 + i * 45}>
                  {m.icon}
                  <span>{m.label}</span>
                </Rise>
              ))}
            </ul>
          </div>

          <Rise className="hero-panels" data-hero-panels="" enabled delay={120} y="1.25rem" config={REVEAL}>
            <div className="forged panel">
              <p className="eyebrow">current build</p>
              <div className="next-race">
                <dl>
                  <dt>{current.short}</dt>
                  <dd>android · kotlin</dd>
                  <dd>
                    <time dateTime="2026-11">in progress</time>
                  </dd>
                </dl>
                <PixelIcon frames={backpackFrames} size="4.375rem" off="rgb(238 242 238 / 0.08)" className="next-race-map" />
              </div>
            </div>
            <div className="forged panel">
              <p className="eyebrow">career stats</p>
              <dl className="hero-stats" data-hero-stats="">
                {stats.map((s, i) => (
                  <div key={s.label}>
                    <dt>{s.label}</dt>
                    <Split as="dd" text={s.value} by="letters" stagger={26} config={FIGURE} delay={i * 45} enabled />
                  </div>
                ))}
              </dl>
            </div>
          </Rise>
        </div>

        <div className="hero-figure" aria-hidden="true">
          <div ref={box} className="hero-fit" />
        </div>

        <div className="hero-actions">
          <a
            className="trailer"
            href={url(PLAY_ANCHOR)}
            onClick={(e) => follow(PLAY_ANCHOR, e, {
              onFound: (card) => card.dispatchEvent(new Event('project:highlight', { bubbles: true })),
            })}
          >
            <svg viewBox="0 0 32 32" aria-hidden="true">
              <circle cx="16" cy="16" r="15.5" fill="none" stroke="currentColor" />
              <path d="M13 10.5v11l9-5.5z" fill="currentColor" />
            </svg>
            <span>
              <span className="trailer-title">play a round</span>
              <span className="trailer-time">tic-tac-toe</span>
            </span>
          </a>
          <Cta
            href={url('#workshop')}
            label="view projects"
            primary
            className="hero-cta"
            onClick={(e) => follow('#workshop', e)}
            onPointerEnter={() => wakeEyes(true)}
            onPointerLeave={() => wakeEyes(false)}
          />
          <ul className="socials">
            <li>
              <a href={url('/gallery')} onClick={(e) => follow('/gallery', e)}>gallery</a>
            </li>
            <li>
              <a href={LINKS.github} target="_blank" rel="noreferrer">github</a>
            </li>
          </ul>
        </div>
      </div>
    </section>
  )
}

function StarIcon() {
  return (
    <svg className="meta-icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 0.5 9.9 6.1 15.5 8 9.9 9.9 8 15.5 6.1 9.9 0.5 8 6.1 6.1Z" fill="currentColor" />
      <path d="M8 4.4 9.1 6.9 11.6 8 9.1 9.1 8 11.6 6.9 9.1 4.4 8 6.9 6.9Z" fill="var(--surface-black)" />
    </svg>
  )
}
function CodeIcon() {
  return (
    <svg className="meta-icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M5.2 3.2 1 8l4.2 4.8M10.8 3.2 15 8l-4.2 4.8M9.6 2 6.4 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="miter" />
    </svg>
  )
}
