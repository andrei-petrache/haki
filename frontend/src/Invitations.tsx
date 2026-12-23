import { useEffect, useRef, useState } from 'react'
import { createInvitation, describeError, fetchInvitations, withdrawInvitation } from './api'
import type { Invitation, NewInvitation } from './api'
import { useI18n } from './i18n/context'

/**
 * Invitations, in Profile, for an account that may invite: make a link
 * (shown once, to copy or share now), see the open ones until when, and
 * take one back. A used one leaves the list by itself.
 */
export default function Invitations({ token }: { token: string }) {
  const { t, locale } = useI18n()
  const [list, setList] = useState<Invitation[] | null>(null)
  // A failed list read, with Try again
  const [loadError, setLoadError] = useState<string | null>(null)
  // A failed make or take back: kept over the list read that follows it
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [making, setMaking] = useState(false)
  // The link just made: the API gives it only in that answer
  const [fresh, setFresh] = useState<NewInvitation | null>(null)
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null)
  // The one whose "Take back" was asked, waiting for the yes
  const [confirming, setConfirming] = useState<number | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const linkRef = useRef<HTMLInputElement>(null)
  const makeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let cancelled = false
    fetchInvitations(token)
      .then((items) => {
        if (cancelled) return
        setList(items)
        setLoadError(null)
      })
      .catch((err) => {
        if (!cancelled) setLoadError(describeError(err))
      })
    return () => {
      cancelled = true
    }
  }, [token, version])

  function until(invitation: Invitation): string {
    return new Date(invitation.expires_at).toLocaleString(locale, {
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  async function make() {
    setError(null)
    setNotice(null)
    setCopied(null)
    setBusy(true)
    setMaking(true)
    try {
      const made = await createInvitation(token)
      setFresh(made)
      setVersion((v) => v + 1)
      requestAnimationFrame(() => linkRef.current?.select())
    } catch (err) {
      setError(describeError(err))
    } finally {
      setBusy(false)
      setMaking(false)
    }
  }

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link)
      setCopied('yes')
    } catch {
      // No clipboard (an old browser, a page not allowed): select it to copy by hand
      linkRef.current?.select()
      setCopied('failed')
    }
  }

  async function takeBack(invitation: Invitation) {
    setError(null)
    setNotice(null)
    setBusy(true)
    try {
      await withdrawInvitation(token, invitation.id)
      setNotice(t('invite.takenBack'))
      if (fresh?.id === invitation.id) setFresh(null)
    } catch (err) {
      // 404: used or expired meanwhile; the list says how it is now
      setError(describeError(err))
    } finally {
      setConfirming(null)
      setBusy(false)
      setVersion((v) => v + 1)
      requestAnimationFrame(() => makeRef.current?.focus())
    }
  }

  const share = typeof navigator.share === 'function'

  return (
    <section className="card invitations" aria-labelledby="profile-invitations">
      <h3 className="overline" id="profile-invitations">
        {t('invite.title')}
      </h3>
      <p className="muted">{t('invite.intro')}</p>
      <button ref={makeRef} type="button" className="secondary" disabled={busy} onClick={() => void make()}>
        {making ? t('invite.making') : t('invite.make')}
      </button>

      {fresh && (
        <div className="invite-fresh">
          <label>
            {t('invite.newLink')}
            <input
              ref={linkRef}
              readOnly
              value={fresh.link}
              aria-describedby="invite-only-now"
              onFocus={(event) => event.target.select()}
            />
          </label>
          <p id="invite-only-now" className="muted small">
            {t('invite.onlyNow')}
          </p>
          <div className="actions">
            <button type="button" onClick={() => void copy(fresh.link)}>
              {t('invite.copy')}
            </button>
            {share && (
              <button
                type="button"
                className="secondary"
                onClick={() => void navigator.share({ url: fresh.link }).catch(() => {})}
              >
                {t('invite.share')}
              </button>
            )}
          </div>
          <p role="status" className="small">
            {copied === 'yes' ? t('invite.copied') : copied === 'failed' ? t('invite.copyFailed') : ''}
          </p>
        </div>
      )}

      {error && <p className="error">{error}</p>}
      {loadError && <p className="error">{loadError}</p>}
      {notice && <p role="status">{notice}</p>}
      {list === null && loadError && (
        <button type="button" className="link" onClick={() => setVersion((v) => v + 1)}>
          {t('app.tryAgain')}
        </button>
      )}
      {list === null && !loadError && <p className="muted">{t('app.loading')}</p>}
      {list?.length === 0 && <p className="muted">{t('invite.none')}</p>}
      {list && list.length > 0 && (
        <>
          <h4 className="invite-list-title">{t('invite.listTitle')}</h4>
          <ul className="rows invite-list">
            {list.map((invitation) => {
              const date = until(invitation)
              return (
                <li key={invitation.id}>
                  <span className="grow">
                    {t('invite.open', { date })}
                    {fresh?.id === invitation.id && <span className="muted"> · {t('invite.thisOne')}</span>}
                  </span>
                  {confirming === invitation.id ? (
                    <span className="invite-confirm">
                      <span className="muted small">{t('invite.confirm')}</span>
                      <span className="actions">
                        <button
                          type="button"
                          className="link danger"
                          disabled={busy}
                          onClick={() => void takeBack(invitation)}
                        >
                          {t('invite.confirmYes')}
                        </button>
                        <button type="button" className="link" onClick={() => setConfirming(null)}>
                          {t('common.cancel')}
                        </button>
                      </span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="link"
                      aria-label={t('invite.takeBackNamed', { date })}
                      disabled={busy}
                      onClick={() => setConfirming(invitation.id)}
                    >
                      {t('invite.takeBack')}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}
