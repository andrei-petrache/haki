import { MEAL_TYPES } from './api'
import type { MealType } from './api'
import { useI18n } from './i18n/context'
import type { MessageKey } from './i18n/i18n'
import { MEAL_LABELS } from './logging'

/** A meal: four buttons, one pressed (new entries' meal, or an entry's). */
export default function MealPicker({
  meal,
  onChange,
  label = 'log.mealGroup',
}: {
  meal: MealType
  onChange: (meal: MealType) => void
  /** What the group is called, for a screen reader */
  label?: MessageKey
}) {
  const { t } = useI18n()
  return (
    <div className="segmented" role="group" aria-label={t(label)}>
      {MEAL_TYPES.map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={option === meal}
          onClick={() => onChange(option)}
        >
          {t(MEAL_LABELS[option])}
        </button>
      ))}
    </div>
  )
}
