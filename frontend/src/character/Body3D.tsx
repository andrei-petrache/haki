import { useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import type { Muscles } from '../api'
import { useI18n } from '../i18n/context'
import type { Figure } from './figure3d'
import { MUSCLES, sizeOf } from './muscles'
import type { MuscleId } from './muscles'

const NOTHING: ReadonlySet<MuscleId> = new Set()

/**
 * The character: drag to turn, tap a muscle to choose it. The 3D code and the
 * mesh load after the page; without WebGL there is no picture, and the page
 * around it says everything in words.
 */
export default function Body3D({
  character,
  lit = NOTHING,
  focus = null,
  onPick,
}: {
  character: Muscles
  /** Muscles shown in crimson */
  lit?: ReadonlySet<MuscleId>
  /** The muscle to go round to and closer */
  focus?: MuscleId | null
  onPick?: (muscle: MuscleId | null) => void
}) {
  const { t } = useI18n()
  const canvas = useRef<HTMLCanvasElement>(null)
  const [figure, setFigure] = useState<Figure | null>(null)
  const kept = useRef<Figure | null>(null)
  const [failed, setFailed] = useState(false)
  const [side, setSide] = useState<'front' | 'back'>('front')
  const press = useRef<{ x: number; moved: number } | null>(null)

  useEffect(() => {
    let cancelled = false
    const picture = canvas.current
    // Its page hides and shows again: a canvas gets its 3D context only once
    const leave = () => {
      cancelled = true
      window.setTimeout(() => {
        if (!picture?.isConnected) kept.current?.stop()
      })
    }
    if (kept.current) return leave
    import('./figure3d')
      .then(async ({ Figure, readBody }) => {
        const mesh = await readBody()
        if (cancelled || !canvas.current) return
        kept.current = new Figure(canvas.current, mesh)
        setFigure(kept.current)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return leave
  }, [])

  useEffect(() => {
    if (!figure || !canvas.current) return
    const observer = new ResizeObserver(() => figure.draw())
    observer.observe(canvas.current)
    return () => observer.disconnect()
  }, [figure])

  useEffect(() => {
    if (!figure) return
    const points = new Map(character.muscles.map((muscle) => [muscle.id, muscle.points]))
    figure.show({ size: MUSCLES.map((id) => sizeOf(points.get(id) ?? 0)), fat: character.fat, lit })
  }, [figure, character, lit])

  useEffect(() => {
    figure?.focus(focus)
  }, [figure, focus])

  if (failed) return null

  function move(event: PointerEvent) {
    if (!press.current) return
    const by = event.clientX - press.current.x
    press.current.x = event.clientX
    press.current.moved += Math.abs(by)
    if (press.current.moved > 6) figure?.drag(by)
  }

  function release(event: PointerEvent) {
    const tapped = press.current && press.current.moved <= 6
    press.current = null
    if (tapped && figure && onPick) onPick(figure.pick(event.clientX, event.clientY))
  }

  return (
    <div className="body3d">
      <canvas
        ref={canvas}
        className={figure ? 'ready' : undefined}
        role="img"
        aria-label={t('body.picture')}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          press.current = { x: event.clientX, moved: 0 }
        }}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={() => (press.current = null)}
      />
      <button
        type="button"
        className="secondary body3d-turn"
        disabled={!figure}
        onClick={() => {
          const next = side === 'front' ? 'back' : 'front'
          setSide(next)
          figure?.turnTo(next)
        }}
      >
        {t(side === 'front' ? 'body.seeBack' : 'body.seeFront')}
      </button>
    </div>
  )
}
