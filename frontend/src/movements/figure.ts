/**
 * The drawn athlete: a side view posed from joint angles, so one figure does
 * every movement. A movement is a few key poses; pose() blends between them
 * and draw() paints the result as SVG, the working muscles lit. Our own
 * drawing, no pictures or data from elsewhere. Units are about centimetres,
 * y up, the floor at 0; angles in degrees, 0 forward, 90 up.
 */
import type { MovementId } from './names'

type Point = [number, number]
type Muscle = 'quad' | 'ham' | 'glute' | 'erector' | 'lat' | 'chest' | 'delt' | 'rear' | 'bi' | 'tri' | 'fore'

/** One key pose: where the hip is (or the foot stays), and the angles from it. */
type Pose = {
  hip?: Point
  thigh: number // hip to knee
  shin: number // knee to ankle
  torso: number // hip to shoulder
  // The hand: a place, a place from the shoulder, or the arm's two angles
  hand?: Point
  fromShoulder?: Point
  upperArm?: number
  forearm?: number
  // The upper arm as seen, when it points toward the viewer (bench)
  armScale?: number
}

type Feet = 'flat' | 'toes' | 'hanging' | 'plate' | 'free'

type Movement = {
  // disc: a dumbbell seen from its end; goblet: one held upright; roller: the
  // pad of a leg machine, pushed by the shin
  load: 'bar' | 'dumbbell' | 'disc' | 'goblet' | 'cable' | 'roller' | 'fixed' | 'none'
  // What the body lies on, leans on or hangs from
  support?: 'bench' | 'incline' | 'block' | 'pullupBar' | 'dipBars' | 'pulldownSeat' | 'rowSeat' | 'legSeat'
  // Where the cable comes from, unless it is the high one in front
  pulley?: Point
  // The plates' size, 19 unless said
  plate?: number
  // plate: the soles against an upright plate; free: they turn with the shin
  feet?: Feet
  // Bent over, the head looks a little ahead, not at the floor
  looksAhead?: boolean
  // On the hands and toes: the front of the body is the side below
  facesDown?: boolean
  // Where the foot stays; without it the hip's place comes from the pose
  foot?: Point
  // Which way the elbow bends
  elbow: 1 | -1
  // The way to the end pose is the easy half (squat, bench, push-up)
  lowersFirst?: boolean
  primary: Muscle[]
  secondary: Muscle[]
  keys: [at: number, pose: Pose][]
}

const STAND = { thigh: -90, shin: -90, torso: 88 }
const FEET: Point = [0, 7]
const BAR_HANGS: Point = [2, 208]
const DIP_BARS: Point = [6, 100]
// The bar on the front of the shoulders, the elbows high in front of it
const RACK = { fromShoulder: [8, 11] as Point, armScale: 1.1 }
const PULLEY: Point = [44, 226]
const INCLINE = { hip: [20, 54] as Point, thigh: 3, shin: -97, torso: 142 }
const SEATED = { hip: [-8, 55] as Point, thigh: 0, shin: -90 }
const LYING = { hip: [22, 56] as Point, thigh: 8, shin: -97, torso: 180 }

export const MOVEMENTS: Record<MovementId, Movement> = {
  squat: {
    load: 'bar',
    looksAhead: true,
    foot: FEET,
    elbow: 1,
    lowersFirst: true,
    primary: ['quad', 'glute'],
    secondary: ['ham', 'erector'],
    keys: [
      [0, { ...STAND, fromShoulder: [-10, 2] }],
      [0.5, { thigh: -44, shin: -100, torso: 62, fromShoulder: [-11, 3] }],
      [1, { thigh: 2, shin: -111, torso: 54, fromShoulder: [-12, 4] }],
    ],
  },
  deadlift: {
    load: 'bar',
    plate: 22,
    looksAhead: true,
    foot: FEET,
    elbow: -1,
    primary: ['glute', 'ham'],
    secondary: ['erector', 'quad'],
    keys: [
      [0, { thigh: -27, shin: -101, torso: 30, hand: [9, 24] }],
      [0.45, { thigh: -62, shin: -92, torso: 50, hand: [8, 64] }],
      [1, { ...STAND, torso: 91, hand: [9, 86] }],
    ],
  },
  bench: {
    load: 'bar',
    support: 'bench',
    elbow: -1,
    lowersFirst: true,
    primary: ['chest'],
    secondary: ['tri', 'delt'],
    keys: [
      [0, { ...LYING, hand: [-34, 126] }],
      [1, { ...LYING, hand: [-16, 74], armScale: 0.8 }],
    ],
  },
  row: {
    load: 'bar',
    looksAhead: true,
    foot: FEET,
    elbow: -1,
    primary: ['lat'],
    secondary: ['bi', 'rear'],
    keys: [
      [0, { thigh: -68, shin: -101, torso: 36, hand: [20, 58] }],
      [1, { thigh: -68, shin: -101, torso: 38, hand: [4, 98] }],
    ],
  },
  press: {
    load: 'bar',
    foot: FEET,
    elbow: -1,
    primary: ['delt'],
    secondary: ['tri'],
    keys: [
      [0, { ...STAND, torso: 93, hand: [14, 160] }],
      [0.5, { ...STAND, torso: 95, hand: [13, 196] }],
      [1, { ...STAND, torso: 89, hand: [3, 227] }],
    ],
  },
  pullup: {
    load: 'fixed',
    support: 'pullupBar',
    feet: 'hanging',
    elbow: -1,
    primary: ['lat'],
    secondary: ['bi'],
    keys: [
      [0, { hip: [-3, 83], thigh: -80, shin: -146, torso: 88, hand: BAR_HANGS }],
      [1, { hip: [-15, 143], thigh: -76, shin: -140, torso: 79, hand: BAR_HANGS }],
    ],
  },
  pushup: {
    load: 'none',
    feet: 'toes',
    facesDown: true,
    foot: [84, 12],
    elbow: 1,
    lowersFirst: true,
    primary: ['chest'],
    secondary: ['tri', 'delt'],
    keys: [
      [0, { thigh: -25, shin: -25, torso: 155, hand: [-52, 4] }],
      [1, { thigh: -8, shin: -8, torso: 172, hand: [-52, 4] }],
    ],
  },
  curl: {
    load: 'disc',
    foot: FEET,
    elbow: -1,
    primary: ['bi'],
    secondary: ['fore'],
    keys: [
      [0, { ...STAND, upperArm: -91, forearm: -84 }],
      [1, { ...STAND, upperArm: -84, forearm: 58 }],
    ],
  },
  barbellCurl: {
    load: 'bar',
    plate: 13,
    foot: FEET,
    elbow: -1,
    primary: ['bi'],
    secondary: ['fore'],
    keys: [
      [0, { ...STAND, upperArm: -91, forearm: -80 }],
      [1, { ...STAND, upperArm: -84, forearm: 58 }],
    ],
  },
  frontSquat: {
    load: 'bar',
    looksAhead: true,
    foot: FEET,
    elbow: -1,
    lowersFirst: true,
    primary: ['quad', 'glute'],
    secondary: ['erector'],
    keys: [
      [0, { ...STAND, ...RACK }],
      [0.5, { thigh: -42, shin: -102, torso: 74, ...RACK }],
      [1, { thigh: 4, shin: -115, torso: 68, ...RACK }],
    ],
  },
  gobletSquat: {
    load: 'goblet',
    looksAhead: true,
    foot: FEET,
    elbow: -1,
    lowersFirst: true,
    primary: ['quad', 'glute'],
    secondary: ['ham'],
    keys: [
      [0, { ...STAND, fromShoulder: [20, -15] }],
      [0.5, { thigh: -42, shin: -102, torso: 72, fromShoulder: [22, -13] }],
      [1, { thigh: 4, shin: -115, torso: 66, fromShoulder: [23, -11] }],
    ],
  },
  airSquat: {
    load: 'none',
    looksAhead: true,
    foot: FEET,
    elbow: -1,
    lowersFirst: true,
    primary: ['quad', 'glute'],
    secondary: ['ham'],
    keys: [
      [0, { ...STAND, upperArm: -88, forearm: -80 }],
      [0.5, { thigh: -44, shin: -100, torso: 66, upperArm: -36, forearm: -26 }],
      [1, { thigh: 2, shin: -112, torso: 58, upperArm: 0, forearm: 6 }],
    ],
  },
  romanian: {
    load: 'bar',
    looksAhead: true,
    foot: FEET,
    elbow: -1,
    lowersFirst: true,
    primary: ['ham', 'glute'],
    secondary: ['erector'],
    keys: [
      [0, { ...STAND, torso: 90, hand: [9, 87] }],
      [0.5, { thigh: -80, shin: -89, torso: 58, hand: [12, 74] }],
      [1, { thigh: -70, shin: -88, torso: 22, hand: [13, 53] }],
    ],
  },
  goodMorning: {
    load: 'bar',
    looksAhead: true,
    foot: FEET,
    elbow: 1,
    lowersFirst: true,
    primary: ['ham', 'glute'],
    secondary: ['erector'],
    keys: [
      [0, { ...STAND, fromShoulder: [-10, 2] }],
      [1, { thigh: -70, shin: -88, torso: 26, fromShoulder: [-5, 11] }],
    ],
  },
  hipThrust: {
    load: 'bar',
    support: 'block',
    foot: [52, 7],
    elbow: 1,
    primary: ['glute'],
    secondary: ['ham'],
    keys: [
      [0, { thigh: 35.5, shin: -70.5, torso: 152, hand: [4, 42] }],
      [1, { thigh: 0, shin: -90, torso: 182, hand: [6, 71] }],
    ],
  },
  dumbbellBench: {
    load: 'disc',
    support: 'bench',
    elbow: -1,
    lowersFirst: true,
    primary: ['chest'],
    secondary: ['tri', 'delt'],
    keys: [
      [0, { ...LYING, hand: [-34, 126] }],
      [1, { ...LYING, hand: [-20, 76], armScale: 0.8 }],
    ],
  },
  dumbbellPress: {
    load: 'disc',
    foot: FEET,
    elbow: -1,
    primary: ['delt'],
    secondary: ['tri'],
    keys: [
      [0, { ...STAND, torso: 91, hand: [13, 168] }],
      [1, { ...STAND, torso: 89, hand: [4, 227] }],
    ],
  },
  dips: {
    load: 'fixed',
    support: 'dipBars',
    feet: 'hanging',
    elbow: -1,
    lowersFirst: true,
    primary: ['tri'],
    secondary: ['chest', 'delt'],
    keys: [
      [0, { hip: [-4, 114], thigh: -80, shin: -150, torso: 84, hand: DIP_BARS }],
      [1, { hip: [-3, 81], thigh: -76, shin: -164, torso: 72, hand: DIP_BARS }],
    ],
  },
  frontRaise: {
    load: 'disc',
    foot: FEET,
    elbow: -1,
    primary: ['delt'],
    secondary: [],
    keys: [
      [0, { ...STAND, torso: 90, upperArm: -86, forearm: -80 }],
      [1, { ...STAND, torso: 90, upperArm: -2, forearm: 4 }],
    ],
  },
  pushdown: {
    load: 'cable',
    foot: FEET,
    elbow: -1,
    primary: ['tri'],
    secondary: ['fore'],
    keys: [
      [0, { ...STAND, torso: 83, upperArm: -88, forearm: 38 }],
      [1, { ...STAND, torso: 83, upperArm: -90, forearm: -80 }],
    ],
  },
  latPulldown: {
    load: 'cable',
    support: 'pulldownSeat',
    pulley: [16, 226],
    elbow: -1,
    primary: ['lat'],
    secondary: ['bi', 'rear'],
    keys: [
      [0, { ...SEATED, torso: 88, hand: [14, 178] }],
      [1, { ...SEATED, torso: 102, hand: [6, 116] }],
    ],
  },
  straightArmPulldown: {
    load: 'cable',
    pulley: [84, 226],
    foot: FEET,
    elbow: -1,
    primary: ['lat'],
    secondary: ['tri'],
    keys: [
      [0, { ...STAND, torso: 70, upperArm: 28, forearm: 36 }],
      [1, { ...STAND, torso: 78, upperArm: -84, forearm: -74 }],
    ],
  },
  seatedRow: {
    load: 'cable',
    support: 'rowSeat',
    pulley: [104, 72],
    feet: 'plate',
    elbow: -1,
    primary: ['lat'],
    secondary: ['bi', 'rear'],
    keys: [
      [0, { hip: [-20, 49], thigh: 14, shin: -36, torso: 76, hand: [57, 80] }],
      [1, { hip: [-20, 49], thigh: 14, shin: -36, torso: 94, hand: [2, 76] }],
    ],
  },
  inclineBench: {
    load: 'bar',
    support: 'incline',
    elbow: -1,
    lowersFirst: true,
    primary: ['chest'],
    secondary: ['delt', 'tri'],
    keys: [
      [0, { ...INCLINE, hand: [-21, 158] }],
      [1, { ...INCLINE, hand: [-6, 104], armScale: 0.8 }],
    ],
  },
  inclineDumbbell: {
    load: 'disc',
    support: 'incline',
    elbow: -1,
    lowersFirst: true,
    primary: ['chest'],
    secondary: ['delt', 'tri'],
    keys: [
      [0, { ...INCLINE, hand: [-21, 158] }],
      [1, { ...INCLINE, hand: [-12, 104], armScale: 0.8 }],
    ],
  },
  skullcrusher: {
    load: 'bar',
    support: 'bench',
    plate: 12,
    elbow: -1,
    lowersFirst: true,
    primary: ['tri'],
    secondary: ['fore'],
    keys: [
      [0, { ...LYING, upperArm: 97, forearm: 95 }],
      [1, { ...LYING, upperArm: 100, forearm: 198 }],
    ],
  },
  overheadExtension: {
    load: 'goblet',
    foot: FEET,
    elbow: -1,
    lowersFirst: true,
    primary: ['tri'],
    secondary: [],
    keys: [
      [0, { ...STAND, upperArm: 84, forearm: 92 }],
      [1, { ...STAND, upperArm: 80, forearm: 222 }],
    ],
  },
  hammerCurl: {
    load: 'dumbbell',
    foot: FEET,
    elbow: -1,
    primary: ['bi'],
    secondary: ['fore'],
    keys: [
      [0, { ...STAND, upperArm: -92, forearm: -84 }],
      [1, { ...STAND, upperArm: -86, forearm: 62 }],
    ],
  },
  legExtension: {
    load: 'roller',
    support: 'legSeat',
    feet: 'free',
    elbow: -1,
    primary: ['quad'],
    secondary: [],
    keys: [
      [0, { hip: [-22, 63], thigh: 0, shin: -98, torso: 100, hand: [-14, 52] }],
      [1, { hip: [-22, 63], thigh: 2, shin: -4, torso: 102, hand: [-14, 52] }],
    ],
  },
}

/** The part of the drawing each movement needs: x, y, width, height. */
export const VIEW: Record<MovementId, string> = {
  squat: '-125 -218 250 228',
  deadlift: '-125 -218 250 228',
  bench: '-130 -165 260 175',
  row: '-120 -190 240 200',
  press: '-130 -262 260 272',
  pullup: '-130 -262 260 272',
  pushup: '-130 -130 260 140',
  curl: '-125 -218 250 228',
  barbellCurl: '-125 -218 250 228',
  frontSquat: '-125 -218 250 228',
  gobletSquat: '-125 -218 250 228',
  airSquat: '-125 -218 250 228',
  romanian: '-125 -218 250 228',
  goodMorning: '-125 -218 250 228',
  hipThrust: '-130 -145 260 155',
  dumbbellBench: '-130 -165 260 175',
  dumbbellPress: '-130 -262 260 272',
  dips: '-125 -225 250 235',
  frontRaise: '-110 -218 250 228',
  pushdown: '-110 -245 250 255',
  latPulldown: '-120 -245 250 255',
  straightArmPulldown: '-105 -245 250 255',
  seatedRow: '-115 -165 260 175',
  inclineBench: '-130 -190 260 200',
  inclineDumbbell: '-130 -190 260 200',
  skullcrusher: '-130 -165 260 175',
  overheadExtension: '-130 -262 260 272',
  hammerCurl: '-125 -218 250 228',
  legExtension: '-125 -170 250 180',
}

const LENGTH = { shin: 47, thigh: 47, torso: 56, upperArm: 36, forearm: 35, head: 25 }
const RAD = Math.PI / 180

const from = (p: Point, angle: number, length: number): Point => [
  p[0] + length * Math.cos(angle * RAD),
  p[1] + length * Math.sin(angle * RAD),
]
const angleOf = (a: Point, b: Point) => Math.atan2(b[1] - a[1], b[0] - a[0]) / RAD
const lengthOf = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1])
const blend = (a: number, b: number, t: number) => a + (b - a) * t
const between = (a: Point, b: Point, t: number): Point => [blend(a[0], b[0], t), blend(a[1], b[1], t)]

export type Joints = Record<'hip' | 'knee' | 'ankle' | 'shoulder' | 'elbow' | 'hand' | 'head', Point>

/** The joints of a movement at t: 0 its start, 1 its end. */
export function pose(id: MovementId, t: number): Joints {
  const { keys, foot, elbow: bend, looksAhead, support } = MOVEMENTS[id]
  let i = 0
  while (i < keys.length - 2 && t > keys[i + 1][0]) i++
  const [t0, a] = keys[i]
  const [t1, b] = keys[i + 1]
  const u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)))

  let hip: Point = a.hip && b.hip ? between(a.hip, b.hip, u) : [0, 0]
  let knee = from(hip, blend(a.thigh, b.thigh, u), LENGTH.thigh)
  let ankle = from(knee, blend(a.shin, b.shin, u), LENGTH.shin)
  if (foot) {
    // The foot stays: the whole leg moves to it
    const dx = foot[0] - ankle[0]
    const dy = foot[1] - ankle[1]
    hip = [hip[0] + dx, hip[1] + dy]
    knee = [knee[0] + dx, knee[1] + dy]
    ankle = foot
  }
  const torso = blend(a.torso, b.torso, u)
  const shoulder = from(hip, torso, LENGTH.torso)

  let elbow: Point
  let hand: Point
  if (a.upperArm !== undefined && b.upperArm !== undefined) {
    elbow = from(shoulder, blend(a.upperArm, b.upperArm, u), LENGTH.upperArm)
    hand = from(elbow, blend(a.forearm ?? 0, b.forearm ?? 0, u), LENGTH.forearm)
  } else {
    if (a.hand && b.hand) {
      hand = between(a.hand, b.hand, u)
    } else {
      const [x, y] = between(a.fromShoulder ?? [0, 0], b.fromShoulder ?? [0, 0], u)
      hand = [shoulder[0] + x, shoulder[1] + y]
    }
    // Two bones and the distance between their ends give the elbow
    const upper = LENGTH.upperArm * blend(a.armScale ?? 1, b.armScale ?? 1, u)
    const reach = Math.min(lengthOf(shoulder, hand), upper + LENGTH.forearm - 0.05)
    const cos = (upper ** 2 + reach ** 2 - LENGTH.forearm ** 2) / (2 * upper * reach)
    const open = Math.acos(Math.max(-1, Math.min(1, cos))) / RAD
    // No further than a straight arm reaches
    const toHand = angleOf(shoulder, hand)
    hand = from(shoulder, toHand, reach)
    elbow = from(shoulder, toHand + bend * open, upper)
  }
  const lift = looksAhead ? (88 - torso) * 0.35 : 0
  const head = from(shoulder, torso + lift - (support === 'bench' || support === 'incline' ? 0 : 4), LENGTH.head)
  return { hip, knee, ankle, shoulder, elbow, hand, head }
}

/* ---------- Painting ---------- */

const COLOUR = {
  line: '#0b0b0f',
  skin: '#f0c4a4',
  skinFar: '#8a625c',
  cloth: '#343945',
  clothFar: '#20232b',
  shirt: '#dfe3ea',
  shoe: '#f2f0ee',
  shoeFar: '#9ba1ad',
  hair: '#1b1d24',
  shine: '#6f7787',
  steel: '#7b8290',
  iron: '#343945',
  ironEdge: '#8a919f',
  band: '#c8102e',
  hot: '#e5162f',
  hotCore: '#ffb3a6',
  warm: '#d9785f',
}

/** Black ink on a light ground, as in a printed manga: one crimson, no greys. */
const PRINT: typeof COLOUR = {
  line: '#0e0e11',
  skin: '#f4efe5',
  skinFar: '#8d877c',
  cloth: '#0e0e11',
  clothFar: '#3a3834',
  shirt: '#0e0e11',
  shoe: '#f4efe5',
  shoeFar: '#8d877c',
  hair: '#0e0e11',
  shine: '#f4efe5',
  steel: '#0e0e11',
  iron: '#b3aa99',
  ironEdge: '#0e0e11',
  band: '#d0102f',
  hot: '#d0102f',
  hotCore: '#ff5a66',
  warm: '#8c1226',
}

// The inks of the drawing being made: draw() sets them, nothing waits in between
let INK = COLOUR

const n = (value: number) => value.toFixed(1)
const at = (p: Point) => `${n(p[0])} ${n(-p[1])}`

/** A limb that tapers from ra to rb, fuller in the middle, inked. */
function limb(a: Point, b: Point, ra: number, rb: number, belly: number, fill: string): string {
  const angle = angleOf(a, b)
  const middle = from(a, angle, lengthOf(a, b) * 0.38)
  const wide = Math.max(ra, rb) + belly
  const side = (p: Point, k: 1 | -1, r: number) => at(from(p, angle + k * 90, r))
  return (
    `<path d="M${side(a, 1, ra)}Q${side(middle, 1, wide)} ${side(b, 1, rb)}A${rb} ${rb} 0 0 1 ${side(b, -1, rb)}` +
    `Q${side(middle, -1, wide)} ${side(a, -1, ra)}A${ra} ${ra} 0 0 1 ${side(a, 1, ra)}Z" fill="${fill}" stroke="${INK.line}" stroke-width="1.5"/>`
  )
}

/** The flat shadow of a drawn cel, along one side of a limb. */
function shade(a: Point, b: Point, side: 1 | -1, r: number): string {
  const angle = angleOf(a, b)
  const edge = (p: Point, k: number) => at(from(p, angle + side * 90, r * k))
  const middle = between(a, b, 0.4)
  return `<path d="M${edge(a, 0.9)}Q${edge(middle, 1.35)} ${edge(b, 0.7)}L${edge(b, 0.1)}Q${edge(middle, 0.35)} ${edge(a, 0.25)}Z" fill="#1a0d18" opacity=".3"/>`
}

/** A working muscle: a lens along one side of a limb, lit from inside. */
function muscle(
  a: Point,
  b: Point,
  [side, offset, width, start, end]: MuscleShape,
  effort: number,
  primary: boolean,
): string {
  const angle = angleOf(a, b)
  const length = lengthOf(a, b)
  const place = (along: number, k: number) => from(from(a, angle, length * along), angle + side * 90, offset * k)
  const p = place(start, 1)
  const q = place(end, 0.8)
  const m = place((start + end) / 2, 1)
  const lens = (p1: Point, q1: Point, up: number, down: number) =>
    `M${at(p1)}Q${at(from(m, angle + 90, up))} ${at(q1)}Q${at(from(m, angle - 90, down))} ${at(p1)}Z`
  const glow = primary ? effort : 0.55 * effort + 0.1
  const base = `<path d="${lens(p, q, width, width)}" fill="${primary ? INK.hot : INK.warm}" opacity="${n(glow)}"/>`
  if (!primary) return base
  const core = lens(between(p, m, 0.35), between(q, m, 0.35), width * 0.45, width * 0.15)
  return (
    `<path d="${lens(p, q, width, width)}" fill="none" stroke="${INK.hot}" stroke-width="5" opacity="${(glow * 0.3).toFixed(2)}"/>` +
    `${base}<path d="${core}" fill="${INK.hotCore}" opacity="${n(glow * 0.9)}"/>`
  )
}

type MuscleShape = [side: 1 | -1, offset: number, width: number, start: number, end: number]

const SHOES: Record<Exclude<Feet, 'free'>, Point[]> = {
  flat: [[-8, 3], [4, 5], [20, -3], [21, -7], [-9, -7]],
  toes: [[-3, 6], [5, 5], [3, -9], [-5, -11], [-8, -5]],
  hanging: [[-5, 4], [4, 5], [13, -10], [8, -14], [-4, -6]],
  plate: [[-6, -5], [-4, 5], [1, 17], [7, 18], [7, -8]],
}

function shoe(knee: Point, ankle: Point, feet: Feet, fill: string): string {
  const turn = feet === 'free' ? angleOf(knee, ankle) + 90 : 0
  const path = SHOES[feet === 'free' ? 'flat' : feet]
    .map(([x, y]) => at(from(from(ankle, turn, x), turn + 90, y)))
    .join('L')
  return `<path d="M${path}Z" fill="${fill}" stroke="${fill}" stroke-width="2.5" stroke-linejoin="round"/>`
}

/** The will made visible: a red light around the body, its flames rising. */
function aura(j: Joints, power: number, time: number): string {
  const body = `M${[j.head, j.shoulder, j.hip, j.knee, j.ankle].map(at).join('L')}M${[j.shoulder, j.elbow, j.hand].map(at).join('L')}`
  const light = (width: number, opacity: number) =>
    `<path d="${body}" fill="none" stroke="${INK.hot}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" opacity="${(opacity * power).toFixed(3)}"/>`
  let s = [70, 62, 54, 47, 40, 34].map((width, i) => light(width, 0.05 + i * 0.018)).join('')
  const spine: [Point, Point][] = [[j.knee, j.hip], [j.hip, j.shoulder], [j.shoulder, j.head]]
  for (let i = 0; i < 12; i++) {
    // Each flame has its own place and beat; no randomness, so no flicker
    const life = (time * 0.9 + i * 0.381) % 1
    const [a, b] = spine[i % 3]
    const root = between(a, b, (i * 0.27) % 1)
    const x = root[0] + ((i * 37) % 36) - 18 + Math.sin((life + i) * 5) * 3
    const y = root[1] + 2 + life * 34
    const h = (26 + (i % 4) * 7) * (1 - life * 0.4)
    const w = 8 * (1 - life * 0.8)
    s +=
      `<path d="M${at([x - 3, y + h])}Q${at([x + w * 1.5, y + h * 0.35])} ${at([x, y])}Q${at([x - w * 1.5, y + h * 0.3])} ${at([x - 3, y + h])}Z" ` +
      `fill="${INK.hot}" opacity="${(power * 0.7 * Math.sin(life * Math.PI)).toFixed(2)}"/>`
  }
  return s
}

/** Lines behind what moves, on the side it comes from. */
function speedLines(id: MovementId, t: number, sway: number): string {
  const speed = Math.abs(sway)
  // In from nothing, so that a slower moment fades them, not cuts them
  const seen = Math.min(1, Math.max(0, (speed - 0.2) / 0.4))
  if (seen === 0) return ''
  const now = pose(id, t)
  const then = pose(id, Math.min(1, Math.max(0, t + Math.sign(sway) * 0.08)))
  // On a fixed bar the hands stay and the body moves; on a leg machine, the shin
  const joint = (['hand', 'shoulder', 'ankle'] as const).find((name) => lengthOf(now[name], then[name]) > 0.5)
  if (!joint) return ''
  const angle = angleOf(now[joint], then[joint])
  let s = ''
  for (let i = -2; i <= 2; i++) {
    const start = from(from(now[joint], angle + 90, i * 8), angle, 22 - Math.abs(i) * 4)
    const end = from(start, angle, (34 - Math.abs(i) * 7) * seen)
    s += `<path d="M${at(start)}L${at(end)}" stroke="#eef0f4" stroke-width="${i % 2 === 0 ? 1.8 : 1.1}" stroke-linecap="round" opacity="${(seen * 0.5).toFixed(2)}"/>`
  }
  return s
}

/** The head in profile: spiked hair, a hard look, teeth set when it is heavy. */
function headOf(shoulder: Point, head: Point, sway: number, strain: number, mirrored: boolean): string {
  const tail = (dy: number, k: number, fill: string) =>
    `<path d="M-11 ${n(-6 + dy)}Q-23 ${n(-6 + dy - sway * 9 * k)} -36 ${n(dy - sway * 18 * k)}L-31 ${n(4 + dy - sway * 15 * k)}Q-21 ${n(-1 + dy - sway * 6)} -11 ${n(-3 + dy)}Z" fill="${fill}"/>`
  return (
    `<g transform="translate(${at(head)}) rotate(${n(90 - angleOf(shoulder, head))}) scale(${mirrored ? -1.12 : 1.12} 1.12)">` +
    tail(3, 0.8, '#8e0c22') +
    tail(0, 1, INK.band) +
    `<path d="M-9 -4C-10 5 -5 9 1 14L6.5 15L9.5 12L10 8.5L9.6 6.4L13.2 3.6L11 -1L11 -7C9 -14 -8 -14 -9 -4Z" fill="${INK.skin}" stroke="${INK.line}" stroke-width="1.2" stroke-linejoin="round"/>` +
    `<path d="M-6 5C-4 9 -1 11 2 14L6.5 15L9 12.6C4 12 -1 8 -2 3Z" fill="#1a0d18" opacity=".28"/>` +
    `<path d="M4 1.2L11.2 -.6L10.7 3.6L6.4 3.8Z" fill="#fff"/><circle cx="8.9" cy="1.7" r="1.9" fill="${INK.band}"/><circle cx="9.2" cy="1.5" r=".8" fill="${INK.line}"/>` +
    `<path d="M3.4 1.4L11.6 -1" stroke="${INK.line}" stroke-width="1.7" stroke-linecap="round"/>` +
    `<path d="M3.6 -3.4L11.4 -2.4" stroke="${INK.hair}" stroke-width="1.9" stroke-linecap="round"/>` +
    (strain > 0.75
      ? `<path d="M6.4 8.6L10 8L9.8 10.6L7 10.8Z" fill="#fff" stroke="${INK.line}" stroke-width=".8"/>`
      : `<path d="M7 9.6L9.9 9.2" stroke="${INK.line}" stroke-width="1" stroke-linecap="round"/>`) +
    `<path d="M-10 -9L11.6 -8.4L11.4 -4.8L-10 -4.6Z" fill="${INK.band}"/>` +
    // Swept back, the longest spikes at the crown; a few fall over the band
    `<path d="M-5 6L-13 9L-11.5 4L-20 5L-15 -.5L-27 -3L-16.5 -6.5L-28 -14L-15 -13L-23 -24L-9.5 -17.5L-12 -29L-2 -19.5L2 -27L5.5 -18L12 -20L11.4 -13.5L15 -11L12 -9.6L12.6 -3.6L8.8 -8.8L7.2 -2.4L3.6 -8.6L.4 0L-2.4 -5.5L-3.6 3Z" fill="${INK.hair}" stroke="${INK.line}" stroke-width="1.2" stroke-linejoin="round"/>` +
    `<path d="M-16.5 -6.5L-28 -14L-17 -11.5ZM-15 -13L-23 -24L-11.5 -15.5ZM-9.5 -17.5L-12 -29L-4.5 -17.5ZM-2 -19.5L2 -27L3 -17Z" fill="${INK.shine}" opacity=".8"/>` +
    `<path d="M-13 -9Q-4 -15 8 -13.5Q-3 -12.5 -11 -6.5Z" fill="${INK.shine}" opacity=".45"/></g>`
  )
}

/** What the body lies on, leans on or hangs from. */
function supportOf(support: Movement['support']): string {
  switch (support) {
    case 'bench':
      return `<path d="M-60 -34V0M20 -34V0" stroke="${INK.cloth}" stroke-width="7"/><rect x="-76" y="-43" width="112" height="9" rx="2" fill="${INK.steel}"/>`
    case 'incline':
      return (
        `<path d="M-48 -72V0M20 -34V0" stroke="${INK.cloth}" stroke-width="7"/><path d="M12 -40L-62 -98" stroke="${INK.steel}" stroke-width="9" stroke-linecap="round"/>` +
        `<rect x="4" y="-43" width="34" height="9" rx="2" fill="${INK.steel}"/>`
      )
    case 'pulldownSeat':
      return `<path d="M-6 -38V0" stroke="${INK.cloth}" stroke-width="8"/><rect x="-26" y="-43" width="42" height="9" rx="2" fill="${INK.steel}"/>`
    case 'rowSeat':
      return `<path d="M-38 -32V0M10 -32V0" stroke="${INK.cloth}" stroke-width="7"/><rect x="-52" y="-37" width="72" height="9" rx="2" fill="${INK.steel}"/><path d="M76 -56V-14M76 -24H98" stroke="${INK.steel}" stroke-width="5" stroke-linecap="round"/>`
    case 'legSeat':
      return (
        `<path d="M-30 -46V0M14 -46V0" stroke="${INK.cloth}" stroke-width="8"/><path d="M-37 -56L-50 -126" stroke="${INK.steel}" stroke-width="9" stroke-linecap="round"/>` +
        `<rect x="-42" y="-51" width="60" height="9" rx="2" fill="${INK.steel}"/>`
      )
    case 'block':
      return `<path d="M-86 -30V0M-52 -30V0" stroke="${INK.cloth}" stroke-width="7"/><rect x="-96" y="-39" width="54" height="10" rx="2" fill="${INK.steel}"/>`
    case 'pullupBar':
      return `<path d="M-88 -208H92" stroke="${INK.steel}" stroke-width="5" stroke-linecap="round"/>`
    case 'dipBars':
      return `<path d="M-54 -96V0M58 -96V0" stroke="${INK.cloth}" stroke-width="6"/><path d="M-66 -97H70" stroke="${INK.steel}" stroke-width="5" stroke-linecap="round"/>`
    default:
      return ''
  }
}

const handPaths = new Map<MovementId, string>()

/** The way the hand goes; the same at every moment, so worked out once. */
function handPath(id: MovementId): string {
  let path = handPaths.get(id)
  if (path === undefined) {
    path = Array.from({ length: 25 }, (_, i) => at(pose(id, i / 24).hand)).join('L')
    handPaths.set(id, path)
  }
  return path
}

/** The moment being drawn, beyond the pose itself. */
export type Moment = {
  // -1 to 1, how fast it moves: the headband's tails and the speed lines
  sway?: number
  // 0 to 1, how near the last repetition: the aura
  power?: number
  // Seconds, for the flames
  time?: number
  // The body and its weight alone: no floor, light or path, for a ground of its own
  bare?: boolean
  // In black ink, for a light or crimson ground
  ink?: boolean
}

/** The figure at t, as the inside of an <svg>. Only numbers and constants go in. */
export function draw(id: MovementId, t: number, { sway = 0, power = 0.6, time = 0, bare = false, ink = false }: Moment = {}): string {
  INK = ink ? PRINT : COLOUR
  const move = MOVEMENTS[id]
  const joints = pose(id, t)
  const { hip, knee, ankle, shoulder, elbow, hand, head } = joints
  const far = (p: Point): Point => [p[0] + 5, p[1] + 2]
  const effort = 0.55 + 0.45 * (move.lowersFirst ? t : id === 'deadlift' ? 1 - Math.abs(t - 0.4) : t)
  const feet = move.feet ?? 'flat'
  const long = move.support === 'bench' || move.support === 'incline' || move.support === 'rowSeat' || move.support === 'block' || feet === 'toes'
  const spot = `cx="${n(hand[0])}" cy="${n(-hand[1])}"`
  let s = ''

  // Floor, shadow, the light around the body, and what holds it
  if (!bare) {
    s += `<path d="M-400 0H400V60H-400Z" fill="#0a0a0c"/><path d="M-400 0H400" stroke="${INK.band}" stroke-width="1.6"/>`
    s += `<ellipse cx="${n((ankle[0] + hip[0]) / 2 + 4)}" cy="3" rx="${long ? 92 : 40}" ry="5" fill="#000" opacity=".5"/>`
    s += aura(joints, power * (0.55 + 0.45 * effort), time)
  }
  s += speedLines(id, t, sway) + supportOf(move.support)
  if (!bare && move.load !== 'fixed' && move.load !== 'none' && move.load !== 'roller') {
    s += `<path d="M${handPath(id)}" fill="none" stroke="#c5cad3" stroke-width="2.2" stroke-dasharray="1 6" stroke-linecap="round"/>`
  }
  if (move.load === 'cable') {
    const pulley = move.pulley ?? PULLEY
    // A high pulley hangs from the arm of its tower, a low one sits on it
    const tower = move.support === 'pulldownSeat' ? 78 : pulley[0] + 22
    s += `<path d="M${tower} ${-pulley[1] - 14}V0M${pulley[0] - 8} ${-pulley[1] - 12}H${tower + 3}" stroke="${INK.cloth}" stroke-width="7"/><path d="M${at(pulley)}L${at(hand)}" stroke="${INK.ironEdge}" stroke-width="1.6"/>`
    s += `<circle cx="${pulley[0]}" cy="${-pulley[1]}" r="7" fill="${INK.iron}" stroke="${INK.ironEdge}" stroke-width="2"/>`
  }

  // The far arm and leg, darker
  s += limb(far(shoulder), far(elbow), 7, 5.5, 1.5, INK.skinFar) + limb(far(elbow), far(hand), 5.5, 4, 1.5, INK.skinFar)
  s += limb(far(knee), far(ankle), 7, 4.5, 2.5, INK.skinFar) + shoe(far(knee), far(ankle), feet, INK.shoeFar)
  s += limb(far(hip), far(knee), 11, 7.5, 2, INK.clothFar)
  if (move.load === 'bar') {
    const plate = move.plate ?? 19
    s += `<circle ${spot} r="${plate}" fill="${INK.iron}" stroke="${INK.ironEdge}" stroke-width="2.5"/>`
    s += `<circle ${spot} r="${n(plate * 0.58)}" fill="none" stroke="${INK.steel}" stroke-width="2"/>`
  }

  // The near leg and the trunk
  const waist = from(hip, angleOf(hip, shoulder), 9)
  s += limb(knee, ankle, 7.6, 4.8, 3, INK.skin) + shade(knee, ankle, -1, 7.6) + shoe(knee, ankle, feet, INK.shoe)
  s += limb(hip, knee, 12.5, 8, 2.5, INK.cloth) + shade(hip, knee, -1, 11)
  s += limb(shoulder, between(shoulder, head, 0.6), 6.5, 5.5, 0, INK.skin)
  s += limb(hip, shoulder, 12, 14, 2, INK.shirt) + shade(hip, shoulder, move.facesDown ? -1 : 1, 12) + limb(hip, waist, 12.5, 12.5, 0, INK.cloth)

  const lit = (which: Muscle, a: Point, b: Point, shape: MuscleShape) => {
    const primary = move.primary.includes(which)
    const [side, ...rest] = shape
    const turned: MuscleShape = [move.facesDown ? (-side as 1 | -1) : side, ...rest]
    if (primary || move.secondary.includes(which)) s += muscle(a, b, turned, effort, primary)
  }
  lit('quad', hip, knee, [1, 4.5, 8, 0.12, 0.95])
  lit('ham', hip, knee, [-1, 5.5, 7, 0.15, 0.95])
  lit('glute', waist, between(hip, knee, 0.35), [-1, 6, 11, 0, 1])
  lit('erector', hip, shoulder, [1, 8.5, 6, 0.08, 0.8])
  lit('lat', hip, shoulder, [1, 5.5, 12, 0.25, 0.98])
  lit('chest', hip, shoulder, [-1, 8, 9, 0.52, 1.02])

  if (move.load === 'roller') {
    // The machine's arm turns with the shin; its pad lies on the front of it
    const pad = from(from(ankle, angleOf(ankle, knee), 7), angleOf(knee, ankle) + 90, 12)
    s += `<path d="M${at(knee)}L${at(pad)}" stroke="${INK.ironEdge}" stroke-width="3.5" stroke-linecap="round"/>`
    s += `<circle cx="${n(knee[0])}" cy="${n(-knee[1])}" r="4.5" fill="${INK.iron}" stroke="${INK.ironEdge}" stroke-width="2"/>`
    s += `<circle cx="${n(pad[0])}" cy="${n(-pad[1])}" r="7.5" fill="${INK.iron}" stroke="${INK.ironEdge}" stroke-width="2.5"/>`
  }
  if (move.support === 'pulldownSeat') {
    // The roller that keeps the thighs down
    s += `<circle cx="28" cy="-74" r="8" fill="${INK.iron}" stroke="${INK.ironEdge}" stroke-width="2.5"/>`
  }
  s += headOf(shoulder, head, sway, effort * (0.5 + power / 2), move.facesDown === true)

  // The near arm, over everything
  if (move.load === 'goblet') {
    s +=
      `<g transform="translate(${at(hand)})"><rect x="-3" y="-12" width="6" height="26" fill="${INK.ironEdge}"/>` +
      `<rect x="-10" y="-15" width="20" height="9" rx="2" fill="${INK.steel}"/><rect x="-10" y="9" width="20" height="9" rx="2" fill="${INK.steel}"/></g>`
  }
  s += limb(shoulder, elbow, 8.5, 6, 2, INK.skin) + shade(shoulder, elbow, -1, 7.5)
  s += limb(elbow, hand, 6.2, 4.4, 2, INK.skin) + shade(elbow, hand, -1, 5.5)
  s += `<circle cx="${n(shoulder[0])}" cy="${n(-shoulder[1])}" r="9.5" fill="${INK.shirt}"/>`
  const capped = from(shoulder, angleOf(shoulder, elbow), -8)
  lit('delt', capped, elbow, [1, 0, 9, 0, 0.6])
  lit('rear', capped, elbow, [-1, 2, 7, 0, 0.5])
  lit('bi', shoulder, elbow, [1, 2.6, 7, 0.25, 0.98])
  lit('tri', shoulder, elbow, [-1, 3, 6.5, 0.2, 0.98])
  lit('fore', elbow, hand, [1, 1.5, 5, 0.05, 0.8])
  if (move.load === 'dumbbell') {
    s +=
      `<g transform="translate(${at(hand)}) rotate(${n(90 - angleOf(elbow, hand))})"><rect x="-14" y="-3" width="28" height="6" rx="1" fill="${INK.ironEdge}"/>` +
      `<rect x="-17" y="-9" width="8" height="18" rx="1" fill="${INK.steel}"/><rect x="9" y="-9" width="8" height="18" rx="1" fill="${INK.steel}"/></g>`
  }
  if (move.load === 'disc') s += `<circle ${spot} r="10.5" fill="${INK.iron}" stroke="${INK.ironEdge}" stroke-width="2.5"/>`
  s += `<circle ${spot} r="6" fill="${INK.skin}" stroke="${INK.line}" stroke-width="1.2"/>`
  if (move.load === 'bar' || move.load === 'fixed' || move.load === 'cable') {
    s += `<circle ${spot} r="3.6" fill="${INK.shirt}"/>`
  }
  return s
}

export type Phase = 'effort' | 'return' | null

/**
 * One repetition, x from 0 to 1: out, a short hold, back, a short hold. The
 * effort is the quicker half; the phase says when to breathe out.
 */
export function repetition(id: MovementId, x: number): { t: number; phase: Phase } {
  const lowers = MOVEMENTS[id].lowersFirst === true
  const [out, hold, back] = lowers ? [0.48, 0.54, 0.92] : [0.36, 0.44, 0.92]
  const ease = (u: number) => u * u * (3 - 2 * u)
  if (x < out) return { t: ease(x / out), phase: lowers ? 'return' : 'effort' }
  if (x < hold) return { t: 1, phase: null }
  if (x < back) return { t: 1 - ease((x - hold) / (back - hold)), phase: lowers ? 'effort' : 'return' }
  return { t: 0, phase: null }
}
