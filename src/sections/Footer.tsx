import { Rise, Split } from '../engine/Reveal'
import { ROW } from '../engine/spring'
import { Logo } from '../components/Masthead'
import { Arrow, Cta, Parallax, Sigil, Title } from '../components/Shared'
import { LINKS, NAV } from '../data'
import doomMask from '../media/doom-mask.svg'
import { follow, url } from '../router'

/** The masthead's links, with the way home first; this section is the contact. */
const FOOT_NAV = [{ label: 'home', href: '/' }, ...NAV.filter((l) => l.href !== '#contact')]

export default function Footer() {
  return (
    <section className="footer" id="contact" aria-labelledby="footer-title">
      <div className="ft-panel" aria-hidden="true" />

      <div className="ft-figure" aria-hidden="true">
        <Parallax from={60} to={0} start="top_bottom" end="bottom_bottom" className="ft-figure-layer">
          <div className="ft-device">
            <Sigil className="ft-sigil" />
            <img src={doomMask} alt="" width={1024} height={1024} loading="lazy" decoding="async" className="ft-doom-art" />
            <span className="ft-eyes" />
          </div>
        </Parallax>
      </div>

      <Rise className="ft-logo" delay={120} fadeOnly>
        <Logo />
      </Rise>

      <Title id="footer-title" lines={['keep', 'building']} className="ft-title" />

      <nav className="ft-nav" aria-label="Footer">
        <ul>
          {FOOT_NAV.map((l, i) => (
            <li key={l.label}>
              <a
                href={url(l.href)}
                onClick={(e) => follow(l.href, e)}
              >
                <Split text={l.label} by="letters" stagger={22} config={ROW} gap="0" delay={260 + i * 80} />
                <span className="ft-nav-arrow">
                  <Arrow />
                </span>
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <Rise className="ft-copy" delay={640}>
        © 2026 Hadi Haidar. Built in Kuwait, deployed by GitHub Actions.
      </Rise>
      <Rise className="ft-cta-wrap" delay={720}>
        <Cta href={`mailto:${LINKS.email}`} label="write to me" className="ft-cta" />
      </Rise>
      <Rise as="ul" className="ft-socials" delay={800}>
        <li className="ft-email"><a href={`mailto:${LINKS.email}`}>{LINKS.email}</a></li>
        <li>
          <a href={LINKS.github} target="_blank" rel="noreferrer">github</a>
        </li>
        <li>
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault()
              window.scrollTo({ top: 0 })
            }}
          >
            top
          </a>
        </li>
      </Rise>
    </section>
  )
}
