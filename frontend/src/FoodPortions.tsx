import { useRef, useState } from 'react'
import { createPortion, deletePortion, describeError, updatePortion } from './api'
import type { Food, Portion, PortionInput } from './api'
import { formatDecimal } from './format'
import { useI18n } from './i18n/context'
import { MAX_GRAMS } from './logging'
import { portionLabel } from './portions'

/** The API's limits on a portion of the user's own. */
const MAX_NAME = 50

/** What a portion form holds while it is typed in. */
export type PortionFields = { name: string; grams: string }

/**
 * Kept by the page, so a form that goes (the window crosses the width where
 * the list and the food sit side by side, another food is opened) comes
 * back as it was left: which portion was being changed and what was typed.
 * The new portion's form is 'new', a portion's own its id.
 */
export type PortionsDraft = { editingId: number | null; forms: Record<string, PortionFields> }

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
  draft,
  onDraft,
}: {
  initial?: Portion
  submitLabel: string
  onSubmit: (portion: PortionInput) => Promise<void>
  onCancel?: () => void
  draft?: PortionFields
  // Each change, and null once it is saved
  onDraft?: (fields: PortionFields | null) => void
}) {
  const { t } = useI18n()
  const [name, setName] = useState(draft?.name ?? initial?.name ?? '')
  const [grams, setGrams] = useState(draft?.grams ?? (initial ? String(initial.grams) : ''))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setError(null)
    setBusy(true)
    try {
      await onSubmit({ name: name.trim(), grams: Number(grams) })
      onDraft?.(null)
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
            onChange={(event) => {
              setName(event.target.value)
              onDraft?.({ name: event.target.value, grams })
            }}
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
            onChange={(event) => {
              setGrams(event.target.value)
              onDraft?.({ name, grams: event.target.value })
            }}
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
export default function FoodPortions({
  token,
  food,
  onChanged,
  draft,
  onDraft,
}: {
  token: string
  food: Food
  onChanged: () => void
  draft?: PortionsDraft
  onDraft?: (draft: PortionsDraft) => void
}) {
  const { t, locale } = useI18n()
  const [editingId, setEditingIdState] = useState<number | null>(draft?.editingId ?? null)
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
  const forms = draft?.forms ?? {}

  /** Tell the page what is open and typed, after any change. */
  function report(nextEditing: number | null, key: string | null, fields?: PortionFields | null) {
    const nextForms = { ...forms }
    if (key !== null) {
      if (fields) nextForms[key] = fields
      else delete nextForms[key]
    }
    onDraft?.({ editingId: nextEditing, forms: nextForms })
  }

  function setEditingId(id: number | null) {
    setEditingIdState(id)
    report(id, null)
  }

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
    setEditingIdState(null)
    report(null, String(id), null)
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
                  draft={forms[String(portion.id)]}
                  onDraft={(fields) => {
                    if (fields) report(editingId, String(portion.id), fields)
                  }}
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
        draft={forms.new}
        onDraft={(fields) => report(editingId, 'new', fields)}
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
