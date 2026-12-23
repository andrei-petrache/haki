import { useState } from 'react'
import Glyph from './Glyph'
import { describeError } from './api'
import type { CatalogFood, MealType } from './api'
import { catalogName } from './catalog'
import { formatKcal, localDateString } from './format'
import Icon from './Icon'
import { useI18n } from './i18n/context'
import { MEAL_LABELS } from './logging'
import { MENUS, MENU_KCAL, MENU_MEALS, menuFoods, scaleMenu, takeMenu } from './menus'
import type { Menu, Scaled } from './menus'

/** Ready-made days of eating: open one, choose its calories, use it today or keep its meals. */
export default function MenuLibrary({ token, onSaved }: { token: string; onSaved: () => void }) {
  const { t, locale } = useI18n()
  const [open, setOpen] = useState<Menu['name'] | null>(null)
  const [foods, setFoods] = useState<Map<string, CatalogFood>>(new Map())
  const [kcal, setKcal] = useState(2000)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  function toggle(menu: Menu) {
    setError(null)
    setDone(null)
    setOpen(open === menu.name ? null : menu.name)
    if (open === menu.name) return
    menuFoods(token, menu, t).then(
      (found) => setFoods((old) => new Map([...old, ...found])),
      (err) => setError(describeError(err)),
    )
  }

  async function take(menu: Menu, meals: Scaled, day: string | null) {
    setError(null)
    setDone(null)
    setBusy(true)
    try {
      await takeMenu(token, menu, meals, kcal, day, locale, t, (meal: MealType) => t(MEAL_LABELS[meal]))
      setDone(t(day ? 'menu.logged' : 'menu.kept'))
      onSaved()
    } catch (err) {
      setError(describeError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="library">
      <h3><Glyph name="grid" />{t('menu.title')}</h3>
      <p className="muted">{t('menu.intro')}</p>
      <ul className="program-list" role="list">
        {MENUS.map((menu) => {
          const isOpen = open === menu.name
          const scaled = isOpen ? scaleMenu(menu, foods, kcal) : null
          const ready = MENU_MEALS.every((meal) => menu.meals[meal].every(([name]) => foods.has(name)))
          return (
            <li key={menu.name}>
              <button type="button" className="program-row starter" aria-expanded={isOpen} onClick={() => toggle(menu)}>
                <strong>{t(menu.name)}</strong>
                <span />
                <Icon name="right" />
                <span className="muted about">{t(menu.about)}</span>
              </button>
              {scaled && (
                <div className="library-open">
                  <div className="segmented" role="group" aria-label={t('menu.calories')}>
                    {MENU_KCAL.map((option) => (
                      <button key={option} type="button" aria-pressed={option === kcal} onClick={() => setKcal(option)}>
                        {option}
                      </button>
                    ))}
                  </div>
                  {!ready && !error && <p className="muted">{t('app.loading')}</p>}
                  {ready && (
                    <>
                      <p>
                        <strong>{formatKcal(scaled.kcal)} kcal</strong>{' '}
                        <span className="muted">{t('menu.protein', { grams: String(Math.round(scaled.protein)) })}</span>
                      </p>
                      {MENU_MEALS.map((meal) => (
                        <div key={meal}>
                          <h4>
                            {t(MEAL_LABELS[meal])} <span className="muted">{formatKcal(scaled.mealKcal(meal))} kcal</span>
                          </h4>
                          <ul role="list">
                            {scaled.meals[meal].map(({ food, grams }) => (
                              <li key={food.id}>
                                <span>{catalogName(food, locale)}</span>
                                <span className="muted nowrap">{grams} g</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                      <button type="button" disabled={busy} onClick={() => void take(menu, scaled.meals, localDateString())}>
                        {busy ? t('app.loading') : t('menu.useToday')}
                      </button>
                      <button type="button" className="secondary" disabled={busy} onClick={() => void take(menu, scaled.meals, null)}>
                        {t('menu.keep')}
                      </button>
                    </>
                  )}
                  {error && <p className="error">{error}</p>}
                  <p role="status" className={done ? 'notice' : undefined}>
                    {done}
                  </p>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      <p className="muted small">{t('menu.note')}</p>
    </section>
  )
}
