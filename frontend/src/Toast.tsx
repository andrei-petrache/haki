import { useEffect, useRef, useState } from 'react'
import { useI18n } from './i18n/context'

export type ToastMessage = {
  // A new id restarts the timer, even for the same text
  id: number
  text: string
  // What Undo does; no Undo button without it
  undo?: () => Promise<void>
  // What made it, for a page that clears only its own kind
  tag?: string
}

/** How long a message stays: long enough to read it and reach Undo. */
export const TOAST_MS = 8000

/**
 * A short message above the bottom bar, e.g. "Added ... · Undo", that goes
 * away by itself. Announced politely to screen readers (role=status).
 */
export default function Toast({
  message,
  onDone,
}: {
  message: ToastMessage | null
  onDone: () => void
}) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  // The message showing now: a slow Undo ends this one, not a newer one
  const shown = useRef<number | null>(null)
  useEffect(() => {
    shown.current = message?.id ?? null
  }, [message])

  useEffect(() => {
    if (!message) return
    const timer = window.setTimeout(onDone, TOAST_MS)
    return () => window.clearTimeout(timer)
  }, [message, onDone])

  if (!message) return null

  return (
    <div className="toast" role="status">
      <span>{message.text}</span>
      {message.undo && (
        <button
          type="button"
          className="link"
          disabled={busy}
          onClick={() => {
            const id = message.id
            setBusy(true)
            message
              .undo?.()
              .finally(() => {
                setBusy(false)
                if (shown.current === id) onDone()
              })
          }}
        >
          {t('log.undo')}
        </button>
      )}
    </div>
  )
}
