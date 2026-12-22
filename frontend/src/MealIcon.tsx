import type { MealType } from './api'

/** Sunrise, sun, moon and apple, in a bold ink line: the meal at a glance, beside its name. */
const PATHS: Record<MealType, string> = {
  breakfast: 'M3 18h18M7 18a5 5 0 0 1 10 0M12 4v4M9.5 6 12 3.5 14.5 6M4.5 11l1.6 1.6M19.5 11l-1.6 1.6',
  lunch:
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
  dinner: 'M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5',
  snack:
    'M12 7.5c-1.8-1.5-7-1.5-7 4.5 0 4.5 3 9 5 9 1 0 1.3-.5 2-.5s1 .5 2 .5c2 0 5-4.5 5-9 0-6-5.2-6-7-4.5M12 7.5c0-2 1-4 3-4.5',
}

export function MealIcon({ meal }: { meal: MealType }) {
  return (
    <span className="meal-icon" aria-hidden="true">
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={PATHS[meal]} />
      </svg>
    </span>
  )
}
