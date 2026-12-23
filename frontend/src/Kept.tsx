import { Activity, useState } from 'react'
import type { ReactNode } from 'react'

/**
 * A page that stays as it was while another one shows: back on it, it is
 * there at once, and its effects run again to bring it up to date. Not
 * built until its first visit.
 */
export default function Kept({ shown, children }: { shown: boolean; children: ReactNode }) {
  const [visited, setVisited] = useState(shown)
  if (shown && !visited) setVisited(true)
  if (!shown && !visited) return null
  return <Activity mode={shown ? 'visible' : 'hidden'}>{children}</Activity>
}
