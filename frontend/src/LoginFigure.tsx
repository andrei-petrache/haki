import brandWord from './art/dash/word.webp'
import Athlete from './Athlete'
import { useI18n } from './i18n/context'
import { WIDE, useMediaQuery } from './useMediaQuery'

/** The poster: Haki's name, its line, and one heavy squat in ink on paper. */
export function Poster() {
  const { t } = useI18n()
  return (
    <header className="session-panel poster">
      <h1>
        <img src={brandWord} alt="Haki" width="130" height="64" />
      </h1>
      <p className="tagline">{t('app.tagline')}</p>
      <div className="session-art">
        <Athlete id="squat" bare ink />
      </div>
    </header>
  )
}

/** Beside a new account's first steps, on a computer: one more lift. */
export default function LoginFigure() {
  if (!useMediaQuery(WIDE)) return null
  return (
    <div className="session-panel login-figure" aria-hidden="true">
      <div className="session-art">
        <Athlete id="press" bare ink />
      </div>
    </div>
  )
}
