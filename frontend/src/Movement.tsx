import { useEffect, useId, useState } from 'react'
import type { ComponentType } from 'react'
import Icon from './Icon'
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
export default function Movement({ exercise, startOpen = false }: { exercise: string; startOpen?: boolean }) {
  const { t } = useI18n()
  const panelId = useId()
  // As the page wants it, until the user opens or closes it
  const [chosen, setChosen] = useState<boolean | null>(null)
  const open = chosen ?? startOpen
  const [Panel, setPanel] = useState<Panel | null>(null)
  const [failed, setFailed] = useState(false)
  const id = movementFor(exercise)
  const needed = open && id !== null && Panel === null

  useEffect(() => {
    if (!needed) return
    let gone = false
    import('./movements/MovementPanel').then(
      (module) => {
        if (!gone) setPanel(() => module.default)
      },
      () => {
        if (!gone) setFailed(true)
      },
    )
    return () => {
      gone = true
    }
  }, [needed])

  if (!id) return null

  function toggle() {
    setChosen(!open)
    // Each opening tries again
    setFailed(false)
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
        <Icon name="play" filled />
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
