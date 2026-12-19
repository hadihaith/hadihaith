import { useCallback, useEffect, useState } from 'react'
import PageHead from '../components/PageHead'
import Footer from '../sections/Footer'
import { Shards, Title } from '../components/Shared'
import Viewer from '../components/Viewer'
import { Rise } from '../engine/Reveal'
import { GALLERY, type GalleryCard } from '../data'
import { photo } from '../media'
import { landed } from '../router'

const CARD_SIZES = '(max-width: 639px) calc(100vw - 48px), (max-width: 1023px) 46vw, 24vw'
const FEATURE_SIZES = [
  '(max-width: 639px) calc(100vw - 48px), (max-width: 1023px) 94vw, 47vw',
  '(max-width: 639px) calc(50vw - 27px), (max-width: 1023px) 46vw, 23vw',
]

/**
 * How many cards each card's row holds, so the last row is always full: `n`
 * cards split into rows of about `ideal`, the longer rows last.
 */
const rowSizes = (n: number, ideal: number) => {
  const rows = Math.max(1, Math.round(n / ideal))
  return Array.from({ length: rows }, (_, r) => Math.floor((n + r) / rows)).flatMap((size) => Array<number>(size).fill(size))
}
/** From 1024 up the first four share their rows with the double-size card; below that every row is plain. */
const WIDE = [4, 4, 4, 4, ...rowSizes(GALLERY.length - 5, 4.4)]
const MEDIUM = rowSizes(GALLERY.length - 1, 3)

function Card({ card, index, onOpen }: { card: GalleryCard; index: number; onOpen: (start: number) => void }) {
  const shown = card.feature ? card.photos.slice(0, 3) : card.photos.slice(0, 1)
  return (
    <Rise
      as="li"
      className={`g-card${card.feature ? ' g-feature' : ''}`}
      delay={(index % 4) * 80}
      y="1.5rem"
      mode="once"
      style={card.feature ? undefined : ({ '--wide': 60 / WIDE[index - 1], '--medium': 60 / MEDIUM[index - 1] } as React.CSSProperties)}
    >
      <button type="button" className="g-open" onClick={() => onOpen(0)} aria-label={`Open photos with ${card.title}`}>
        <span className="forged g-media">
          {shown.map((ph, k) => {
            const p = photo(ph.name)
            return (
              <span key={ph.name} className={`g-shot g-shot-${k}`}>
                <img
                  src={p.small}
                  srcSet={p.srcSet}
                  sizes={card.feature ? FEATURE_SIZES[k === 0 ? 0 : 1] : CARD_SIZES}
                  width={p.w}
                  height={p.h}
                  alt={ph.caption}
                  style={ph.focus ? { objectPosition: ph.focus } : undefined}
                  loading="lazy"
                  decoding="async"
                />
              </span>
            )
          })}
        </span>
      </button>
      <div className="g-text">
        <h3 className="g-title">{card.title}</h3>
        <p className="g-who">{card.who}</p>
        <p className="g-meta">{card.dates}</p>
      </div>
    </Rise>
  )
}

/** Meetings worth keeping: one card per person, every photo of them inside it. */
export default function Gallery() {
  const [open, setOpen] = useState<{ card: GalleryCard; start: number } | null>(null)
  const close = useCallback(() => setOpen(null), [])
  useEffect(() => {
    landed()
  }, [])
  return (
    <>
      <PageHead
        title={['good', 'company']}
        intro="Ambassadors, embassy evenings and leaders in tech, and what we talked about. Open a card to see the moment."
      />
      <section className="gallery" aria-labelledby="gallery-title">
        <Shards carry="cloak" />
        <div className="gallery-inner">
          <Title id="gallery-title" lines={['conversations', 'worth keeping']} />
          <ul className="g-grid">
            {GALLERY.map((card, i) => (
              <Card key={card.id} card={card} index={i} onOpen={(start) => setOpen({ card, start })} />
            ))}
          </ul>
        </div>
      </section>
      <Footer />
      {open && (
        <Viewer
          title={open.card.title}
          subtitle={open.card.who}
          slides={open.card.photos.map((ph) => {
            const p = photo(ph.name)
            return { key: ph.name, src: p.large, w: p.w, h: p.h, alt: ph.caption, caption: ph.caption }
          })}
          start={open.start}
          onClose={close}
        />
      )}
    </>
  )
}
