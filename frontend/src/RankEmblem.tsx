import { useId } from 'react'

/** The blades of each metal's emblem, as angles from upright. */
const BLADES = [
  [0],
  [-32, 32],
  [-52, 0, 52],
  [-72, -26, 26, 72],
  [-90, -54, -18, 18, 54, 90, 126, 162, 198, 234],
]

/**
 * A rank's emblem, forged of blades: one for iron, a crown of them for
 * obsidian. Level null: the empty mould. Decoration beside the rank's name.
 */
export default function RankEmblem({ level }: { level: number | null }) {
  const id = useId()
  const blades = BLADES[level ?? 0]
  const radial = level === 4
  // The fan stands on the guard; the crown turns around its middle
  const origin = radial ? [60, 60] : [60, 94]
  const long = radial ? 50 : 82
  const wide = radial ? 7 : 10
  return (
    <svg className={`emblem emblem-${level ?? 'none'}`} viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}l`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="metal-1" />
          <stop offset="1" className="metal-2" />
        </linearGradient>
        <linearGradient id={`${id}d`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="metal-2" />
          <stop offset="1" className="metal-3" />
        </linearGradient>
      </defs>
      {blades.map((angle, i) => {
        // The middle of the fan stands tallest
        const reach = radial ? long - (i % 2) * 12 : long - Math.abs(angle) * 0.36
        return (
          <g key={angle} transform={`translate(${origin[0]} ${origin[1]}) rotate(${angle})`}>
            <path d={`M0 ${-reach}L${-wide} ${-reach + 20}L${-wide * 0.7} 0H0Z`} fill={`url(#${id}l)`} />
            <path d={`M0 ${-reach}L${wide} ${-reach + 20}L${wide * 0.7} 0H0Z`} fill={`url(#${id}d)`} />
            {level === 3 && (
              <path
                className="grain"
                d={`M${-wide} ${-reach + 26}q5 5 10 0t9 0M${-wide} ${-reach + 36}q5 5 10 0t9 0M${-wide} ${-reach + 46}q5 5 10 0t9 0`}
              />
            )}
          </g>
        )
      })}
      {radial ? (
        <path className="core" d="M60 44 74 60 60 76 46 60Z" />
      ) : (
        <>
          <path className="guard" d="M28 90H92L84 100H36Z" />
          <path className="core" d="M60 84 69 95 60 106 51 95Z" />
        </>
      )}
    </svg>
  )
}
