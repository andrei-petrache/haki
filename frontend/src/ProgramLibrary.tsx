import { useState } from 'react'
import Glyph from './Glyph'
import { describeError } from './api'
import type { CatalogExercise } from './api'
import { catalogName } from './catalog'
import Icon from './Icon'
import { useI18n } from './i18n/context'
import { STARTERS, STARTER_WEEKS, addStarter, starterExercises } from './starterPrograms'
import type { Starter } from './starterPrograms'

/** Ready-made programs: open one to read its days, then make it yours. */
export default function ProgramLibrary({ token, onAdded }: { token: string; onAdded: (id: number) => void }) {
  const { t, locale } = useI18n()
  const [open, setOpen] = useState<Starter['name'] | null>(null)
  const [names, setNames] = useState<Map<string, CatalogExercise>>(new Map())
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function toggle(starter: Starter) {
    setError(null)
    setOpen(open === starter.name ? null : starter.name)
    if (open === starter.name) return
    // The names in the user's language come from the catalog
    starterExercises(token, starter, t).then(
      (found) => setNames((old) => new Map([...old, ...found])),
      (err) => setError(describeError(err)),
    )
  }

  async function add(starter: Starter) {
    setError(null)
    setAdding(true)
    try {
      onAdded((await addStarter(token, starter, locale, t)).id)
    } catch (err) {
      setError(describeError(err))
      setAdding(false)
    }
  }

  return (
    <section className="library">
      <h3><Glyph name="grid" />{t('library.programs')}</h3>
      <p className="muted">{t('starter.intro')}</p>
      <ul className="program-list" role="list">
        {STARTERS.map((starter) => {
          const isOpen = open === starter.name
          return (
            <li key={starter.name}>
              <button type="button" className="program-row starter" aria-expanded={isOpen} onClick={() => toggle(starter)}>
                <strong>{t(starter.name)}</strong>
                <span className="muted">{t('count.days', { count: starter.days.length })}</span>
                <Icon name="right" />
                <span className="muted about">{t(starter.about)}</span>
              </button>
              {isOpen && (
                <div className="library-open">
                  {starter.days.map((day) => (
                    <div key={day.name}>
                      <h4>{t(day.name)}</h4>
                      <ul role="list">
                        {day.exercises.map(([name, sets, reps]) => {
                          const item = names.get(name)
                          return (
                            <li key={name}>
                              <span>{item ? catalogName(item, locale) : '…'}</span>
                              <span className="muted nowrap">
                                {sets} × {reps}
                              </span>
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  ))}
                  <p className="muted small">{t('library.weeks', { weeks: STARTER_WEEKS })}</p>
                  {error && <p className="error">{error}</p>}
                  <button type="button" disabled={adding} onClick={() => void add(starter)}>
                    {adding ? t('app.loading') : t('library.use')}
                  </button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
