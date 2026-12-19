import { useLayoutEffect, useState } from 'react'
import { Rise } from '../engine/Reveal'
import { Arrow, Cta, Shards, Title } from '../components/Shared'
import PixelIcon from '../components/PixelIcon'
import TicTacToe from '../components/TicTacToe'
import { PROJECTS, type Project } from '../data'
import { roman } from '../roman'

/** The opening build is double width; the playable one closes the grid across a full row. */
const span = (p: Project) => (p.playable ? ' pc-wide pc-play' : p.id === PROJECTS[0].id ? ' pc-wide' : '')

function ProjectCard({ project, index, flash }: { project: Project; index: number; flash: boolean }) {
  const [primary, ...rest] = project.links
  return (
    <Rise
      as="li"
      id={`project-${project.id}`}
      className={`pc-slot${span(project)}`}
      delay={(index % 3) * 90}
      y="1.5rem"
      mode="once"
    >
      <article className={`forged pc${flash ? ' is-flash' : ''}`} aria-labelledby={`project-${project.id}-title`}>
        <div className="pc-screen">
          {project.playable ? (
            <TicTacToe />
          ) : (
            <PixelIcon frames={project.frames} size="100%" off="rgb(255 255 255 / 0.06)" label={`Pixel art for ${project.title}`} />
          )}
        </div>
        <div className="pc-body">
          <p className="pc-meta">
            <span>build {roman(index + 1)}</span>
            <span>{project.date}</span>
          </p>
          <h3 id={`project-${project.id}-title`} className="pc-title">
            {project.title}
          </h3>
          <p className="pc-report">{project.report}</p>
          <ul className="pc-stack" aria-label="Built with">
            {project.stack.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          <dl className="pc-stats">
            {project.stats.map((s) => (
              <div key={s.label} className="pc-stat">
                <dt>{s.label}</dt>
                <dd>{s.value}</dd>
              </div>
            ))}
          </dl>
          <div className="pc-links">
            <Cta href={primary.href} label={primary.label} external />
            {rest.map((l) => (
              <a key={l.href} className="pc-link" href={l.href} target="_blank" rel="noreferrer">
                {l.label}
                <Arrow />
              </a>
            ))}
          </div>
        </div>
      </article>
    </Rise>
  )
}

export default function Workshop() {
  const [flash, setFlash] = useState<string | null>(null)

  // "Play a round" in the hero points here: light up the card it lands on.
  useLayoutEffect(() => {
    let timer = 0
    const onSelect = (e: Event) => {
      const card = e.target as HTMLElement
      setFlash(card.id)
      clearTimeout(timer)
      timer = window.setTimeout(() => setFlash(null), 1800)
    }
    window.addEventListener('project:highlight', onSelect)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('project:highlight', onSelect)
    }
  }, [])

  return (
    <section className="workshop" id="workshop" aria-labelledby="workshop-title">
      <Shards carry="obsidian" />

      <div className="ws-head">
        <Title id="workshop-title" lines={['from the', 'workshop']} />
        <Rise as="p" className="lede ws-lede" delay={360}>
          From a NASA hackathon to a backpack that lights up. The last one is playable.
        </Rise>
      </div>

      <ul className="ws-grid">
        {PROJECTS.map((p, i) => (
          <ProjectCard key={p.id} project={p} index={i} flash={flash === `project-${p.id}`} />
        ))}
      </ul>
    </section>
  )
}
