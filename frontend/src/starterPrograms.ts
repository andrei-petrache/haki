/** Ready-made programs for someone with none, built from the exercise catalog. */
import { createProgram, searchCatalogExercises } from './api'
import type { Program } from './api'
import { takeCatalogExercise } from './catalogExercise'
import type { Locale, MessageKey } from './i18n/i18n'

/** A catalog exercise by its English name, with sets and reps to aim for. */
type Planned = [name: string, sets: number, reps: number]

export type Starter = {
  name: MessageKey
  about: MessageKey
  days: { name: MessageKey; exercises: Planned[] }[]
}

export const STARTERS: Starter[] = [
  {
    name: 'starter.fullBody',
    about: 'starter.fullBodyAbout',
    days: [
      {
        name: 'starter.dayA',
        exercises: [
          ['Barbell Squat', 3, 8],
          ['Barbell Bench Press - Medium Grip', 3, 8],
          ['Seated Cable Rows', 3, 10],
          ['Side Lateral Raise', 2, 12],
          ['Crunches', 3, 15],
        ],
      },
      {
        name: 'starter.dayB',
        exercises: [
          ['Romanian Deadlift', 3, 8],
          ['Dumbbell Shoulder Press', 3, 10],
          ['Wide-Grip Lat Pulldown', 3, 10],
          ['Leg Extensions', 2, 12],
          ['Dumbbell Bicep Curl', 2, 12],
        ],
      },
      {
        name: 'starter.dayC',
        exercises: [
          ['Leg Press', 3, 10],
          ['Incline Dumbbell Press', 3, 10],
          ['One-Arm Dumbbell Row', 3, 10],
          ['Lying Leg Curls', 2, 12],
          ['Triceps Pushdown', 2, 12],
        ],
      },
    ],
  },
  {
    name: 'starter.ppl',
    about: 'starter.pplAbout',
    days: [
      {
        name: 'starter.push',
        exercises: [
          ['Barbell Bench Press - Medium Grip', 4, 8],
          ['Standing Military Press', 3, 8],
          ['Incline Dumbbell Press', 3, 10],
          ['Side Lateral Raise', 3, 12],
          ['Triceps Pushdown', 3, 12],
        ],
      },
      {
        name: 'starter.pull',
        exercises: [
          ['Bent Over Barbell Row', 4, 8],
          ['Wide-Grip Lat Pulldown', 3, 10],
          ['Seated Cable Rows', 3, 10],
          ['Face Pull', 3, 15],
          ['Barbell Curl', 3, 10],
        ],
      },
      {
        name: 'starter.legs',
        exercises: [
          ['Barbell Squat', 4, 8],
          ['Romanian Deadlift', 3, 8],
          ['Leg Press', 3, 10],
          ['Lying Leg Curls', 3, 12],
          ['Standing Calf Raises', 4, 12],
        ],
      },
    ],
  },
  {
    name: 'starter.home',
    about: 'starter.homeAbout',
    days: [
      {
        name: 'starter.dayA',
        exercises: [
          ['Goblet Squat', 3, 12],
          ['Pushups', 3, 10],
          ['One-Arm Dumbbell Row', 3, 10],
          ['Dumbbell Shoulder Press', 3, 10],
          ['Crunches', 3, 15],
        ],
      },
      {
        name: 'starter.dayB',
        exercises: [
          ['Dumbbell Lunges', 3, 10],
          ['Glute Bridge', 3, 15],
          ['Side Lateral Raise', 3, 12],
          ['Dumbbell Bicep Curl', 3, 12],
          ['Lying Leg Raise', 3, 12],
        ],
      },
    ],
  },
]

/**
 * Make it the user's own program: a copy of each exercise first, then the
 * program. A failure on the way leaves only exercises, which a second try
 * finds again.
 */
export async function addStarter(
  token: string,
  starter: Starter,
  locale: Locale,
  t: (key: MessageKey) => string,
): Promise<Program> {
  const names = [...new Set(starter.days.flatMap((day) => day.exercises.map(([name]) => name)))]
  const ids = new Map(
    await Promise.all(
      names.map(async (name): Promise<[string, number]> => {
        const found = (await searchCatalogExercises(token, name, 'en')).find((item) => item.name === name)
        if (!found) throw new Error(t('starter.missing'))
        const { exercise } = await takeCatalogExercise(token, found, locale, [])
        return [name, exercise.id]
      }),
    ),
  )
  return createProgram(token, {
    name: t(starter.name),
    days: starter.days.map((day, index) => ({
      position: index + 1,
      name: t(day.name),
      exercises: day.exercises.map(([name, sets, reps]) => ({
        exercise_id: ids.get(name)!,
        sets,
        reps,
        weight_kg: 0,
      })),
    })),
  })
}
