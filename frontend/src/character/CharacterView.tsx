import { useMemo, useState } from 'react'
import type { MusclePoints, Muscles } from '../api'
import { formatDecimal } from '../format'
import { useI18n } from '../i18n/context'
import type { MessageKey } from '../i18n/i18n'
import Body3D from './Body3D'
import { GROUPS, NAMES, levelOf } from './muscles'
import type { MuscleId } from './muscles'
import { useMuscles } from './useMuscles'
import { Badges, HunterRules, HunterStats, HunterStatus } from '../HunterPanel'
import { useHunter } from '../useHunter'

/** Days without a workout that cost nothing (REST_DAYS in app/muscles.py). */
const REST_DAYS = 3

/** Below this the surplus does not show. */
const LEAN = 0.08

function shapeOf(fat: number): MessageKey {
  if (fat < LEAN) return 'body.lean'
  if (fat < 0.35) return 'body.soft'
  return fat < 0.7 ? 'body.round' : 'body.heavy'
}

/** What training and food do to the body now, in two lines. */
function State({ character }: { character: Muscles }) {
  const { t } = useI18n()
  const rest = character.rest_days
  const losing = rest !== null && rest > REST_DAYS
  const surplus = character.fat >= LEAN
  return (
    <div className="character-state">
      <p className={losing ? 'losing' : undefined}>
        {rest === null && t('body.asleep')}
        {rest === 0 && t('body.grewToday')}
        {rest !== null && rest > 0 && t(losing ? 'body.losing' : 'body.resting', { count: rest })}
      </p>
      <p>
        <strong>{t(shapeOf(character.fat))}</strong>
        {surplus && character.fat_change >= 0.01 && ` ${t('body.fatUp')}`}
        {surplus && character.fat_change <= -0.01 && ` ${t('body.fatDown')}`}
      </p>
      <p className="muted">
        {character.days_logged === 0
          ? t('body.noFood')
          : t('body.balanced', { count: character.days_logged, balanced: character.days_balanced })}
      </p>
    </div>
  )
}

function Chosen({ muscle, onClose }: { muscle: MusclePoints; onClose: () => void }) {
  const { t } = useI18n()
  const { level, progress, missing } = levelOf(muscle.points)
  const lost = muscle.earned - muscle.points
  return (
    <div className="chosen-muscle" role="status">
      <h3>{t(NAMES[muscle.id])}</h3>
      <p className="chosen-level">
        <span>{t('body.level')}</span> <strong>{level}</strong>
      </p>
      <span className="level-bar" aria-hidden="true">
        <span style={{ width: `${progress * 100}%` }} />
      </span>
      <p>{t('body.toNext', { points: formatDecimal(missing), level: level + 1 })}</p>
      <p>
        {muscle.recent > 0
          ? t('body.recent', { points: formatDecimal(muscle.recent) })
          : t(muscle.earned > 0 ? 'body.idle' : 'body.never')}
      </p>
      {lost >= 0.05 && <p className="losing">{t('body.lost', { points: formatDecimal(lost) })}</p>}
      <button type="button" className="secondary" onClick={onClose}>
        {t('body.whole')}
      </button>
    </div>
  )
}

function Row({ muscle, chosen, onChoose }: { muscle: MusclePoints; chosen: boolean; onChoose: () => void }) {
  const { t } = useI18n()
  const { level, progress } = levelOf(muscle.points)
  return (
    <li>
      <button type="button" aria-pressed={chosen} onClick={onChoose}>
        <span className="muscle-name">{t(NAMES[muscle.id])}</span>
        {muscle.fading ? (
          <span className="muscle-change losing">{t('body.fading')}</span>
        ) : (
          muscle.recent > 0 && <span className="muscle-change">+{formatDecimal(muscle.recent)}</span>
        )}
        <strong className="num">
          <span className="visually-hidden">{t('body.level')} </span>
          {level}
        </strong>
        <span className="level-bar" aria-hidden="true">
          <span style={{ width: `${progress * 100}%` }} />
        </span>
      </button>
    </li>
  )
}

/** The character: the body the logs have built, each muscle with its level. */
export default function CharacterView({ token }: { token: string }) {
  const { t } = useI18n()
  const loaded = useMuscles(token)
  const hunter = useHunter(token)
  const [chosen, setChosen] = useState<MuscleId | null>(null)
  const lit = useMemo(() => new Set(chosen ? [chosen] : []), [chosen])
  if (loaded.kind === 'loading') return <p className="muted">{t('app.loading')}</p>
  if (loaded.kind === 'error') return <p className="error">{loaded.message}</p>
  const { character } = loaded
  const byId = new Map(character.muscles.map((muscle) => [muscle.id, muscle]))
  const muscle = chosen && byId.get(chosen)

  return (
    <div className="character">
      <HunterStatus hunter={hunter} />
      {hunter && <HunterStats hunter={hunter} />}
      {hunter && <Badges hunter={hunter} />}
      <section id="character-stage" className="character-stage" aria-labelledby="character-title">
        <Body3D character={character} lit={lit} focus={chosen} onPick={setChosen} />
        <div className="character-words">
          {muscle ? (
            <Chosen muscle={muscle} onClose={() => setChosen(null)} />
          ) : (
            <>
              <h2 id="character-title">
                {t('body.title')}
              </h2>
              <State character={character} />
            </>
          )}
        </div>
      </section>

      <div className="muscle-groups">
        {GROUPS.map((group) => (
          <section key={group.name} aria-label={t(group.name)}>
            <h3>{t(group.name)}</h3>
            <ul role="list">
              {group.muscles.map((id) => {
                const item = byId.get(id)
                return (
                  item && (
                    <Row
                      key={id}
                      muscle={item}
                      chosen={id === chosen}
                      onChoose={() => {
                        setChosen(id === chosen ? null : id)
                        document.getElementById('character-stage')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
                      }}
                    />
                  )
                )
              })}
            </ul>
          </section>
        ))}
      </div>

      {character.unknown.length > 0 && (
        <p className="muted small">{t('body.unknown', { names: character.unknown.join(', ') })}</p>
      )}
      {hunter && <HunterRules />}
      <details className="character-rules">
        <summary>{t('body.rules')}</summary>
        <ul>
          <li>{t('body.ruleGain')}</li>
          <li>{t('body.ruleFood')}</li>
          <li>{t('body.ruleRest')}</li>
          <li>{t('body.ruleFat')}</li>
          <li>{t('body.ruleNote')}</li>
        </ul>
      </details>
    </div>
  )
}
