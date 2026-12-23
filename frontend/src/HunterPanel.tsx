import type { BadgeId, Hunter, QuestId, StatId } from './api'
import Glyph from './Glyph'
import Icon from './Icon'
import crest from './art/dash/crest.webp'
import { useI18n } from './i18n/context'
import type { MessageKey } from './i18n/i18n'
import { formatKcal } from './format'
import { RANKS, rankFor } from './rank'
import { useHunter } from './useHunter'

function greeting(hour: number): MessageKey {
  if (hour < 5 || hour >= 18) return 'hunter.evening'
  return hour < 12 ? 'hunter.morning' : 'hunter.afternoon'
}

/** Who you are by now, over the night scene: rank, level, XP, days in a row. */
export function HunterStatus({ hunter, onOpen }: { hunter: Hunter | null; onOpen?: () => void }) {
  const { t } = useI18n()
  // Its place is kept, so that nothing under it moves when it comes
  if (!hunter) return <section className="hunter" aria-hidden="true" />
  const { level } = rankFor(hunter.weeks_trained)
  return (
    <section className="hunter" aria-labelledby="hunter-level">
      <p className="hunter-hello">{t(greeting(new Date().getHours()))}</p>
      <div className="hunter-id">
        <img className="emblem crest" src={crest} alt="" width="132" height="136" />
        <div>
          <h2 id="hunter-level">{t('hunter.level', { level: hunter.level })}</h2>
          <p className="hunter-rank">{level === null ? t('rank.none') : t('rank.name', { rank: RANKS[level].id })}</p>
        </div>
      </div>
      <div className="hunter-xp">
        <span className="xp-bar" aria-hidden="true">
          <span style={{ width: `${(100 * hunter.level_xp) / hunter.level_goal}%` }} />
        </span>
        <p>
          <strong>
            {formatKcal(hunter.level_xp)} / {formatKcal(hunter.level_goal)} XP
          </strong>
          {hunter.today_xp > 0 && <span className="xp-today">{t('hunter.today', { xp: hunter.today_xp })}</span>}
        </p>
      </div>
      <p className="hunter-streak">
        <Icon name="flame" />
        {t('hunter.streak', { count: hunter.streak })}
      </p>
      {onOpen && (
        <button type="button" className="hunter-open" onClick={onOpen}>
          {t('hunter.open')}
          <Icon name="right" />
        </button>
      )}
    </section>
  )
}

/** After a workout: what the day has given so far, and the level it goes to. */
export function XpToday({ token }: { token: string }) {
  const { t } = useI18n()
  const hunter = useHunter(token)
  if (!hunter || hunter.today_xp === 0) return null
  return (
    <div className="hud xp-earned">
      <strong>{t('hunter.today', { xp: hunter.today_xp })}</strong>
      <span>{t('hunter.level', { level: hunter.level })}</span>
      <span className="xp-bar" aria-hidden="true">
        <span style={{ width: `${(100 * hunter.level_xp) / hunter.level_goal}%` }} />
      </span>
      <span className="muted small">
        {t('hunter.toNext', { xp: formatKcal(hunter.level_goal - hunter.level_xp), level: hunter.level + 1 })}
      </span>
    </div>
  )
}

const QUESTS: Record<QuestId, MessageKey> = {
  workout: 'quest.workout',
  meals: 'quest.meals',
  protein: 'quest.protein',
  week: 'quest.week',
}

/** Today's quests and the week's, each ticked by what is logged. */
export function Quests({ hunter }: { hunter: Hunter | null }) {
  const { t } = useI18n()
  if (!hunter) return null
  return (
    <section className="hud quests" aria-labelledby="quests-title">
      <div className="hud-head">
        <h2 id="quests-title">
          <Glyph name="star" />
          {t('quest.title')}
        </h2>
        <span className="num">
          {hunter.quests.filter((quest) => quest.done).length}/{hunter.quests.length}
        </span>
      </div>
      <ul role="list">
        {hunter.quests.map((quest) => (
          <li key={quest.id} className={quest.done ? 'done' : undefined}>
            <span className="quest-tick">{quest.done && <Icon name="check" />}</span>
            <span className="grow">
              {t(QUESTS[quest.id])}
              {quest.done && <span className="visually-hidden"> {t('quest.done')}</span>}
              {!quest.done && quest.goal > 1 && (
                <span className="muted small">
                  {' '}
                  {quest.id === 'protein' ? `${quest.value}% / ${quest.goal}%` : `${quest.value}/${quest.goal}`}
                </span>
              )}
            </span>
            <span className="quest-xp">+{quest.xp} XP</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

const STATS: { id: StatId; name: MessageKey; from: MessageKey }[] = [
  { id: 'strength', name: 'stat.strength', from: 'stat.strengthFrom' },
  { id: 'endurance', name: 'stat.endurance', from: 'stat.enduranceFrom' },
  { id: 'consistency', name: 'stat.consistency', from: 'stat.consistencyFrom' },
  { id: 'discipline', name: 'stat.discipline', from: 'stat.disciplineFrom' },
]

/** The four stats, each with where it comes from. */
export function HunterStats({ hunter }: { hunter: Hunter }) {
  const { t } = useI18n()
  return (
    <section className="hud stats" aria-labelledby="stats-title">
      <div className="hud-head">
        <h2 id="stats-title"><Glyph name="bolt" />{t('stat.title')}</h2>
      </div>
      <dl>
        {STATS.map((stat) => (
          <div key={stat.id}>
            <dt>{t(stat.name)}</dt>
            <dd>{hunter.stats[stat.id]}</dd>
            <dd className="xp-bar" aria-hidden="true">
              <span style={{ width: `${hunter.stats[stat.id]}%` }} />
            </dd>
            <dd className="muted small">{t(stat.from)}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

const BADGES: Record<BadgeId, { name: MessageKey; icon: 'workouts' | 'progress' | 'flame' | 'profile' | 'today' | 'foods' }> = {
  workouts: { name: 'badge.workouts', icon: 'workouts' },
  volume: { name: 'badge.volume', icon: 'progress' },
  records: { name: 'badge.records', icon: 'profile' },
  streak: { name: 'badge.streak', icon: 'flame' },
  weeks: { name: 'badge.weeks', icon: 'today' },
  meals: { name: 'badge.meals', icon: 'foods' },
}

/** The badges, in five metals; the next step says what it takes. */
export function Badges({ hunter }: { hunter: Hunter }) {
  const { t } = useI18n()
  return (
    <section className="hud" aria-labelledby="badges-title">
      <div className="hud-head">
        <h2 id="badges-title"><Glyph name="trophy" />{t('badge.title')}</h2>
      </div>
      <ul role="list" className="badges">
        {hunter.badges.map((badge) => (
          <li key={badge.id} className={`badge step-${badge.step}`}>
            <span className="badge-metal" aria-hidden="true">
              <Icon name={BADGES[badge.id].icon} />
              <strong>{badge.reached ?? badge.next}</strong>
            </span>
            <strong>{t(BADGES[badge.id].name)}</strong>
            <span className="muted small">
              {badge.next === null ? t('badge.all') : t('badge.next', { value: formatKcal(badge.value), next: formatKcal(badge.next) })}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** How XP, the rank and the stats are counted, in plain words. */
export function HunterRules() {
  const { t } = useI18n()
  return (
    <details className="character-rules">
      <summary>{t('hunter.rules')}</summary>
      <ul>
        <li>{t('hunter.ruleWorkout')}</li>
        <li>{t('hunter.ruleMeals')}</li>
        <li>{t('hunter.ruleWeek')}</li>
        <li>{t('rank.rule')}</li>
        <li>{t('hunter.ruleRest')}</li>
      </ul>
    </details>
  )
}
