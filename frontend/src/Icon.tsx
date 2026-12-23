/**
 * Haki's icons, 24 px grid: straight cuts, square ends, no curves unless the
 * thing itself is round. Decoration beside a word or an aria-label, so
 * hidden from screen readers; the colour is the text's.
 */
const PATHS = {
  left: 'M15 4 7 12l8 8',
  right: 'M9 4l8 8-8 8',
  down: 'M4 9l8 8 8-8',
  plus: 'M12 4v16M4 12h16',
  minus: 'M4 12h16',
  close: 'M5 5l14 14M19 5 5 19',
  check: 'M4 12.5 10 18.5 20 6',
  arrow: 'M3 12h17M13 5l7 7-7 7',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M15.5 15.5 21 21',
  play: 'M6 3v18l15-9z',
  scan: 'M3 8V4h4M17 4h4v4M21 16v4h-4M7 20H3v-4M7 8v8M10.5 8v8M13.5 8v8M17 8v8',
  star: 'M12 3l2.7 6.1 6.3.7-4.7 4.4 1.3 6.6L12 17.5l-5.6 3.3 1.3-6.6L3 9.8l6.3-.7z',
  flame: 'M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-4 2.5-7 2 1 3 2 3 4 1.5-2 1.5-5 .5-9z',
  exit: 'M10 4H4v16h6M9 12h12M16 7l5 5-5 5',
  // The five sections
  today: 'M4 6h16v14H4zM4 11h16M8.5 3v5M15.5 3v5M10 17l4-3',
  workouts: 'M3 9.5v5M6.5 6v12M17.5 6v12M21 9.5v5M6.5 12h11',
  foods: 'M3 11h18l-3 8H6zM8 7.5 9.5 4M12.5 7.5 14 4M17 7.5 18.5 4',
  progress: 'M4 20v-5l3-1v6zM10.5 20V10l3-1v11zM17 20V5l3-1v16z',
  profile: 'M8 4h8v5l-4 4-4-4zM4 20l2-5 6 2 6-2 2 5z',
} as const

export type IconName = keyof typeof PATHS

export default function Icon({ name, filled = false }: { name: IconName; filled?: boolean }) {
  return (
    <svg className="ico" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} fill={filled ? 'currentColor' : 'none'} />
    </svg>
  )
}
