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
  | 'latPulldown'
  | 'straightArmPulldown'
  | 'seatedRow'
  | 'inclineBench'
  | 'inclineDumbbell'
  | 'skullcrusher'
  | 'overheadExtension'
  | 'hammerCurl'
  | 'legExtension'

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
  latPulldown: [
    'Wide-Grip Lat Pulldown',
    'Tras la helcometru, priză largă',
    'Close-Grip Front Lat Pulldown',
    'Tras la helcometru, priză îngustă',
    'Underhand Lat Pulldown',
    'Tras la helcometru, priză supinată',
    'V-Bar Lat Pulldown',
    'Tras la helcometru, cu bara V',
  ],
  straightArmPulldown: [
    'Straight-Arm Pulldown',
    'Tras la scripete cu brațele întinse',
    'Rope Straight-Arm Pulldown',
    'Tras la scripete cu brațele întinse, cu frânghie',
  ],
  seatedRow: ['Seated Cable Rows', 'Ramat la scripete, șezând'],
  inclineBench: ['Barbell Incline Bench Press - Medium Grip', 'Împins înclinat cu bara'],
  inclineDumbbell: ['Incline Dumbbell Press', 'Împins înclinat cu gantere'],
  skullcrusher: ['EZ-Bar Skullcrusher', 'Extensii franceze cu bara EZ'],
  overheadExtension: ['Standing Dumbbell Triceps Extension', 'Extensii pentru triceps deasupra capului, din picioare'],
  hammerCurl: ['Hammer Curls', 'Flexii ciocan cu gantere'],
  legExtension: ['Leg Extensions', 'Extensii pentru cvadricepși la aparat'],
}

const BY_NAME = new Map(
  (Object.keys(NAMES) as MovementId[]).flatMap((id) => NAMES[id].map((name) => [name.toLowerCase(), id] as const)),
)

/** The drawing for an exercise, or null when none fits it. */
export function movementFor(exerciseName: string): MovementId | null {
  return BY_NAME.get(exerciseName.trim().toLowerCase()) ?? null
}
