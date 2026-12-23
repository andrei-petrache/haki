/**
 * The rank: how many of the last twelve weeks had a workout. Only that, from
 * GET /progress, so it can be read and checked by hand: a week off costs a
 * step, coming back earns it again. Five metals, each harder than the last.
 */
import type { MessageKey } from './i18n/i18n'

export type RankId = 'iron' | 'steel' | 'tempered' | 'damascus' | 'obsidian'

export const RANKS: { id: RankId; from: number; name: MessageKey }[] = [
  { id: 'iron', from: 1, name: 'rank.iron' },
  { id: 'steel', from: 3, name: 'rank.steel' },
  { id: 'tempered', from: 6, name: 'rank.tempered' },
  { id: 'damascus', from: 9, name: 'rank.damascus' },
  { id: 'obsidian', from: 12, name: 'rank.obsidian' },
]

export type Rank = {
  // Null before the first workout
  level: number | null
  weeksTrained: number
  // The next metal and how many more weeks it takes; null at the top
  next: { level: number; missing: number } | null
}

export function rankOf(weeks: { workouts: number }[]): Rank {
  const weeksTrained = weeks.filter((week) => week.workouts > 0).length
  const reached = RANKS.findLastIndex((rank) => weeksTrained >= rank.from)
  const after = reached + 1
  return {
    level: reached === -1 ? null : reached,
    weeksTrained,
    next: after < RANKS.length ? { level: after, missing: RANKS[after].from - weeksTrained } : null,
  }
}
