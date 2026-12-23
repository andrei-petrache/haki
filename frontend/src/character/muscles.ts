/** The character's muscles, and how points make levels. */
import type { Muscles } from '../api'
import type { MessageKey } from '../i18n/i18n'

/** In the order of the ids in body.bin (scripts/sculpt-character.py). */
export const MUSCLES = [
  'chest_upper',
  'chest_mid',
  'chest_lower',
  'delt_front',
  'delt_side',
  'delt_rear',
  'biceps',
  'triceps',
  'forearms',
  'neck',
  'traps',
  'mid_back',
  'lats',
  'lower_back',
  'abs',
  'obliques',
  'glutes',
  'abductors',
  'adductors',
  'quads',
  'hamstrings',
  'calves',
] as const

export type MuscleId = (typeof MUSCLES)[number]

export const NAMES: Record<MuscleId, MessageKey> = {
  chest_upper: 'body.chestUpper',
  chest_mid: 'body.chestMid',
  chest_lower: 'body.chestLower',
  delt_front: 'body.deltFront',
  delt_side: 'body.deltSide',
  delt_rear: 'body.deltRear',
  biceps: 'muscle.biceps',
  triceps: 'muscle.triceps',
  forearms: 'muscle.forearms',
  neck: 'muscle.neck',
  traps: 'muscle.traps',
  mid_back: 'muscle.middleBack',
  lats: 'muscle.lats',
  lower_back: 'muscle.lowerBack',
  abs: 'muscle.abdominals',
  obliques: 'body.obliques',
  glutes: 'muscle.glutes',
  abductors: 'muscle.abductors',
  adductors: 'muscle.adductors',
  quads: 'muscle.quadriceps',
  hamstrings: 'muscle.hamstrings',
  calves: 'muscle.calves',
}

export const GROUPS: { name: MessageKey; muscles: MuscleId[] }[] = [
  { name: 'muscle.chest', muscles: ['chest_upper', 'chest_mid', 'chest_lower'] },
  { name: 'muscle.shoulders', muscles: ['delt_front', 'delt_side', 'delt_rear'] },
  { name: 'body.arms', muscles: ['biceps', 'triceps', 'forearms'] },
  { name: 'body.back', muscles: ['neck', 'traps', 'mid_back', 'lats', 'lower_back'] },
  { name: 'body.core', muscles: ['abs', 'obliques'] },
  { name: 'body.legs', muscles: ['glutes', 'quads', 'hamstrings', 'adductors', 'abductors', 'calves'] },
]

export type Level = { level: number; progress: number; missing: number }

/** Each level takes one point more than the one before: 1, 3, 6, 10, 15... */
export function levelOf(points: number): Level {
  const level = Math.floor((Math.sqrt(8 * points + 1) - 1) / 2)
  const start = (level * (level + 1)) / 2
  return { level, progress: (points - start) / (level + 1), missing: start + level + 1 - points }
}

/** 0 to 1: quick at first, then ever slower, as muscle is. */
export function sizeOf(points: number): number {
  return points / (points + 40)
}

export function characterLevel(muscles: Muscles['muscles']): number {
  return muscles.reduce((sum, muscle) => sum + levelOf(muscle.points).level, 0)
}
