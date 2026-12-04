import { lazy, Suspense, useEffect, useState } from 'react'
import Landing from './pages/Landing.jsx'

// The studio (camera + hand tracking code) is loaded only when someone opens it.
const Studio = lazy(() => import('./pages/Studio.jsx'))

// Hash routing keeps the site working on any static host and any sub-path (no server rewrites needed).
const routeFromHash = () => (window.location.hash.startsWith('#/studio') ? 'studio' : 'home')

export default function App() {
  const [route, setRoute] = useState(routeFromHash)
  useEffect(() => {
    const onHash = () => {
      setRoute(routeFromHash())
      if (routeFromHash() === 'studio') window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  if (route === 'studio') {
    return (
      <Suspense fallback={<div className="grid min-h-screen place-items-center text-mute">Opening the studio...</div>}>
        <Studio />
      </Suspense>
    )
  }
  return <Landing />
}
