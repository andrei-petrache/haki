import Athlete from './Athlete'
import { WIDE, useMediaQuery } from './useMediaQuery'

/** Beside the login form and a new account's first steps, on a computer: one heavy deadlift. */
export default function LoginFigure() {
  if (!useMediaQuery(WIDE)) return null
  return (
    <div className="login-figure" aria-hidden="true">
      <Athlete id="deadlift" />
    </div>
  )
}
