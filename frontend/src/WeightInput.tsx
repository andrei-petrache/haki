import { maxWeightIn, stepWeight, weightStep } from './units'
import type { WeightUnit } from './units'
import Icon from './Icon'
import { useI18n } from './i18n/context'

/**
 * A weight field in the chosen unit, with − / + buttons for the smallest
 * plate pair (2.5 lb or 1.25 kg).
 *
 * The input keeps step="any", not the plate step: with step="2.5" the
 * browser marks 61 lb, or 132.28 lb for a saved 60 kg, as :invalid. The
 * buttons give the plate steps instead and never go below 0. They sit
 * outside the label, so the label still names the input.
 */
export default function WeightInput({
  value,
  unit,
  of,
  onChange,
  compact = false,
  placeholder,
}: {
  value: string
  unit: WeightUnit
  /**
   * In a table row: the label is a cell label, read out but shown only
   * where the row's CSS shows it (the column head says it on a desktop)
   */
  compact?: boolean
  /** Shown while blank: what the field stands for until typed */
  placeholder?: string
  /** What the weight belongs to, for the buttons' labels: "set 2 of exercise 1" */
  of: string
  onChange: (text: string) => void
}) {
  const { t, locale } = useI18n()
  const step = weightStep(unit)
  // 2.5 in English, 2,5 in Romanian
  const stepText = new Intl.NumberFormat(locale).format(step)
  const max = maxWeightIn(unit)
  // Blank with a suggestion showing: the buttons start from what it shows
  const base = value.trim() === '' && placeholder ? placeholder : value
  const current = Number(base)

  return (
    <div className="weight-input">
      <label>
        <span className={compact ? 'cell-label' : undefined}>{t('weight.label', { unit })}</span>
        <input
          type="number"
          inputMode="decimal"
          min={0}
          max={max}
          step="any"
          value={value}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      <button
        type="button"
        className="icon"
        aria-label={t('weight.decrease', { of, step: stepText, unit })}
        // Blank, 0 or not a number: there is nothing to take away
        disabled={!(current > 0)}
        onClick={() => onChange(stepWeight(base, unit, -1))}
      >
        <Icon name="minus" />
      </button>
      <button
        type="button"
        className="icon"
        aria-label={t('weight.increase', { of, step: stepText, unit })}
        disabled={current >= max}
        onClick={() => onChange(stepWeight(base, unit, 1))}
      >
        <Icon name="plus" />
      </button>
    </div>
  )
}
