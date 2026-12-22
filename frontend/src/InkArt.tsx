/**
 * Haki's own ink drawings, in brush strokes: the mark beside the wordmark
 * and the bowl over an empty day. Original shapes, decoration only, so
 * hidden from screen readers; colours come from the stylesheet.
 */

/** A brush circle left open at the top, the stroke's tail a drop of ink. */
export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
      <path
        d="M15.6 3.6A9 9 0 1 0 20.7 9"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <circle cx="21.2" cy="5.6" r="1.5" fill="currentColor" />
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
