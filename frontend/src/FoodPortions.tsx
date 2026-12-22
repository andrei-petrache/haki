import { useRef, useState } from 'react'
import { createPortion, deletePortion, describeError, updatePortion } from './api'
import type { Food, Portion, PortionInput } from './api'
import { formatDecimal } from './format'
import { useI18n } from './i18n/context'
import { MAX_GRAMS } from './logging'
import { portionLabel } from './portions'

/** The API's limits on a portion of the user's own. */
const MAX_NAME = 50

/**
 * Name an amount, check its grams, and save it: the form for a new
 * portion and for changing one. The API's error (a name taken, 20 already)
 * stays here.
 */
function PortionForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: Portion
  submitLabel: string
  onSubmit: (portion: PortionInput) => Promise<void>
  onCancel?: () => void
}) {
  const { t } = useI18n()
  const [name, setName] = useState(initial?.name ?? '')
  const [grams, setGrams] = useState(initial ? String(initial.grams) : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setError(null)
    setBusy(true)
    try {
      await onSubmit({ name: name.trim(), grams: Number(grams) })
      if (!initial) {
        setName('')
        setGrams('')
      }
    } catch (err) {
      setError(describeError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="food-form portion-form"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <fieldset className="nutrients">
        <label>
          {t('portions.name')}
          <input
            value={name}
            placeholder={t('portions.namePlaceholder')}
            onChange={(event) => setName(event.target.value)}
            required
            maxLength={MAX_NAME}
          />
        </label>
        <label>
          {t('portions.grams')}
          <input
            type="number"
            inputMode="decimal"
            min={0.1}
            max={MAX_GRAMS}
            step="any"
            required
            value={grams}
            onChange={(event) => setGrams(event.target.value)}
          />
        </label>
      </fieldset>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button type="submit" className={initial ? undefined : 'secondary'} disabled={busy}>
          {busy ? t('common.saving') : submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="link" onClick={onCancel}>
            {t('common.cancel')}
          </button>
        )}
      </div>
    </form>
  )
}

/**
 * A food's portions, under its edit form: the user's own can be added,
 * changed and deleted; the catalog's are listed as they are. Entries keep
 * their grams and the name they were counted in, whatever changes here.
 */
export default function FoodPortions({ token, food, onChanged }: { token: string; food: Food; onChanged: () => void }) {
  const { t, locale } = useI18n()
  const [editingId, setEditingId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  // One deletion at a time: a second tap while it goes does nothing
  const [deletingId, setDeletingId] = useState<number | null>(null)
  // Deleted ones go from the list at once, not when the food comes back
  const [gone, setGone] = useState<number[]>([])
  // Focus stays in the section: on the heading after a deletion, on the
  // portion's Edit after its form closes
  const headingRef = useRef<HTMLHeadingElement>(null)
  const focusEdit = useRef<number | null>(null)
  const portions = food.portions ?? []
  const own = portions.filter((p): p is Portion & { id: number } => p.id !== null && !gone.includes(p.id))
  const catalog = portions.filter((p) => p.id === null)

  async function remove(portion: Portion & { id: number }) {
    if (deletingId !== null) return
    setError(null)
    setDeletingId(portion.id)
    try {
      await deletePortion(token, food.id, portion.id)
      setGone((ids) => [...ids, portion.id])
      headingRef.current?.focus()
      onChanged()
    } catch (err) {
      setError(`${portion.name}: ${describeError(err)}`)
    } finally {
      setDeletingId(null)
    }
  }

  function closeForm(id: number) {
    focusEdit.current = id
    setEditingId(null)
  }

  return (
    <section className="panel food-portions" aria-labelledby={`portions-${food.id}`}>
      <h3 id={`portions-${food.id}`} className="overline" ref={headingRef} tabIndex={-1}>
        {t('portions.title')}
      </h3>
      <p className="muted small">{t('portions.note')}</p>
      {own.length > 0 && (
        <ul className="rows">
          {own.map((portion) =>
            portion.id === editingId ? (
              <li key={portion.id}>
                <PortionForm
                  initial={portion}
                  submitLabel={t('common.save')}
                  onSubmit={async (input) => {
                    await updatePortion(token, food.id, portion.id, input)
                    closeForm(portion.id)
                    onChanged()
                  }}
                  onCancel={() => closeForm(portion.id)}
                />
              </li>
            ) : (
              <li key={portion.id}>
                <span className="grow">
                  {portionLabel(portion, 1, locale)} = {formatDecimal(portion.grams)} g
                </span>
                <button
                  type="button"
                  className="link"
                  ref={(element) => {
                    if (element && focusEdit.current === portion.id) {
                      focusEdit.current = null
                      element.focus()
                    }
                  }}
                  aria-label={t('portions.edit', { name: portion.name })}
                  onClick={() => setEditingId(portion.id)}
                >
                  {t('common.edit')}
                </button>
                <button
                  type="button"
                  className="link danger"
                  disabled={deletingId !== null}
                  aria-label={t('portions.delete', { name: portion.name })}
                  onClick={() => void remove(portion)}
                >
                  {t('common.delete')}
                </button>
              </li>
            ),
          )}
        </ul>
      )}
      {error && <p className="error">{error}</p>}
      <PortionForm
        submitLabel={t('portions.add')}
        onSubmit={async (input) => {
          await createPortion(token, food.id, input)
          onChanged()
        }}
      />
      {catalog.length > 0 && (
        <p className="muted small">
          {t('portions.catalog', {
            list: catalog.map((p) => `${portionLabel(p, 1, locale)} = ${formatDecimal(p.grams)} g`).join(', '),
          })}
        </p>
      )}
    </section>
  )
}
