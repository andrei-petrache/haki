import { useId } from 'react'
import { RANKS } from './rank'

const SHIELD = 'M60 12 96 30V68C96 88 80 101 60 110 40 101 24 88 24 68V30Z'
const FACE = 'M60 23 87 36.5V67C87 82 75 92 60 99 45 92 33 82 33 67V36.5Z'
/** Blades behind the shield, more of them the higher the rank. */
const WINGS = [
  '',
  'M22 44 6 34 16 60 24 66Z',
  'M22 44 4 30 14 58 24 66ZM24 70 10 68 24 86 32 90Z',
  'M24 32 8 12 12 42 22 50ZM22 52 2 42 12 68 24 72ZM25 76 12 78 28 94 36 96Z',
  'M26 28 10 4 11 34 22 46ZM22 48 1 32 9 60 23 68ZM23 71 6 66 20 86 31 90ZM33 93 26 98 46 108 50 106Z',
  'M27 27 12 0 10 30 22 45ZM22 46 0 24 6 54 22 64ZM22 66 2 56 12 80 27 86ZM29 88 16 90 36 106 44 103Z',
]

/**
 * A rank's emblem: a forged shield with its letter, winged from D up. Level
 * null: the empty shield. Decoration beside the rank's name.
 */
export default function RankEmblem({ level }: { level: number | null }) {
  const id = useId()
  const wing = WINGS[level ?? 0]
  return (
    <svg className={`emblem emblem-${level ?? 'none'}`} viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}m`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" className="metal-1" />
          <stop offset=".5" className="metal-2" />
          <stop offset="1" className="metal-3" />
        </linearGradient>
        <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="face-1" />
          <stop offset="1" className="face-2" />
        </linearGradient>
      </defs>
      {wing && (
        <g fill={`url(#${id}m)`} className="wings">
          <path d={wing} />
          <path d={wing} transform="matrix(-1 0 0 1 120 0)" />
        </g>
      )}
      <path d={SHIELD} fill={`url(#${id}m)`} />
      <path d={FACE} fill={`url(#${id}f)`} />
      <path className="glint" d="M60 23 33 36.5V60L60 40Z" />
      {level !== null && (
        <text x="60" y="78" textAnchor="middle">
          {RANKS[level].id}
        </text>
      )}
    </svg>
  )
}
