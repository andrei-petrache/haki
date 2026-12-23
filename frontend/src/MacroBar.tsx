/**
 * What a food's energy is made of: protein, carbs and fat by their share of
 * the kcal (4, 4 and 9 per gram). Decoration: the grams beside it say it.
 */
export default function MacroBar({ protein, carbs, fat }: { protein: number; carbs: number; fat: number }) {
  if (protein + carbs + fat <= 0) return null
  return (
    <span className="macro-bar" aria-hidden="true">
      <span className="protein" style={{ flexGrow: protein * 4 }} />
      <span className="carbs" style={{ flexGrow: carbs * 4 }} />
      <span className="fat" style={{ flexGrow: fat * 9 }} />
    </span>
  )
}
