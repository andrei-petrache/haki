import { useEffect, useRef } from 'react'
import type { MovementId } from './movements/names'

const SECONDS = 3.6

/** The movements that already made their entrance since the app opened */
const entered = new Set<MovementId>()

/**
 * The athlete doing one repetition as the screen opens, then holding the end
 * of it. Decoration only: nothing to read, and when the drawing does not load
 * its place stays empty. `bare` leaves out the floor and the aura, for a
 * ground that already has its own colour.
 */
export default function Athlete({
  id,
  bare = false,
  ink = false,
}: {
  id: MovementId
  bare?: boolean
  // Drawn in black ink, for a light ground
  ink?: boolean
}) {
  const figure = useRef<SVGSVGElement>(null)

  useEffect(() => {
    let frame = 0
    let gone = false
    let seen: ResizeObserver | undefined
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    // Apart from the app's own file, like the drawings in a workout
    import('./movements/figure').then(
      ({ VIEW, draw, repetition }) => {
        const svg = figure.current
        if (gone || !svg) return
        const begin = () => {
          svg.setAttribute('viewBox', VIEW[id])
          if (bare) {
            // As large as the whole repetition allows: around both ends of it
            svg.innerHTML = draw(id, 0, { bare, ink }) + draw(id, 1, { bare, ink })
            const { x, y, width, height } = svg.getBBox()
            svg.setAttribute('viewBox', [x - 3, y - 3, width + 6, height + 3].join(' '))
          }
          // Its entrance is for the first time, not for every way back here
          if (still || entered.has(id)) {
            svg.innerHTML = draw(id, 1, { power: 1, time: 0.4, bare, ink })
            return
          }
          entered.add(id)
          const start = performance.now()
          const step = (now: number) => {
            const seconds = (now - start) / 1000
            const { t, phase } = repetition(id, Math.min(1, seconds / SECONDS))
            // There once, and it stays there
            const held = phase === 'return' || seconds >= SECONDS
            svg.innerHTML = draw(id, held ? 1 : t, { power: 1, time: seconds, bare, ink })
            if (!held) frame = requestAnimationFrame(step)
          }
          frame = requestAnimationFrame(step)
        }
        // A page still loading is hidden, and nothing in it can be measured
        seen = new ResizeObserver(() => {
          if (!svg.clientHeight) return
          seen?.disconnect()
          begin()
        })
        seen.observe(svg)
      },
      () => {},
    )
    return () => {
      gone = true
      seen?.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [id, bare, ink])

  return <svg ref={figure} preserveAspectRatio={bare ? 'xMidYMax' : undefined} aria-hidden="true" />
}
