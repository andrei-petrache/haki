/** The library of ready-made programs, built from the exercise catalog. */
import { createProgram, searchCatalogExercises } from './api'
import type { CatalogExercise, Program } from './api'
import { takeCatalogExercise } from './catalogExercise'
import type { Locale, MessageKey } from './i18n/i18n'

/** A catalog exercise by its English name, with sets and reps to aim for. */
type Planned = [name: string, sets: number, reps: number]

export type Starter = {
  name: MessageKey
  about: MessageKey
  days: { name: MessageKey; exercises: Planned[] }[]
}

/** How long each is meant to be followed; the server makes the 6th and 12th week easy */
export const STARTER_WEEKS = 12

/*
 * Written for Haki on what reviews of the research agree on (ACSM position
 * stand, 2026): each muscle about twice a week, around ten sets for size,
 * two or three heavy sets for strength. Two days a week and the first
 * programs do less, on purpose.
 */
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
    name: 'starter.twoDays',
    about: 'starter.twoDaysAbout',
    days: [
      {
        name: 'starter.dayA',
        exercises: [
          ['Barbell Squat', 4, 8],
          ['Barbell Bench Press - Medium Grip', 4, 8],
          ['Seated Cable Rows', 4, 10],
          ['Side Lateral Raise', 3, 12],
          ['Lying Leg Curls', 3, 12],
        ],
      },
      {
        name: 'starter.dayB',
        exercises: [
          ['Barbell Deadlift', 3, 5],
          ['Standing Military Press', 4, 8],
          ['Wide-Grip Lat Pulldown', 4, 10],
          ['Leg Press', 3, 10],
          ['Incline Dumbbell Press', 3, 10],
        ],
      },
    ],
  },
  {
    name: 'starter.upperLower',
    about: 'starter.upperLowerAbout',
    days: [
      {
        name: 'starter.upper',
        exercises: [
          ['Barbell Bench Press - Medium Grip', 4, 6],
          ['Bent Over Barbell Row', 4, 8],
          ['Standing Military Press', 3, 8],
          ['Wide-Grip Lat Pulldown', 3, 10],
          ['Barbell Curl', 2, 10],
          ['Triceps Pushdown', 2, 12],
        ],
      },
      {
        name: 'starter.lower',
        exercises: [
          ['Barbell Squat', 4, 6],
          ['Romanian Deadlift', 3, 8],
          ['Leg Press', 3, 10],
          ['Lying Leg Curls', 3, 12],
          ['Standing Calf Raises', 4, 12],
        ],
      },
      {
        name: 'starter.upperB',
        exercises: [
          ['Incline Dumbbell Press', 4, 10],
          ['Seated Cable Rows', 4, 10],
          ['Chin-Up', 3, 8],
          ['Side Lateral Raise', 3, 15],
          ['Hammer Curls', 3, 12],
          ['Cable Overhead Triceps Extension', 3, 12],
        ],
      },
      {
        name: 'starter.lowerB',
        exercises: [
          ['Barbell Deadlift', 3, 5],
          ['Dumbbell Lunges', 3, 10],
          ['Leg Extensions', 3, 12],
          ['Lying Leg Curls', 3, 10],
          ['Seated Calf Raise', 3, 15],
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
      {
        name: 'starter.pushB',
        exercises: [
          ['Barbell Incline Bench Press - Medium Grip', 4, 8],
          ['Dumbbell Shoulder Press', 3, 10],
          ['Dumbbell Flyes', 3, 12],
          ['Side Lateral Raise', 3, 15],
          ['Cable Overhead Triceps Extension', 3, 12],
        ],
      },
      {
        name: 'starter.pullB',
        exercises: [
          ['Pullups', 4, 8],
          ['One-Arm Dumbbell Row', 3, 10],
          ['Face Pull', 3, 15],
          ['Hammer Curls', 3, 12],
          ['Hyperextensions (Back Extensions)', 3, 12],
        ],
      },
      {
        name: 'starter.legsB',
        exercises: [
          ['Barbell Deadlift', 3, 5],
          ['Leg Press', 4, 10],
          ['Dumbbell Lunges', 3, 10],
          ['Lying Leg Curls', 3, 12],
          ['Seated Calf Raise', 4, 15],
        ],
      },
    ],
  },
  {
    name: 'starter.strength',
    about: 'starter.strengthAbout',
    days: [
      {
        name: 'starter.dayA',
        exercises: [
          ['Barbell Squat', 4, 5],
          ['Barbell Bench Press - Medium Grip', 4, 5],
          ['Bent Over Barbell Row', 4, 5],
        ],
      },
      {
        name: 'starter.dayB',
        exercises: [
          ['Barbell Deadlift', 3, 5],
          ['Standing Military Press', 4, 5],
          ['Wide-Grip Lat Pulldown', 3, 8],
        ],
      },
      {
        name: 'starter.dayC',
        exercises: [
          ['Barbell Squat', 3, 5],
          ['Barbell Bench Press - Medium Grip', 3, 5],
          ['Chin-Up', 3, 8],
          ['Hanging Leg Raise', 3, 10],
        ],
      },
    ],
  },
  {
    name: 'starter.glutes',
    about: 'starter.glutesAbout',
    days: [
      {
        name: 'starter.glutesA',
        exercises: [
          ['Barbell Hip Thrust', 4, 8],
          ['Barbell Squat', 3, 8],
          ['Romanian Deadlift', 3, 10],
          ['Cable Glute Kickback', 3, 12],
        ],
      },
      {
        name: 'starter.upper',
        exercises: [
          ['Wide-Grip Lat Pulldown', 3, 10],
          ['Dumbbell Shoulder Press', 3, 10],
          ['Seated Cable Rows', 3, 10],
          ['Incline Dumbbell Press', 3, 10],
        ],
      },
      {
        name: 'starter.glutesB',
        exercises: [
          ['Barbell Glute Bridge', 4, 10],
          ['Leg Press', 3, 12],
          ['Dumbbell Lunges', 3, 10],
          ['Lying Leg Curls', 3, 12],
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
      {
        name: 'starter.dayC',
        exercises: [
          ['Split Squat with Dumbbells', 3, 10],
          ['Pushups', 3, 12],
          ['Dumbbell Stiff-Legged Deadlift', 3, 10],
          ['Reverse Flyes', 3, 12],
          ['Hammer Curls', 3, 12],
        ],
      },
    ],
  },
  {
    name: 'starter.bodyweight',
    about: 'starter.bodyweightAbout',
    days: [
      {
        name: 'starter.dayA',
        exercises: [
          ['Bodyweight Squat', 3, 15],
          ['Pushups', 3, 10],
          ['Inverted Row', 3, 8],
          ['Glute Bridge', 3, 15],
          ['Crunches', 3, 15],
        ],
      },
      {
        name: 'starter.dayB',
        exercises: [
          ['Bodyweight Walking Lunge', 3, 10],
          ['Incline Push-Up', 3, 12],
          ['Superman', 3, 12],
          ['Single-Leg Glute Bridge', 3, 10],
          ['Lying Leg Raise', 3, 12],
        ],
      },
      {
        name: 'starter.dayC',
        exercises: [
          ['Bodyweight Squat', 4, 15],
          ['Bench Dips', 3, 10],
          ['Pushups', 3, 10],
          ['Superman', 3, 12],
          ['Mountain Climbers', 3, 20],
        ],
      },
    ],
  },
]

/** The catalog's exercises of a program, by the English name used here. */
export async function starterExercises(
  token: string,
  starter: Starter,
  t: (key: MessageKey) => string,
): Promise<Map<string, CatalogExercise>> {
  const names = [...new Set(starter.days.flatMap((day) => day.exercises.map(([name]) => name)))]
  return new Map(
    await Promise.all(
      names.map(async (name): Promise<[string, CatalogExercise]> => {
        const found = (await searchCatalogExercises(token, name, 'en')).find((item) => item.name === name)
        if (!found) throw new Error(t('starter.missing'))
        return [name, found]
      }),
    ),
  )
}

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
  const ids = new Map(
    await Promise.all(
      [...(await starterExercises(token, starter, t))].map(async ([name, item]): Promise<[string, number]> => {
        const { exercise } = await takeCatalogExercise(token, item, locale, [])
        return [name, exercise.id]
      }),
    ),
  )
  return createProgram(token, {
    name: t(starter.name),
    weeks: STARTER_WEEKS,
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
