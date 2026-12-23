import { useState } from 'react'
import type { CSSProperties } from 'react'
import { WeekCuts } from './HomeSide'
import CharacterView from './character/CharacterView'
import ProgressView from './ProgressView'
import RankEmblem from './RankEmblem'
import { WeekView } from './Week'
import { WeightCard, WeightView } from './Weight'
import type { Progress } from './api'
import { localDateString } from './format'
import { useI18n } from './i18n/context'
import { RANKS, rankOf } from './rank'
import { useConsent } from './useConsent'
import { useProgress } from './useProgress'
import type { WeightUnit } from './units'

/** The rank, on paper: its emblem, the twelve weeks it counts, the ladder. */
function RankHero({ weeks }: { weeks: Progress['weeks'] }) {
  const { t } = useI18n()
  const { level, weeksTrained, next } = rankOf(weeks)
  const name = level === null ? t('rank.none') : t(RANKS[level].name)
  return (
    <section className="rank-hero" aria-labelledby="rank-name">
      <div className="rank-hero-emblem">
        <RankEmblem level={level} />
      </div>
      <div className="rank-hero-text">
        <p>{t('rank.title')}</p>
        <h2 id="rank-name" style={{ '--letters': Math.max(...name.split(' ').map((word) => word.length)) } as CSSProperties}>
          {name}
        </h2>
        <WeekCuts weeks={weeks} />
        <p>
          <strong>
            {next ? t('rank.next', { count: next.missing, rank: t(RANKS[next.level].name) }) : t('rank.top')}
          </strong>
        </p>
        <p className="rank-rule">{t('rank.rule')}</p>
      </div>
      <ol className="rank-ladder">
        {RANKS.map((rank, index) => (
          <li
            key={rank.name}
            className={weeksTrained >= rank.from ? 'reached' : undefined}
            aria-current={index === level ? 'true' : undefined}
          >
            <RankEmblem level={index} />
            <strong>{t(rank.name)}</strong>
            <span>{t('rank.needs', { count: rank.from })}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

function Training({ token, unit }: { token: string; unit: WeightUnit }) {
  const { t } = useI18n()
  const loaded = useProgress(token)
  if (loaded.kind === 'loading') return <p className="muted">{t('app.loading')}</p>
  if (loaded.kind === 'error') return <p className="error">{loaded.message}</p>
  return (
    <>
      <RankHero weeks={loaded.progress.weeks} />
      <ProgressView progress={loaded.progress} unit={unit} />
    </>
  )
}

/** Body weight: today's weigh-in, then the chart, both only with the consent. */
function Body({ token, unit }: { token: string; unit: WeightUnit }) {
  const [version, setVersion] = useState(0)
  const consent = useConsent(token, version)
  return (
    <div className="body-page">
      <WeightCard token={token} day={localDateString()} unit={unit} onChange={() => setVersion((v) => v + 1)} />
      {consent.kind === 'ok' && consent.status.valid && <WeightView key={version} token={token} unit={unit} />}
    </div>
  )
}

const VIEWS = [
  { view: 'character', label: 'body.title' },
  { view: 'training', label: 'progress.training' },
  { view: 'week', label: 'progress.week' },
  { view: 'body', label: 'weight.title' },
] as const

/** Progress, one question at a time: the character, strength and rank, the week, the body. */
export default function ProgressPage({ token, unit }: { token: string; unit: WeightUnit }) {
  const { t } = useI18n()
  const [view, setView] = useState<(typeof VIEWS)[number]['view']>('character')
  return (
    <div className="page progress-page">
      <nav className="sub-tabs" aria-label={t('progress.views')}>
        {VIEWS.map((item) => (
          <button
            key={item.view}
            type="button"
            aria-current={view === item.view ? 'page' : undefined}
            onClick={() => setView(item.view)}
          >
            {t(item.label)}
          </button>
        ))}
      </nav>
      {view === 'character' && <CharacterView token={token} />}
      {view === 'training' && <Training token={token} unit={unit} />}
      {view === 'week' && <WeekView token={token} unit={unit} />}
      {view === 'body' && <Body token={token} unit={unit} />}
    </div>
  )
}
