/**
 * The rank, E to S: how many of the last twelve weeks had a workout. Only
 * that, so it can be read and checked by hand: a week off costs a step, coming
 * back earns it again. The level (app/hunter.py) counts all the work done; the
 * rank says whether it goes on.
 */
export type RankId = 'E' | 'D' | 'C' | 'B' | 'A' | 'S'

export const RANKS: { id: RankId; from: number }[] = [
  { id: 'E', from: 1 },
  { id: 'D', from: 2 },
  { id: 'C', from: 4 },
  { id: 'B', from: 7 },
  { id: 'A', from: 10 },
  { id: 'S', from: 12 },
]

export type Rank = {
  // Its place in RANKS; null before the first workout
  level: number | null
  weeksTrained: number
  // The next rank and how many more weeks it takes; null at the top
  next: { level: number; missing: number } | null
}

export function rankFor(weeksTrained: number): Rank {
  const reached = RANKS.findLastIndex((rank) => weeksTrained >= rank.from)
  const after = reached + 1
  return {
    level: reached === -1 ? null : reached,
    weeksTrained,
    next: after < RANKS.length ? { level: after, missing: RANKS[after].from - weeksTrained } : null,
  }
}

export function rankOf(weeks: { workouts: number }[]): Rank {
  return rankFor(weeks.filter((week) => week.workouts > 0).length)
}
