import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Archivo for text, Big Shoulders Display for titles and numerals: bundled, not from a font CDN.
// Each file declares its subsets with unicode-range, so a browser fetches
// only what a page uses (latin and latin-ext cover a-breve, s- and t-comma).
import '@fontsource-variable/archivo/wght.css'
import '@fontsource/big-shoulders-display/800'
import '@fontsource/big-shoulders-display/900'
import './index.css'
import './styles/base.css'
import './styles/shell.css'
import './styles/home.css'
import './styles/train.css'
import './styles/progress.css'
import './styles/character.css'
import './styles/food.css'
import './styles/account.css'
import './styles/reading.css'
import App from './App.tsx'
import { takeResetToken } from './reset'
import { takeInviteCode } from './invite'

// Once, before React renders (StrictMode runs initializers twice): on
// /reset the token leaves the address bar and history right away
const resetToken = takeResetToken(window.location, window.history)
// The same for /invite: the code leaves the address, kept for this tab
const inviteCode = takeInviteCode(window.location, window.history, sessionStorage)

// Installable, and the app shell opens offline (public/sw.js). Only in a
// built app: the dev server's modules are not hashed files to cache
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App resetToken={resetToken} inviteCode={inviteCode} />
  </StrictMode>,
)
