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

type Movement = {
  load: 'bar' | 'dumbbell' | 'fixed' | 'none'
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

export const MOVEMENTS: Record<MovementId, Movement> = {
  squat: {
    load: 'bar',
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
    elbow: -1,
    lowersFirst: true,
    primary: ['chest'],
    secondary: ['tri', 'delt'],
    keys: [
      [0, { hip: [22, 56], thigh: 8, shin: -97, torso: 180, hand: [-34, 126] }],
      [1, { hip: [22, 56], thigh: 8, shin: -97, torso: 180, hand: [-16, 74], armScale: 0.8 }],
    ],
  },
  row: {
    load: 'bar',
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
    load: 'dumbbell',
    foot: FEET,
    elbow: -1,
    primary: ['bi'],
    secondary: ['fore'],
    keys: [
      [0, { ...STAND, upperArm: -91, forearm: -84 }],
      [1, { ...STAND, upperArm: -84, forearm: 58 }],
    ],
  },
}

/** The part of the drawing each movement needs: x, y, width, height. */
export const VIEW: Record<MovementId, string> = {
  squat: '-120 -205 240 215',
  deadlift: '-120 -205 240 215',
  bench: '-130 -165 260 175',
  row: '-120 -190 240 200',
  press: '-130 -262 260 272',
  pullup: '-130 -245 260 255',
  pushup: '-130 -130 260 140',
  curl: '-120 -205 240 215',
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
  const { keys, foot, elbow: bend } = MOVEMENTS[id]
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
  // Bent over, the head looks a little ahead, not at the floor
  const lift = id === 'squat' || id === 'row' || id === 'deadlift' ? (88 - torso) * 0.35 : 0
  const head = from(shoulder, torso + lift - (id === 'bench' ? 0 : 4), LENGTH.head)
  return { hip, knee, ankle, shoulder, elbow, hand, head }
}

/* ---------- Painting ---------- */

const INK = {
  skin: '#e9bd9f',
  skinFar: '#8d6660',
  cloth: '#343945',
  clothFar: '#20232b',
  shirt: '#d5d9e0',
  shoe: '#f2f0ee',
  shoeFar: '#9ba1ad',
  hair: '#17181d',
  steel: '#7b8290',
  iron: '#343945',
  ironEdge: '#8a919f',
  band: '#c8102e',
  hot: '#e5162f',
  hotCore: '#ff9a8f',
  warm: '#d9785f',
}

const n = (value: number) => value.toFixed(1)
const at = (p: Point) => `${n(p[0])} ${n(-p[1])}`

/** A limb that tapers from ra to rb, fuller in the middle. */
function limb(a: Point, b: Point, ra: number, rb: number, belly: number, fill: string): string {
  const angle = angleOf(a, b)
  const middle = from(a, angle, lengthOf(a, b) * 0.38)
  const wide = Math.max(ra, rb) + belly
  const side = (p: Point, k: 1 | -1, r: number) => at(from(p, angle + k * 90, r))
  return (
    `<path d="M${side(a, 1, ra)}Q${side(middle, 1, wide)} ${side(b, 1, rb)}A${rb} ${rb} 0 0 1 ${side(b, -1, rb)}` +
    `Q${side(middle, -1, wide)} ${side(a, -1, ra)}A${ra} ${ra} 0 0 1 ${side(a, 1, ra)}Z" fill="${fill}"/>`
  )
}

/** A working muscle: a lens along one side of a limb. */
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
  return `${base}<path d="${core}" fill="${INK.hotCore}" opacity="${n(glow * 0.85)}"/>`
}

type MuscleShape = [side: 1 | -1, offset: number, width: number, start: number, end: number]

function foot(ankle: Point, id: MovementId, fill: string): string {
  const flat: Point[] = [[-8, 3], [4, 5], [20, -3], [21, -7], [-9, -7]]
  const toes: Point[] = [[-3, 6], [5, 5], [3, -9], [-5, -11], [-8, -5]]
  const hanging: Point[] = [[-5, 4], [4, 5], [13, -10], [8, -14], [-4, -6]]
  const shape = id === 'pushup' ? toes : id === 'pullup' ? hanging : flat
  const path = shape.map(([x, y]) => at([ankle[0] + x, ankle[1] + y])).join('L')
  return `<path d="M${path}Z" fill="${fill}" stroke="${fill}" stroke-width="2.5" stroke-linejoin="round"/>`
}

/**
 * The figure at t, as the inside of an <svg>. sway, -1 to 1, is how fast it
 * moves: the headband's tails follow. Only numbers and constants go in.
 */
export function draw(id: MovementId, t: number, sway = 0): string {
  const move = MOVEMENTS[id]
  const { hip, knee, ankle, shoulder, elbow, hand, head } = pose(id, t)
  const far = (p: Point): Point => [p[0] + 5, p[1] + 2]
  const effort = 0.55 + 0.45 * (move.lowersFirst ? t : id === 'deadlift' ? 1 - Math.abs(t - 0.4) : t)
  const lying = id === 'bench'
  let s = ''

  // Floor, shadow, and what the body lies on or hangs from
  s += `<path d="M-400 0H400V60H-400Z" fill="#0a0a0c"/><path d="M-400 0H400" stroke="${INK.band}" stroke-width="1.6"/>`
  s += `<ellipse cx="${n((ankle[0] + hip[0]) / 2 + 4)}" cy="3" rx="${lying || id === 'pushup' ? 92 : 40}" ry="5" fill="#000" opacity=".5"/>`
  if (lying) {
    s += `<path d="M-60 -34V0M20 -34V0" stroke="${INK.cloth}" stroke-width="7"/><rect x="-76" y="-43" width="112" height="9" rx="2" fill="${INK.steel}"/>`
  }
  if (move.load === 'fixed') s += `<path d="M-88 -208H92" stroke="${INK.steel}" stroke-width="5" stroke-linecap="round"/>`
  if (move.load === 'bar' || move.load === 'dumbbell') {
    const path = Array.from({ length: 25 }, (_, i) => at(pose(id, i / 24).hand)).join('L')
    s += `<path d="M${path}" fill="none" stroke="#c5cad3" stroke-width="2.2" stroke-dasharray="1 6" stroke-linecap="round"/>`
  }

  // The far arm and leg, darker
  s += limb(far(shoulder), far(elbow), 7, 5.5, 1.5, INK.skinFar) + limb(far(elbow), far(hand), 5.5, 4, 1.5, INK.skinFar)
  s += limb(far(knee), far(ankle), 7, 4.5, 2.5, INK.skinFar) + foot(far(ankle), id, INK.shoeFar)
  s += limb(far(hip), far(knee), 11, 7.5, 2, INK.clothFar)
  if (move.load === 'bar') {
    const centre = `cx="${n(hand[0])}" cy="${n(-hand[1])}"`
    s += `<circle ${centre} r="${id === 'deadlift' ? 22 : 19}" fill="${INK.iron}" stroke="${INK.ironEdge}" stroke-width="2.5"/>`
    s += `<circle ${centre} r="11" fill="none" stroke="${INK.steel}" stroke-width="2"/>`
  }

  // The near leg and the trunk
  const waist = from(hip, angleOf(hip, shoulder), 9)
  s += limb(knee, ankle, 7.6, 4.8, 3, INK.skin) + foot(ankle, id, INK.shoe) + limb(hip, knee, 12.5, 8, 2.5, INK.cloth)
  s += limb(shoulder, between(shoulder, head, 0.6), 6.5, 5.5, 0, INK.skin)
  s += limb(hip, shoulder, 12, 14, 2, INK.shirt) + limb(hip, waist, 12.5, 12.5, 0, INK.cloth)

  const lit = (which: Muscle, a: Point, b: Point, shape: MuscleShape) => {
    const primary = move.primary.includes(which)
    if (primary || move.secondary.includes(which)) s += muscle(a, b, shape, effort, primary)
  }
  lit('quad', hip, knee, [1, 4.5, 8, 0.12, 0.95])
  lit('ham', hip, knee, [-1, 5.5, 7, 0.15, 0.95])
  lit('glute', waist, between(hip, knee, 0.35), [-1, 6, 11, 0, 1])
  lit('erector', hip, shoulder, [1, 8.5, 6, 0.08, 0.8])
  lit('lat', hip, shoulder, [1, 5.5, 12, 0.25, 0.98])
  lit('chest', hip, shoulder, [-1, 8, 9, 0.52, 1.02])

  // The head: hair, and a headband whose tails trail the movement
  s +=
    `<g transform="translate(${at(head)}) rotate(${n(90 - angleOf(shoulder, head))})">` +
    `<path d="M-10 -5C-11 7 -4 13 4 13C10 13 11 6 11 1L13 -1L11 -5C10 -13 -8 -14 -10 -5Z" fill="${INK.skin}"/>` +
    `<path d="M-12 5C-17 -3 -15 -12 -10 -14L-13 -19L-4 -17L0 -22L4 -16L12 -17L10 -11L14 -8L7 -7L3 -4L-3 -6L-5 1L-8 0Z" fill="${INK.hair}" stroke="${INK.steel}" stroke-width=".8"/>` +
    `<path d="M-13 -5L13 -6V-2.5L-13 -1Z" fill="${INK.band}"/>` +
    `<path d="M-12 -3Q-22 ${n(-2 - sway * 9)} -31 ${n(3 - sway * 16)}L-28 ${n(7 - sway * 14)}Q-20 2 -12 0Z" fill="${INK.band}"/>` +
    `<path d="M6.5 1.5H9.5" stroke="${INK.hair}" stroke-width="2.4" stroke-linecap="round"/></g>`

  // The near arm, over everything
  s += limb(shoulder, elbow, 8.5, 6, 2, INK.skin) + limb(elbow, hand, 6.2, 4.4, 2, INK.skin)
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
  s += `<circle cx="${n(hand[0])}" cy="${n(-hand[1])}" r="6" fill="${INK.skin}"/>`
  if (move.load === 'bar' || move.load === 'fixed') {
    s += `<circle cx="${n(hand[0])}" cy="${n(-hand[1])}" r="3.6" fill="${INK.shirt}"/>`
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
