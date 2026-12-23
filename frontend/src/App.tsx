import Glyph from './Glyph'
import brandKanji from './art/dash/kanji.webp'
import brandWord from './art/dash/word.webp'
import { saveNickname } from './nickname'
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import DeleteAccount from './DeleteAccount'
import Kept from './Kept'
import { forget, offlineStore } from './lastSeen'
import crest from './art/dash/crest.webp'
import { RANKS, rankOf } from './rank'
import { useProgress } from './useProgress'
import ChangePassword from './ChangePassword'
import LogOutOthers from './LogOutOthers'
import TargetEditor from './TargetEditor'
import { ConsentProfile } from './Consent'
import { GoalEditor } from './Goal'
import { ExportData, ForgotPassword, ResetPassword } from './Trust'
import {
  ApiError,
  describeError,
  fetchFeatures,
  finishDeletion,
  fetchMe,
  setAccountLanguage,
  login,
  setTakenUpHandler,
  setUnauthorizedHandler,
  signup,
} from './api'
import type { User } from './api'
import Credits from './Credits'
import FoodsPage from './FoodsPage'
import { I18nContext, useI18n } from './i18n/context'
import type { I18n } from './i18n/context'
import {
  LOCALE_NAMES,
  browserLanguages,
  detectLocale,
  accountLanguageOf,
  accountLocaleChoice,
  loadLocaleChoice,
  setActiveLocale,
  parseLocaleChoice,
  resolveLocale,
  saveLocaleChoice,
  translator,
} from './i18n/i18n'
import type { Locale, LocaleChoice, MessageKey } from './i18n/i18n'
import ProgramsPage from './ProgramsPage'
import { dropOwner } from './outbox'
import { clearDrafts } from './workoutDraft'
import { clearSummaryShown } from './summaryShown'
import { Poster } from './LoginFigure'
import Invitations from './Invitations'
import { forgetInviteCode, keptInviteCode } from './invite'
import Onboarding from './Onboarding'
import { RestBar } from './RestTimer'
import { renewWhenDue } from './renewal'
import { TOKEN_KEY, afterRejected, changeEndsSession, endedElsewhere, endsSoon } from './session'
import TodayPage from './TodayPage'
import { loadWeightUnit, parseWeightUnit, saveWeightUnit } from './units'
import type { WeightUnit } from './units'
import WorkoutsPage from './WorkoutsPage'
import Icon from './Icon'
import ProgressPage from './ProgressPage'
import { PASSWORD_MIN_LENGTH } from './passwordChange'

type Tab = 'today' | 'foods' | 'workouts' | 'programs' | 'progress' | 'profile'
type Section = Exclude<Tab, 'programs'>

const ONBOARDING_KEY = 'haki_onboarding'

// Programs is a page of Training, not a section of its own
const TABS: { id: Section; label: MessageKey }[] = [
  { id: 'today', label: 'nav.today' },
  { id: 'workouts', label: 'nav.training' },
  { id: 'foods', label: 'nav.nutrition' },
  { id: 'progress', label: 'nav.progress' },
  { id: 'profile', label: 'nav.profile' },
]

type Mode = 'login' | 'signup'

function AuthForm({
  onLoggedIn,
  invitation,
  linkBroken,
  onInvitationDone,
}: {
  onLoggedIn: (token: string, isNew: boolean) => void
  // The code from an invitation link, or null
  invitation: string | null
  // An invitation link opened with no code in it (cut short when copied)
  linkBroken: boolean
  // The code made an account, or the server said it is no good
  onInvitationDone: () => void
}) {
  const { t } = useI18n()
  // An invitation link leads to sign-up
  const [mode, setMode] = useState<Mode>(invitation !== null || linkBroken ? 'signup' : 'login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // An account signed up here whose login was refused (429): logging in to
  // it by hand is still its first time, so the setup follows
  const [createdEmail, setCreatedEmail] = useState<string | null>(null)
  // "Forgot password?" only once the server says the reset is on (GET
  // /features, an ordinary GET, not the rate-limited login budget); off,
  // unknown or a later 404: no link
  const [resetOff, setResetOff] = useState(true)
  // Sign-up only with an invitation: said before the first try, from the same answer
  const [byInvitation, setByInvitation] = useState(false)
  useEffect(() => {
    let cancelled = false
    fetchFeatures()
      .then((features) => {
        if (cancelled) return
        setResetOff(!features.password_reset)
        setByInvitation(features.invitations === true)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  async function handleSubmit() {
    setError(null)
    setBusy(true)
    let created = false
    try {
      if (mode === 'signup') {
        await signup(email, password, invitation ?? undefined)
        created = true
        if (invitation !== null) onInvitationDone()
      }
      const { access_token } = await login(email, password)
      onLoggedIn(access_token, created || email === createdEmail)
    } catch (err) {
      // Expired, used, taken back or unknown: one answer by design. The
      // code is of no more use; the message says to ask for a new one
      if (err instanceof ApiError && err.code === 'invalid_invitation') onInvitationDone()
      // The API's own messages stay in English until it sends error codes
      const message = err instanceof ApiError ? err.message : t('app.cannotReach')
      if (created) {
        // The account exists, only the login after it failed (e.g. 429):
        // trying again must log in, not sign up a taken email again
        setMode('login')
        setCreatedEmail(email)
        setError(`${t('auth.created')} ${message}`)
      } else {
        setError(message)
      }
    } finally {
      setBusy(false)
    }
  }

  const isSignup = mode === 'signup'

  return (
    <>
    <form
      className="auth-form"
      onSubmit={(event) => {
        event.preventDefault()
        void handleSubmit()
      }}
    >
      <h2>{isSignup ? t('auth.signUpTitle') : t('auth.logInTitle')}</h2>
      {isSignup && invitation !== null && <p className="auth-note">{t('auth.invited')}</p>}
      {isSignup && invitation === null && linkBroken && <p className="auth-note">{t('auth.inviteLinkBroken')}</p>}
      {isSignup && invitation === null && !linkBroken && byInvitation && (
        <p className="auth-note">{t('auth.betaByInvitation')}</p>
      )}

      <label>
        {t('auth.email')}
        <input
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
          autoComplete="email"
        />
      </label>

      <label>
        {t('auth.password')}
        <input
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
          minLength={isSignup ? PASSWORD_MIN_LENGTH : undefined}
          maxLength={128}
          autoComplete={isSignup ? 'new-password' : 'current-password'}
          aria-describedby={isSignup ? 'signup-password-hint' : undefined}
        />
      </label>
      {/* Said before the first try, not only in the browser's message after it */}
      {isSignup && (
        <p id="signup-password-hint" className="muted small field-hint">
          {t('password.rules', { min: PASSWORD_MIN_LENGTH })}
        </p>
      )}

      {error && <p className="error">{error}</p>}

      <button type="submit" disabled={busy}>
        {busy ? t('auth.wait') : isSignup ? t('auth.signUp') : t('auth.logIn')}
      </button>

      <button
        type="button"
        className="link"
        onClick={() => {
          setMode(isSignup ? 'login' : 'signup')
          setError(null)
        }}
      >
        {isSignup ? t('auth.toLogIn') : t('auth.toSignUp')}
      </button>
    </form>
    {/* Its own form, under the login one: forms do not nest */}
    {!isSignup && !resetOff && (
      <ForgotPassword initialEmail={email} onUnavailable={() => setResetOff(true)} />
    )}
    </>
  )
}

/** The rank on the licence; until it comes, or without a network, only its place. */
function LicenceRank({ token }: { token: string }) {
  const { t } = useI18n()
  const loaded = useProgress(token)
  const level = loaded.kind === 'ok' ? rankOf(loaded.progress.weeks).level : null
  return (
    <div className="licence-rank">
      <img className="emblem crest" src={crest} alt="" width="132" height="136" />
      {loaded.kind === 'ok' && <strong>{level === null ? t('rank.none') : t('rank.name', { rank: RANKS[level].id })}</strong>}
    </div>
  )
}

function Profile({
  token,
  user,
  weightUnit,
  onWeightUnitChange,
  localeChoice,
  browserLocale,
  onLocaleChoiceChange,
  onNewToken,
  onDeleted,
  onLogout,
  onUserChange,
}: {
  token: string
  user: User
  weightUnit: WeightUnit
  onWeightUnitChange: (unit: WeightUnit) => void
  localeChoice: LocaleChoice
  browserLocale: Locale
  onLocaleChoiceChange: (choice: LocaleChoice) => void
  onNewToken: (token: string) => void
  onDeleted: () => void
  onLogout: () => void
  onUserChange: (user: User) => void
}) {
  const { t, locale } = useI18n()
  const [showCredits, setShowCredits] = useState(false)
  // Counts the consent's changes: each one starts GoalEditor afresh, so it
  // neither shows nor sends a goal the server deleted with the consent
  const [consentChanges, setConsentChanges] = useState(0)
  const memberSince = new Date(user.created_at).toLocaleDateString(locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

  if (showCredits) return <Credits token={token} onBack={() => setShowCredits(false)} />

  return (
    <div className="page profile">
      {/* Two columns on a computer: who you are and your target, then the
          settings; one after the other on a phone, in the same order */}
      <div className="profile-col">
      <section className="licence">
        <h2>{t('nav.profile')}</h2>
        <LicenceRank token={token} />
        <dl>
          <div className="licence-number">
            <dt>{t('profile.crewNumber')}</dt>
            <dd>{String(user.id).padStart(3, '0')}</dd>
          </div>
          <div>
            <dt>{t('profile.email')}</dt>
            <dd className="profile-email">{user.email}</dd>
          </div>
          <div>
            <dt>{t('profile.memberSince')}</dt>
            <dd>{memberSince}</dd>
          </div>
        </dl>
        {/* Shown on a phone only, where the header has no Log out (account.css) */}
        <button type="button" className="secondary profile-logout" onClick={onLogout}>
          {t('nav.logOut')}
        </button>
      </section>

      <section className="profile-target">
        <h3><Glyph name="target" />{t('today.dailyTarget')}</h3>
        <p className="profile-number">
          {user.daily_calorie_target === null ? '—' : <span className="kcal">{user.daily_calorie_target}</span>}
        </p>
        <TargetEditor token={token} target={user.daily_calorie_target} onSaved={onUserChange} />
        <GoalEditor key={consentChanges} token={token} user={user} unit={weightUnit} onSaved={onUserChange} />
        <ConsentProfile
          token={token}
          // Withdrawing sets the target back to manual: read the account again
          onChanged={() => {
            void fetchMe(token)
              .then(onUserChange)
              .catch(() => {})
              .finally(() => setConsentChanges((count) => count + 1))
          }}
        />
      </section>
      {user.can_invite === true && <Invitations token={token} />}
      </div>

      <div className="profile-col">
      <section>
        <h3><Glyph name="globe" />{t('profile.preferences')}</h3>
        <label className="pref-field">
          {t('profile.weightsIn')}
          <select
            value={weightUnit}
            onChange={(event) => onWeightUnitChange(parseWeightUnit(event.target.value))}
          >
            <option value="kg">{t('profile.kilograms')}</option>
            <option value="lb">{t('profile.pounds')}</option>
          </select>
        </label>
        <p className="muted small">{t('profile.unitNote')}</p>
        <label className="pref-field">
          {t('profile.language')}
          <select
            value={localeChoice}
            onChange={(event) => onLocaleChoiceChange(parseLocaleChoice(event.target.value))}
          >
            <option value="auto">
              {t('profile.languageAuto', { language: LOCALE_NAMES[browserLocale] })}
            </option>
            {/* Each language in itself, so anyone can find their own */}
            <option value="en" lang="en">
              {LOCALE_NAMES.en}
            </option>
            <option value="ro" lang="ro">
              {LOCALE_NAMES.ro}
            </option>
          </select>
        </label>
        <p className="muted small">{t('profile.languageNote')}</p>
      </section>

      <section className="profile-security" aria-labelledby="profile-security">
        <h3 id="profile-security"><Glyph name="profile" />{t('profile.security')}</h3>
        <ChangePassword token={token} onNewToken={onNewToken} />
        <LogOutOthers token={token} onNewToken={onNewToken} />
        <ExportData token={token} />
        <button type="button" className="link" onClick={() => setShowCredits(true)}>
          {t('credits.open')}
        </button>
      </section>

      {/* Last and apart: the one step that cannot be undone */}
      <section className="danger-zone">
        <DeleteAccount token={token} email={user.email} onDeleted={onDeleted} />
      </section>
      </div>
    </div>
  )
}

/** Training's two pages: what was done, and the plans it comes from. */
function TrainingSwitch({ tab, onChange }: { tab: Tab; onChange: (tab: Tab) => void }) {
  const { t } = useI18n()
  return (
    <nav className="sub-tabs" aria-label={t('nav.training')}>
      {(['workouts', 'programs'] as const).map((id) => (
        <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => onChange(id)}>
          {t(id === 'workouts' ? 'nav.workouts' : 'nav.programs')}
        </button>
      ))}
    </nav>
  )
}

function Header({
  tab,
  onTabChange,
  onLogout,
  onSlot,
  showTabs = true,
}: {
  showTabs?: boolean
  tab: Tab
  onTabChange: (tab: Tab) => void
  onLogout: () => void
  // Where a page may put its own header controls (Today: the day picker)
  onSlot: (slot: HTMLDivElement | null) => void
}) {
  const { t } = useI18n()
  return (
    // During the setup Profile is out of reach: Log out stays in the header
    <header className={showTabs ? 'app-header' : 'app-header app-header-setup'}>
      <span className="brand">
        <img className="brand-word" src={brandWord} alt="Haki" width="130" height="64" />
        <img className="brand-kanji" src={brandKanji} alt="" width="60" height="46" />
      </span>
      <div className="header-slot" ref={onSlot} />
      {/* No tabs during the first-run setup: they would lead nowhere yet */}
      {showTabs && <nav className="tabs">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className="tab"
            aria-current={(tab === 'programs' ? 'workouts' : tab) === id ? 'page' : undefined}
            onClick={() => onTabChange(id)}
          >
            <Glyph name={id} />
            <span>{t(label)}</span>
          </button>
        ))}
      </nav>}
      <p className="motto">{t('dash.motto')}</p>
      <button type="button" className="link header-logout" onClick={onLogout}>
        <Icon name="exit" />
        <span>{t('nav.logOut')}</span>
      </button>
    </header>
  )
}

/** Away this long, Today chooses its day and meal again */
const STALE_MS = 20 * 60_000

function App({ resetToken, inviteCode }: { resetToken?: string | null; inviteCode?: string | null }) {
  const [token, setToken] = useState<string | null>(() =>
    localStorage.getItem(TOKEN_KEY),
  )
  // On /reset (from the e-mailed link): the reset page, whoever is logged
  // in; undefined anywhere else. The token is already out of the address.
  const [reset, setReset] = useState<{ token: string | null } | null>(() =>
    resetToken === undefined ? null : { token: resetToken },
  )
  const [user, setUser] = useState<User | null>(null)
  // An invitation's code: from the link just opened, or kept from one
  // opened earlier in this tab. Null with linkBroken: a link with no code
  const [invitation, setInvitation] = useState<string | null>(() =>
    inviteCode === undefined ? keptInviteCode(sessionStorage) : inviteCode,
  )
  const [linkBroken, setLinkBroken] = useState(inviteCode === null)
  // Shown on the login screen right after the account was deleted
  const [farewell, setFarewell] = useState(false)
  // Shown on the login screen when the session reached its longest
  const [sessionEnded, setSessionEnded] = useState(false)
  // The header's slot element, for Today's day picker
  const [headerSlot, setHeaderSlot] = useState<HTMLDivElement | null>(null)
  const [tab, setTab] = useState<Tab>('today')
  // A workout to open when the Workouts tab shows, e.g. one just started
  // The workout the Training tab opens with: to train it now, or to read it
  const [openWorkout, setOpenWorkout] = useState<{ id: number; train: boolean } | 'new' | null>(null)
  // Per device for now: accounts get a setting with the body weight work
  const [weightUnit, setWeightUnit] = useState<WeightUnit>(() => loadWeightUnit())
  // An explicit choice in Profile, kept on this device and with the account
  // (which wins at login when it has one); 'auto' follows the browser
  const [localeChoice, setLocaleChoice] = useState<LocaleChoice>(() => loadLocaleChoice())
  const browserLocale = detectLocale(browserLanguages())
  const locale = resolveLocale(localeChoice, browserLanguages())
  const i18n = useMemo<I18n>(() => {
    // Before the children render: validation and formats outside components follow
    setActiveLocale(locale)
    return { locale, t: translator(locale) }
  }, [locale])
  const { t } = i18n
  // How often each page started afresh: its key, so a new number rebuilds it
  const [fresh, setFresh] = useState<Partial<Record<Tab, number>>>({})
  const startAfresh = useCallback(
    (which: Tab) => setFresh((now) => ({ ...now, [which]: (now[which] ?? 0) + 1 })),
    [],
  )
  const scrolls = useRef<Partial<Record<Tab, number>>>({})
  const leftToday = useRef(0)
  const showTab = (next: Tab) => {
    scrolls.current[tab] = window.scrollY
    if (tab === 'today' && next !== 'today') leftToday.current = Date.now()
    setTab(next)
  }
  const changeTab = (next: Tab) => {
    if (next === tab) {
      // A second tap on a tab: back to its first screen, from the top
      if (next === 'workouts') setOpenWorkout(null)
      startAfresh(next)
      window.scrollTo(0, 0)
      return
    }
    // Its day and meal follow the clock: after a while away, they are chosen again
    if (next === 'today' && Date.now() - leftToday.current > STALE_MS) startAfresh('today')
    showTab(next)
  }
  // The Training page on one workout, whatever it showed before
  const showWorkout = (workout: { id: number; train: boolean } | 'new') => {
    setOpenWorkout(workout)
    startAfresh('workouts')
    scrolls.current.workouts = 0
    showTab('workouts')
    scrolls.current.workouts = 0
  }
  // Each page keeps its own place
  useLayoutEffect(() => {
    // Braces: newer browsers answer with a promise, which React would call as a cleanup
    window.scrollTo(0, scrolls.current[tab] ?? 0)
  }, [tab])
  // The same for an app left open in the background, on Today
  useEffect(() => {
    let hidden = 0
    const seen = () => {
      if (document.hidden) hidden = Date.now()
      else if (hidden && Date.now() - hidden > STALE_MS) startAfresh('today')
    }
    document.addEventListener('visibilitychange', seen)
    return () => document.removeEventListener('visibilitychange', seen)
  }, [startAfresh])
  const [loadError, setLoadError] = useState<string | null>(null)
  // Bumped by "Try again", to re-run the effect that loads the profile
  const [loadAttempt, setLoadAttempt] = useState(0)
  // The one-minute setup after signing up; kept for this tab's session so a
  // reload carries on with it, never shown to an existing account
  // The step it is at, or null: no setup in this tab
  const [onboarding, setOnboarding] = useState(() => sessionStorage.getItem(ONBOARDING_KEY))
  // Bumped when this tab takes up a token another tab stored: the pages
  // start afresh with it, instead of keeping the error the old one got
  const [adopted, setAdopted] = useState(0)

  // The deletion the app was closed with, if the browser dropped it
  useEffect(() => {
    if (token) void finishDeletion(token)
  }, [token])

  function handleLoggedIn(newToken: string) {
    localStorage.setItem(TOKEN_KEY, newToken)
    setToken(newToken)
  }

  // Log out of this tab only, leaving storage alone: for a logout or a
  // login another tab made, whose token storage may hold by now. Stable
  // across renders, so effects that use it don't re-run needlessly
  const logOutHere = useCallback(() => {
    // The setup belonged to the account that signed up, not the next one
    sessionStorage.removeItem(ONBOARDING_KEY)
    setOnboarding(null)
    setToken(null)
    setUser(null)
    setTab('today')
    setOpenWorkout(null)
    setLoadError(null)
  }, [])

  const handleLogout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY)
    forget(localStorage)
    logOutHere()
  }, [logOutHere])

  // Logged out in another tab, or logged in there as someone else: this
  // tab logs out too, at once and without a request. A token lasts days;
  // without this, a tab left open would carry on with full access. The
  // offline queue stays: it only ever goes out with its own account's token
  useEffect(() => {
    if (!token) return
    const onStorage = (event: StorageEvent) => {
      const change = { local: event.storageArea === localStorage, key: event.key, newValue: event.newValue }
      if (changeEndsSession(token, change)) logOutHere()
    }
    // A page kept in the back-forward cache, or asleep, may have missed
    // the events: when it shows again, look at storage itself
    const onShow = () => {
      if (document.visibilityState !== 'hidden' && endedElsewhere(token, localStorage.getItem(TOKEN_KEY))) logOutHere()
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener('pageshow', onShow)
    document.addEventListener('visibilitychange', onShow)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('pageshow', onShow)
      document.removeEventListener('visibilitychange', onShow)
    }
  }, [token, logOutHere])

  // A request went through on the stored token after this tab's own was
  // refused (another tab renewed it): carry on with it, same account, so
  // nothing is read again
  useEffect(() => {
    setTakenUpHandler((stored) => setToken(stored))
    return () => setTakenUpHandler(null)
  }, [])

  // A 401 on an authenticated call: the token expired or was signed out. If
  // another tab stored a newer one of the same account meanwhile (a
  // password change there), carry on with it; another account's ends this
  // tab's session, as the storage event would (it may not have arrived
  // yet), and stays stored for that tab. Else log out
  useEffect(() => {
    setUnauthorizedHandler((rejected) => {
      const newer = afterRejected(localStorage, rejected)
      if (newer && endedElsewhere(rejected, newer)) {
        logOutHere()
      } else if (newer) {
        setToken(newer)
        // No page shows, nor sends anything, until the account is read again
        setUser(null)
        setAdopted((count) => count + 1)
        // Nor the setup: it was for the account that signed up here
        sessionStorage.removeItem(ONBOARDING_KEY)
        setOnboarding(null)
      } else {
        handleLogout()
      }
    })
    return () => setUnauthorizedHandler(null)
  }, [handleLogout, logOutHere])

  // On start: renew the token if it is a day old. A session that ends
  // within a day all the same (renewing no longer moves it) asks for the
  // password now, not in the middle of a workout. The offline queue stays
  useEffect(() => {
    let cancelled = false
    void renewWhenDue(true).then((renewal) => {
      if (cancelled || renewal.outcome !== 'renewed' || !endsSoon(renewal.sent, renewal.fresh)) return
      handleLogout()
      setSessionEnded(true)
    })
    return () => {
      cancelled = true
    }
  }, [handleLogout])

  // And when the page shows again or the connection comes back
  const loggedIn = token !== null
  useEffect(() => {
    if (!loggedIn) return
    const renew = () => {
      if (document.visibilityState === 'visible') void renewWhenDue()
    }
    document.addEventListener('visibilitychange', renew)
    window.addEventListener('online', renew)
    return () => {
      document.removeEventListener('visibilitychange', renew)
      window.removeEventListener('online', renew)
    }
  }, [loggedIn])

  // Whenever we have a token, load the profile. A rejected token (401) already
  // logs out via the handler above; other errors (server or database down) are
  // usually temporary, so keep the token and offer to retry.
  useEffect(() => {
    if (!token) return
    let cancelled = false
    fetchMe(token)
      .then((me) => {
        if (cancelled) return
        setUser(me)
        setLoadError(null)
        // The account's language follows the user to this device
        const fromAccount = accountLocaleChoice(me.language)
        if (fromAccount) {
          saveLocaleChoice(fromAccount)
          setLocaleChoice(fromAccount)
        }
      })
      .catch((err) => {
        if (!cancelled) setLoadError(describeError(err))
      })
    return () => {
      cancelled = true
    }
  }, [token, loadAttempt])

  // Without a signal the pages show what this device last saw: look for it
  // again, and once it is back read them afresh. Not a workout being typed,
  // which reads what it needs itself
  const offline = useSyncExternalStore(offlineStore.subscribe, offlineStore.get)
  useEffect(() => {
    if (!offline || !token) return
    const look = () => {
      fetchMe(token).then(
        () => {
          if (offlineStore.get()) return
          startAfresh('today')
          startAfresh('foods')
          startAfresh('programs')
          startAfresh('progress')
        },
        () => {},
      )
    }
    window.addEventListener('online', look)
    const timer = window.setInterval(look, 15_000)
    return () => {
      window.removeEventListener('online', look)
      window.clearInterval(timer)
    }
  }, [offline, token, startAfresh])

  // Screen readers, hyphenation and the browser's own messages follow it
  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  function chooseLocale(choice: typeof localeChoice) {
    saveLocaleChoice(choice)
    setLocaleChoice(choice)
    // Here first, then with the account: if that fails, this device keeps it
    if (token) {
      setAccountLanguage(token, accountLanguageOf(choice))
        .then(setUser)
        .catch(() => {})
    }
  }

  if (reset) {
    const leave = () => {
      setReset(null)
      window.history.replaceState(null, '', '/')
    }
    return (
      <I18nContext.Provider value={i18n}>
        <main className="container auth-screen">
          <Poster />
          <ResetPassword
            token={reset.token}
            onDone={(accessToken) => {
              leave()
              handleLoggedIn(accessToken)
            }}
            onBackToLogin={leave}
          />
        </main>
      </I18nContext.Provider>
    )
  }

  if (!token) {
    return (
      <I18nContext.Provider value={i18n}>
        <main className="container auth-screen">
          <Poster />
          <div className="auth-side">
          {farewell && <p role="status">{t('account.deleted')}</p>}
          {sessionEnded && <p role="status">{t('auth.sessionEnded')}</p>}
          <AuthForm
            invitation={invitation}
            linkBroken={linkBroken}
            onInvitationDone={() => {
              forgetInviteCode(sessionStorage)
              setInvitation(null)
              setLinkBroken(false)
            }}
            onLoggedIn={(newToken, isNew) => {
              setFarewell(false)
              setSessionEnded(false)
              handleLoggedIn(newToken)
              // A new account starts with the one-minute setup (Onboarding)
              if (isNew) {
                sessionStorage.setItem(ONBOARDING_KEY, 'units')
                setOnboarding('units')
              }
            }}
          />
          </div>
        </main>
      </I18nContext.Provider>
    )
  }

  return (
    <I18nContext.Provider value={i18n}>
    {/* The tab, for styles: a workout kept in the background must not hide things elsewhere */}
    <main className="container" data-tab={tab}>
      <Header
        onSlot={setHeaderSlot}
        showTabs={onboarding === null}
        tab={tab}
        onTabChange={changeTab}
        onLogout={handleLogout}
      />
      {/* Outside the pages: a running rest shows on every screen */}
      <RestBar />
      {offline && (
        <p className="offline-bar" role="status">
          {t('app.offline')}
        </p>
      )}
      {!user && !loadError && <p>{t('app.loading')}</p>}
      {!user && loadError && (
        <section className="card">
          <p className="error">{loadError}</p>
          <button
            type="button"
            onClick={() => {
              setLoadError(null)
              setLoadAttempt((attempt) => attempt + 1)
            }}
          >
            {t('app.tryAgain')}
          </button>
        </section>
      )}
      <Fragment key={adopted}>
      {user && onboarding !== null && (
        <Onboarding
          initialStep={onboarding}
          onStep={(step) => sessionStorage.setItem(ONBOARDING_KEY, step)}
          token={token}
          unit={weightUnit}
          onUnitChange={(unit) => {
            saveWeightUnit(unit)
            setWeightUnit(unit)
          }}
          onUserChange={setUser}
          onDone={() => {
            sessionStorage.removeItem(ONBOARDING_KEY)
            setOnboarding(null)
            setTab('today')
          }}
        />
      )}
      {onboarding === null && (<>
      {user && (<Kept shown={tab === 'today'}>
        <TodayPage
          key={fresh.today}
          token={token}
          headerSlot={tab === 'today' ? headerSlot : null}
          weightUnit={weightUnit}
          userId={user.id}
          onOpenWorkout={(id, train) => {
            showWorkout({ id, train })
          }}
          onNewWorkout={() => showWorkout('new')}
          onOpenTab={changeTab}
          onSwitchLanguage={() => chooseLocale(locale === 'en' ? 'ro' : 'en')}
        />
      </Kept>)}
      {user && <Kept shown={tab === 'foods'}><FoodsPage key={fresh.foods} token={token} /></Kept>}
      {user && <Kept shown={tab === 'progress'}><ProgressPage key={fresh.progress} token={token} unit={weightUnit} /></Kept>}
      {user && (tab === 'workouts' || tab === 'programs') && <TrainingSwitch tab={tab} onChange={changeTab} />}
      {user && (<Kept shown={tab === 'workouts'}>
        {/* Typed weights are in the unit chosen: a new one rereads them from the draft */}
        <WorkoutsPage key={`${fresh.workouts}-${weightUnit}`} token={token} weightUnit={weightUnit} open={openWorkout} owner={user.id} />
      </Kept>)}
      {user && (<Kept shown={tab === 'programs'}>
        <ProgramsPage
          key={`${fresh.programs}-${weightUnit}`}
          token={token}
          weightUnit={weightUnit}
          onWorkoutStarted={(workoutId) => {
            showWorkout({ id: workoutId, train: true })
          }}
        />
      </Kept>)}
      {user && tab === 'profile' && (
        <Profile
          token={token}
          user={user}
          weightUnit={weightUnit}
          onWeightUnitChange={(unit) => {
            saveWeightUnit(unit)
            setWeightUnit(unit)
            // Training is built again: from its draft or its list, not this workout
            setOpenWorkout(null)
          }}
          localeChoice={localeChoice}
          browserLocale={browserLocale}
          onNewToken={handleLoggedIn}
          onDeleted={() => {
            // Nothing of the account stays on this device
            dropOwner(localStorage, user.id)
            clearDrafts(localStorage, user.id)
            clearSummaryShown(localStorage, user.id)
            saveNickname(localStorage, user.id, '')
            handleLogout()
            setFarewell(true)
          }}
          onLocaleChoiceChange={chooseLocale}
          onLogout={handleLogout}
          onUserChange={setUser}
        />
      )}
      </>)}
      </Fragment>
    </main>
    </I18nContext.Provider>
  )
}

export default App
