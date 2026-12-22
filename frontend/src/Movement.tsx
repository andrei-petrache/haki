import { useId, useState } from 'react'
import type { ComponentType } from 'react'
import { useI18n } from './i18n/context'
import { movementFor } from './movements/names'
import type { MovementId } from './movements/names'

type Panel = ComponentType<{ id: MovementId; name: string }>

/**
 * "See the movement" for an exercise that has a drawing; nothing for the
 * others. Opens in place, under the exercise's name. The drawings and their
 * texts load only then. Not React's `lazy`: when that fails to load (no
 * signal in the gym) it throws, and takes the workout off the screen.
 */
export default function Movement({ exercise }: { exercise: string }) {
  const { t } = useI18n()
  const panelId = useId()
  const [open, setOpen] = useState(false)
  const [Panel, setPanel] = useState<Panel | null>(null)
  const [failed, setFailed] = useState(false)
  const id = movementFor(exercise)
  if (!id) return null

  function toggle() {
    setOpen(!open)
    if (open || Panel) return
    // Each opening tries again
    setFailed(false)
    import('./movements/MovementPanel').then(
      (module) => setPanel(() => module.default),
      () => setFailed(true),
    )
  }

  return (
    <div className="movement">
      <button
        type="button"
        className="link"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={t(open ? 'movement.hideName' : 'movement.showName', { name: exercise })}
        onClick={toggle}
      >
        {open ? t('movement.hide') : t('movement.show')}
      </button>
      {open && (
        <div id={panelId}>
          {Panel ? (
            <Panel id={id} name={exercise} />
          ) : (
            <p className="muted" role="status">
              {t(failed ? 'movement.failed' : 'app.loading')}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
