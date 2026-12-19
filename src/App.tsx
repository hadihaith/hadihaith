import { Suspense, lazy, useEffect, useRef } from 'react'
import { follow, useRoute } from './router'
import { PAGE_META, canonical } from './routes'

const Home = lazy(() => import('./pages/Home'))
const Journey = lazy(() => import('./pages/Journey'))
const Gallery = lazy(() => import('./pages/Gallery'))
const Certificates = lazy(() => import('./pages/Certificates'))

const PAGES = { '/': Home, '/journey': Journey, '/certificates': Certificates, '/gallery': Gallery }

export default function App() {
  const route = useRoute()
  const Page = PAGES[route]
  // Counts page changes, so each one (never the first load) gets a fresh visor opening over it.
  const turns = useRef({ route, count: 0 })
  if (turns.current.route !== route) turns.current = { route, count: turns.current.count + 1 }
  const skipTarget = route === '/' ? '#season' : '#page-content'

  // The title, description and canonical URL follow the page, matching what the build wrote into its HTML.
  useEffect(() => {
    const meta = PAGE_META[route]
    document.title = meta.title
    document.querySelector('meta[name="description"]')?.setAttribute('content', meta.description)
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', canonical(route))
  }, [route])

  return (
    <>
      <a className="skip" href={skipTarget} onClick={route === '/' ? (e) => follow(skipTarget, e, { focus: true }) : undefined}>
        Skip to content
      </a>
      <main id="main" tabIndex={-1} key={route}>
        <Suspense fallback={<div className="placeholder-light" aria-hidden="true" />}>
          <Page />
        </Suspense>
      </main>
      {turns.current.count > 0 && <span key={`visor-${turns.current.count}`} className="visor" aria-hidden="true" />}
    </>
  )
}
