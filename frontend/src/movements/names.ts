/**
 * Which exercises have a drawing. Only those the drawing really shows, by
 * their catalog names (English and Romanian): a near variant (one arm, on a
 * machine, on an incline) gets none rather than a wrong lesson. An exercise
 * the user renamed is no longer known here, and shows no drawing.
 */
export type MovementId =
  | 'squat'
  | 'deadlift'
  | 'bench'
  | 'row'
  | 'press'
  | 'pullup'
  | 'pushup'
  | 'curl'
  | 'barbellCurl'
  | 'frontSquat'
  | 'gobletSquat'
  | 'airSquat'
  | 'romanian'
  | 'goodMorning'
  | 'hipThrust'
  | 'dumbbellBench'
  | 'dumbbellPress'
  | 'dips'
  | 'frontRaise'
  | 'pushdown'

const NAMES: Record<MovementId, readonly string[]> = {
  squat: ['Barbell Squat', 'Genuflexiuni cu bara'],
  deadlift: ['Barbell Deadlift', 'Îndreptări cu bara'],
  bench: [
    'Barbell Bench Press - Medium Grip',
    'Împins la piept cu bara',
  ],
  row: ['Bent Over Barbell Row', 'Ramat cu bara', 'Underhand Barbell Row', 'Ramat cu bara, priză supinată'],
  press: ['Standing Military Press', 'Împins deasupra capului cu bara, din picioare'],
  pullup: [
    'Pullups',
    'Tracțiuni',
    'Chin-Up',
    'Tracțiuni cu priză supinată',
    'Neutral-Grip Pull-Up',
    'Tracțiuni cu priză neutră',
  ],
  pushup: ['Pushups', 'Flotări'],
  curl: ['Dumbbell Bicep Curl', 'Flexii pentru biceps cu gantere'],
  barbellCurl: ['Barbell Curl', 'Flexii pentru biceps cu bara'],
  frontSquat: ['Front Barbell Squat', 'Genuflexiuni frontale cu bara'],
  gobletSquat: ['Goblet Squat', 'Genuflexiuni goblet'],
  airSquat: ['Bodyweight Squat', 'Genuflexiuni fără greutate'],
  romanian: ['Romanian Deadlift', 'Îndreptări românești'],
  goodMorning: ['Good Morning', 'Good morning cu bara'],
  hipThrust: ['Barbell Hip Thrust', 'Hip thrust cu bara'],
  dumbbellBench: ['Dumbbell Bench Press', 'Împins la piept cu gantere'],
  dumbbellPress: ['Standing Dumbbell Shoulder Press', 'Împins deasupra capului cu gantere, din picioare'],
  dips: ['Dips - Triceps Version', 'Flotări la paralele, pentru triceps'],
  frontRaise: ['Dumbbell Front Raise', 'Ridicări frontale cu gantere'],
  pushdown: ['Triceps Pushdown', 'Extensii pentru triceps la scripete'],
}

const BY_NAME = new Map(
  (Object.keys(NAMES) as MovementId[]).flatMap((id) => NAMES[id].map((name) => [name.toLowerCase(), id] as const)),
)

/** The drawing for an exercise, or null when none fits it. */
export function movementFor(exerciseName: string): MovementId | null {
  return BY_NAME.get(exerciseName.trim().toLowerCase()) ?? null
}
