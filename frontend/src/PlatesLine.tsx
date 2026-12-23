import { formatNumber } from './i18n/i18n'
import { useI18n } from './i18n/context'
import { platesFor } from './plates'
import type { WeightUnit } from './units'

/** "Each side: 25 + 15 · 20 kg bar" for the weight in the field; nothing when it cannot be loaded. */
export function PlatesLine({ weight, unit }: { weight: string | undefined; unit: WeightUnit }) {
  const { t } = useI18n()
  const load = platesFor(Number((weight ?? '').replace(',', '.')), unit)
  if (!load) return null

  const bar = `${load.bar} ${unit}`
  return (
    <p className="plates">
      {load.perSide.length === 0
        ? t('plates.barOnly', { bar })
        : t('plates.perSide', { plates: load.perSide.map((plate) => formatNumber(plate)).join(' + '), bar })}
    </p>
  )
}
