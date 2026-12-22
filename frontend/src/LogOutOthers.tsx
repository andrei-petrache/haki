import { useState } from 'react'
import { ApiError, describeError, logOutOthers } from './api'
import { useI18n } from './i18n/context'
import { PASSWORD_MAX_LENGTH } from './passwordChange'

/**
 * Log out every other device from Profile, for a phone left logged in
 * somewhere. The password is asked again: a stolen token alone must not
 * keep the owner out. The server answers with this device's new token,
 * a new login's (its 30 days start again): onNewToken takes it the way a
 * login does. Tabs of this browser share it and carry on.
 */
export default function LogOutOthers({
  token,
  onNewToken,
}: {
  token: string
  onNewToken: (token: string) => void
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  function close() {
    setOpen(false)
    setPassword('')
    setError(null)
  }

  async function handleSubmit() {
    setError(null)
    setBusy(true)
    try {
      const { access_token } = await logOutOthers(token, password)
      close()
      setDone(true)
      // The token this device held is refused from now on
      onNewToken(access_token)
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 403 ? t('others.wrongPassword') : describeError(err),
      )
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <>
        {done && <p role="status">{t('others.done')}</p>}
        <button
          type="button"
          className="link"
          onClick={() => {
            setDone(false)
            setOpen(true)
          }}
        >
          {t('others.open')}
        </button>
      </>
    )
  }

  return (
    <form
      className="password-form"
      aria-label={t('others.title')}
      onSubmit={(event) => {
        event.preventDefault()
        void handleSubmit()
      }}
    >
      <h3>{t('others.title')}</h3>
      <p className="muted">{t('others.explain')}</p>
      <label>
        {t('others.password')}
        <input
          type="password"
          autoFocus
          autoComplete="current-password"
          required
          maxLength={PASSWORD_MAX_LENGTH}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="submit" disabled={busy}>
          {busy ? t('others.busy') : t('others.submit')}
        </button>
        <button type="button" className="link" onClick={close}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  )
}
