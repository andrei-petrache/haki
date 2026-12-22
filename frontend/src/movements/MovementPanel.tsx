import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n/context'
import { VIEW, draw, repetition } from './figure'
import type { Phase } from './figure'
import type { MovementId } from './names'
import { TEXTS } from './texts'

const SECONDS = 3.6
const SLOW = 0.45
// A short set: the aura grows with each repetition, then it starts over
const POWER = [0.3, 0.5, 0.75, 1]

/** The aura's strength: it changes over the hold between two repetitions. */
function powerAt(reps: number, x: number): number {
  const now = POWER[reps % POWER.length]
  const next = POWER[(reps + 1) % POWER.length]
  return now + (next - now) * Math.max(0, (x - 0.88) / 0.12)
}

/** The drawn movement, repeating, with what works, how, and what to avoid. */
export default function MovementPanel({ id, name }: { id: MovementId; name: string }) {
  const { t, locale } = useI18n()
  const text = TEXTS[locale][id]
  const figure = useRef<SVGSVGElement>(null)
  // With reduced motion it waits, at the end pose, until asked
  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [slow, setSlow] = useState(false)
  const [phase, setPhase] = useState<Phase>(null)
  const at = useRef(0)
  const reps = useRef(0)

  // Painted outside React's render: about 60 pictures a second
  useEffect(() => {
    const svg = figure.current
    if (!svg) return
    if (!playing) {
      if (at.current === 0) svg.innerHTML = draw(id, 1, { time: 0.4 })
      return
    }
    let frame = 0
    let last = performance.now()
    let before = repetition(id, at.current).t
    const step = (now: number) => {
      const seconds = Math.min(50, now - last) / 1000
      const further = at.current + (seconds / SECONDS) * (slow ? SLOW : 1)
      if (further >= 1) reps.current += 1
      at.current = further % 1
      last = now
      const next = repetition(id, at.current)
      const sway = seconds > 0 ? Math.max(-1, Math.min(1, ((before - next.t) / seconds) * 0.6)) : 0
      before = next.t
      svg.innerHTML = draw(id, next.t, { sway, power: powerAt(reps.current, at.current), time: now / 1000 })
      setPhase(next.phase)
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [id, playing, slow])

  return (
    <div className="movement-panel">
      <div className="movement-stage">
        <svg ref={figure} viewBox={VIEW[id]} role="img" aria-label={t('movement.picture', { name })} />
        <p className="movement-phase" aria-hidden="true">
          {phase === 'effort' ? t('movement.breatheOut') : phase === 'return' ? t('movement.breatheIn') : '\u00a0'}
        </p>
        <div className="actions">
          <button type="button" className="secondary" onClick={() => setPlaying(!playing)}>
            {playing ? t('movement.pause') : t('movement.play')}
          </button>
          <button type="button" className="secondary" aria-pressed={slow} onClick={() => setSlow(!slow)}>
            {t('movement.slow')}
          </button>
        </div>
      </div>
      <div className="movement-text">
        <h4 className="overline">{t('movement.works')}</h4>
        <ul className="movement-muscles" role="list">
          {text.primary.map((muscle) => (
            <li key={muscle} className="main">
              {muscle}
            </li>
          ))}
          {text.secondary.map((muscle) => (
            <li key={muscle}>{muscle}</li>
          ))}
        </ul>
        <h4 className="overline">{t('movement.how')}</h4>
        <ol>
          {text.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <h4 className="overline">{t('movement.mistake')}</h4>
        <p>{text.mistake}</p>
      </div>
    </div>
  )
}
