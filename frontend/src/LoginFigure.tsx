import { useEffect, useRef } from 'react'
import { WIDE, useMediaQuery } from './useMediaQuery'

const ID = 'deadlift'
const SECONDS = 3.6

/**
 * Beside the login form and the first steps of a new account, on a computer:
 * one heavy deadlift as it opens, then it stands there with the bar.
 * Decoration only: nothing to read, and when it does not load the page is
 * the form alone, as on a phone.
 */
export default function LoginFigure() {
  return useMediaQuery(WIDE) ? <Lifter /> : null
}

function Lifter() {
  const figure = useRef<SVGSVGElement>(null)

  useEffect(() => {
    let frame = 0
    let gone = false
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    // Apart from the app's own file, like the drawings in a workout
    import('./movements/figure').then(
      ({ VIEW, draw, repetition }) => {
        const svg = figure.current
        if (gone || !svg) return
        svg.setAttribute('viewBox', VIEW[ID])
        if (still) {
          svg.innerHTML = draw(ID, 1, { power: 1, time: 0.4 })
          return
        }
        const start = performance.now()
        const step = (now: number) => {
          const seconds = (now - start) / 1000
          const { t, phase } = repetition(ID, Math.min(1, seconds / SECONDS))
          // Up once, and it stays up
          const up = phase === 'return' || seconds >= SECONDS
          svg.innerHTML = draw(ID, up ? 1 : t, { power: 1, time: seconds })
          if (!up) frame = requestAnimationFrame(step)
        }
        frame = requestAnimationFrame(step)
      },
      () => {},
    )
    return () => {
      gone = true
      cancelAnimationFrame(frame)
    }
  }, [])

  return (
    <div className="login-figure" aria-hidden="true">
      <svg ref={figure} />
    </div>
  )
}
