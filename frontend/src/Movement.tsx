import { Suspense, lazy, useId, useState } from 'react'
import { useI18n } from './i18n/context'
import { movementFor } from './movements/names'

// The drawings and their texts load only when one is opened
const MovementPanel = lazy(() => import('./movements/MovementPanel'))

/**
 * "See the movement" for an exercise that has a drawing; nothing for the
 * others. Opens in place, under the exercise's name.
 */
export default function Movement({ exercise }: { exercise: string }) {
  const { t } = useI18n()
  const panelId = useId()
  const [open, setOpen] = useState(false)
  const id = movementFor(exercise)
  if (!id) return null
  return (
    <div className="movement">
      <button
        type="button"
        className="link"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={t(open ? 'movement.hideName' : 'movement.showName', { name: exercise })}
        onClick={() => setOpen(!open)}
      >
        {open ? t('movement.hide') : t('movement.show')}
      </button>
      {open && (
        <div id={panelId}>
          <Suspense fallback={<p className="muted">{t('app.loading')}</p>}>
            <MovementPanel id={id} name={exercise} />
          </Suspense>
        </div>
      )}
    </div>
  )
}
