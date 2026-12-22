/**
 * Haki's own drawings: the mark beside the wordmark
 * and the bowl over an empty day. Original shapes, decoration only, so
 * hidden from screen readers; colours come from the stylesheet.
 */

/** An H of two steel blades, the crossbar one crimson cut. */
export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
      <path d="M3 1.5 8.5 4v18.5L3 20z" fill="currentColor" />
      <path d="M21 1.5 15.5 4v18.5L21 20z" fill="currentColor" />
      <path className="slash" d="M0 16.5 24 7v3.5L0 20z" />
    </svg>
  )
}

/** A steaming bowl with chopsticks, waiting for the day's first meal. */
export function EmptyBowl() {
  return (
    <svg className="empty-art" viewBox="0 0 120 84" width="120" height="84" aria-hidden="true" focusable="false">
      <g className="ink-steam" fill="none" strokeWidth="3" strokeLinecap="round">
        <path d="M47 26c-5-5 5-9 0-15" />
        <path d="M60 22c-5-5 5-9 0-15" />
        <path d="M73 26c-5-5 5-9 0-15" />
      </g>
      <g className="ink-sticks" strokeWidth="3.5" strokeLinecap="round">
        <path d="M72 38 108 14" />
        <path d="M78 40 112 22" />
      </g>
      <path className="ink-bowl" d="M14 40h92c0 18-19 32-46 32S14 58 14 40Z" />
      <path className="ink-rim" d="M14 40h92" fill="none" strokeWidth="4" strokeLinecap="round" />
      <path className="ink-shine" d="M28 49c10 8 26 10 40 8" fill="none" strokeWidth="3" strokeLinecap="round" />
      <path className="ink-rim" d="M46 77h28" fill="none" strokeWidth="4" strokeLinecap="round" />
      <g className="ink-speed" fill="none" strokeWidth="2.5" strokeLinecap="round">
        <path d="M2 50h7" />
        <path d="M4 58h8" />
      </g>
    </svg>
  )
}
