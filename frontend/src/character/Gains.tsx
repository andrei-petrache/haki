import { useMemo } from 'react'
import { formatDecimal } from '../format'
import { useI18n } from '../i18n/context'
import Body3D from './Body3D'
import { NAMES, levelOf } from './muscles'
import { useMuscles } from './useMuscles'

/** After today's workout: the muscles it grew, lit on the character. */
export default function Gains({ token }: { token: string }) {
  const { t } = useI18n()
  const loaded = useMuscles(token)
  const grown = useMemo(
    () =>
      loaded.kind === 'ok'
        ? loaded.character.muscles.filter((muscle) => muscle.today > 0).sort((a, b) => b.today - a.today)
        : [],
    [loaded],
  )
  const lit = useMemo(() => new Set(grown.map((muscle) => muscle.id)), [grown])
  // An extra of the summary: with nothing to show it stays out of the way
  if (loaded.kind !== 'ok' || grown.length === 0) return null
  return (
    <section className="gains" aria-labelledby="gains-title">
      <h3 id="gains-title">{t('body.grewToday')}</h3>
      <Body3D character={loaded.character} lit={lit} />
      <ul role="list">
        {grown.map((muscle) => {
          const { level } = levelOf(muscle.points)
          const rose = level > levelOf(Math.max(muscle.points - muscle.today, 0)).level
          return (
            <li key={muscle.id}>
              <span>{t(NAMES[muscle.id])}</span>
              {rose && <strong className="level-up">{t('body.levelUp', { level })}</strong>}
              <strong className="num">+{formatDecimal(muscle.today)}</strong>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
