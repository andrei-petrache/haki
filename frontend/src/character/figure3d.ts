/**
 * The character in 3D: one mesh, drawn as inked animation, with plain WebGL 2.
 * The mesh (body.bin) comes from scripts/sculpt-character.py: every point
 * knows its muscle, how far it is from that muscle's edge and from the nearest
 * line to ink, which fibre it lies on, how near a vein is and how soft the
 * body is there. Muscles and belly grow by moving points along their normals;
 * fibres and veins come out as a muscle grows and sink under fat. Draws only
 * when something moves.
 */
import bodyUrl from './body.bin?url'
import { MUSCLES } from './muscles'
import type { MuscleId } from './muscles'

const MUSCLE_COUNT = MUSCLES.length
/** How many centimetres a muscle can rise; the small ones less. */
const RISE: Partial<Record<MuscleId, number>> = { abs: 0.9, obliques: 0.9, neck: 0.9, forearms: 1.3, traps: 1.5, lower_back: 1.1 }
const RISE_MOST = 2.7
const THIN = -0.4
const BELLY = 6.5

export type Look = {
  /** 0 to 1 for each muscle, in the order of MUSCLES */
  size: number[]
  /** 0 to 1 */
  fat: number
  /** Lit in crimson */
  lit: ReadonlySet<MuscleId>
}

export type Mesh = {
  points: number
  place: Float32Array<ArrayBuffer>
  normal: Float32Array<ArrayBuffer>
  triangles: Uint32Array<ArrayBuffer>
  who: Uint8Array<ArrayBuffer>
  inside: Uint8Array<ArrayBuffer>
  light: Uint8Array<ArrayBuffer>
  soft: Uint8Array<ArrayBuffer>
  line: Uint8Array<ArrayBuffer>
  deep: Uint8Array<ArrayBuffer>
  fibre: Uint8Array<ArrayBuffer>
  veinSide: Uint8Array<ArrayBuffer>
  veinAway: Uint8Array<ArrayBuffer>
  hair: Uint8Array<ArrayBuffer>
  wrap: Uint8Array<ArrayBuffer>
  cloth: Uint8Array<ArrayBuffer>
}

export async function readBody(): Promise<Mesh> {
  const response = await fetch(bodyUrl)
  if (!response.ok || !response.body) throw new Error(`body: ${response.status}`)
  const plain = response.body.pipeThrough(new DecompressionStream('gzip'))
  return unpack(await new Response(plain).arrayBuffer())
}

/** The file's numbers are steps, low bytes first: see save() in the script. */
function unpack(buffer: ArrayBuffer): Mesh {
  const [half, faces] = new Uint32Array(buffer, 0, 2)
  const bytes = new Uint8Array(buffer)
  let at = 8
  const numbers = (count: number, signed: boolean) => {
    const out = new Int32Array(count)
    let value = 0
    for (let i = 0; i < count; i++) {
      value = (value + bytes[at + i] + (bytes[at + count + i] << 8)) & 0xffff
      out[i] = signed && value > 0x7fff ? value - 0x10000 : value
    }
    at += 2 * count
    return out
  }
  const packed = numbers(3 * half, true)
  const corners = numbers(3 * faces, false)
  // The right half is the left one mirrored; the points between are shared
  const twice = () => {
    const out = new Uint8Array(2 * half)
    const part = bytes.subarray(at, at + half)
    out.set(part)
    out.set(part, half)
    at += half
    return out
  }
  const place = new Float32Array(6 * half)
  for (let i = 0; i < half; i++) {
    for (const [side, start] of [[1, 0], [-1, half]]) {
      place[3 * (start + i)] = (side * packed[i]) / 128
      place[3 * (start + i) + 1] = packed[half + i] / 128
      place[3 * (start + i) + 2] = packed[2 * half + i] / 128
    }
  }
  const twin = (i: number) => (packed[i] === 0 ? i : i + half)
  const triangles = new Uint32Array(6 * faces)
  for (let i = 0; i < faces; i++) {
    const [a, b, c] = [corners[i], corners[faces + i], corners[2 * faces + i]]
    triangles.set([a, b, c, twin(a), twin(c), twin(b)], 6 * i)
  }
  const mesh = {
    points: 2 * half, place, triangles,
    who: twice(), inside: twice(), light: twice(), soft: twice(),
    line: twice(), deep: twice(),
    fibre: twice(), veinSide: twice(), veinAway: twice(),
    hair: twice(), wrap: twice(), cloth: twice(),
  }
  return { ...mesh, normal: normals(place, triangles, new Float32Array(6 * half)) }
}

function normals(place: Float32Array, triangles: Uint32Array, out: Float32Array<ArrayBuffer>): Float32Array<ArrayBuffer> {
  out.fill(0)
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = [3 * triangles[i], 3 * triangles[i + 1], 3 * triangles[i + 2]]
    const ux = place[b] - place[a]
    const uy = place[b + 1] - place[a + 1]
    const uz = place[b + 2] - place[a + 2]
    const vx = place[c] - place[a]
    const vy = place[c + 1] - place[a + 1]
    const vz = place[c + 2] - place[a + 2]
    const x = uy * vz - uz * vy
    const y = uz * vx - ux * vz
    const z = ux * vy - uy * vx
    for (const p of [a, b, c]) {
      out[p] += x
      out[p + 1] += y
      out[p + 2] += z
    }
  }
  for (let i = 0; i < out.length; i += 3) {
    const length = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1
    out[i] /= length
    out[i + 1] /= length
    out[i + 2] /= length
  }
  return out
}

const VERTEX = `#version 300 es
layout(location=0) in vec3 place;
layout(location=1) in vec3 normal;
layout(location=2) in vec4 state;
layout(location=3) in vec3 rest;
layout(location=4) in vec4 detail;
layout(location=5) in vec4 kind;
uniform mat4 view;
uniform mat3 turn;
uniform float ink;
out vec3 n;
out vec3 v;
out vec3 p;
out vec4 s;
out vec4 d;
out vec4 k;
void main() {
  n = turn * normal;
  v = turn * place;
  p = vec3(abs(rest.x), rest.yz);
  s = state;
  d = detail;
  k = kind;
  gl_Position = view * vec4(place + normal * ink, 1.0);
}`

// Drawn as an animator would: flat tones with hard edges, ink where two shapes
// meet, short strokes along the fibres. What is finer than the mesh is worked
// out for each dot from its place on the body.
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 n; // the normal and the place, as turned
in vec3 v;
in vec3 p; // the place on the body before it grew, both halves as one
in vec4 s; // lit, size, fat, cloth
in vec4 d; // distance to the nearest line, open to light, fibre, depth of the line
in vec4 k; // vein side, vein away, hair, wrap
uniform float ink;
out vec4 result;

const vec3 INK = vec3(0.1, 0.035, 0.04);

float hash(vec3 q) { return fract(sin(dot(q, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float along(vec2 q, vec2 a, vec2 b) {
  return length(q - a - (b - a) * clamp(dot(q - a, b - a) / dot(b - a, b - a), 0.0, 1.0));
}
// 1 inside, 0 outside, the edge as wide as a dot
float inside(float distance) {
  float dot_ = max(fwidth(distance), 1e-4);
  return smoothstep(0.7 * dot_, -0.7 * dot_, distance);
}

void main() {
  if (ink > 0.0) { result = vec4(INK * 0.5, 1.0); return; }
  float lit = s.x, size = s.y, fat = s.z;
  float hair = inside(0.5 - k.z), wrap = inside(0.5 - k.w), cloth = inside(0.5 - s.w);
  float skin = (1.0 - hair) * (1.0 - wrap) * (1.0 - cloth);
  float band = cloth * inside(102.7 - p.y);
  float line = d.x * 2.55, deep = d.w;
  float fibre = (d.z * 255.0 - 128.0) / 10.0;
  bool face = p.y > 160.0 && p.z > 1.0 && skin > 0.5;

  // How much light: from the upper left, less in the valleys
  vec3 N = normalize(n);
  float open = d.y;
  float light = dot(N, normalize(vec3(-0.55, 0.62, 0.56)));
  light -= (1.0 - open) * 0.75 + exp(-line * 1.6) * deep * 0.5 * (1.0 - fat);
  float bright = inside(0.74 - light), day = inside(0.4 - light), dusk = inside(0.06 - light);

  // Four tones for each stuff, light to dark
  vec3 a = vec3(1.0, 0.87, 0.7), b = vec3(0.93, 0.7, 0.5), c = vec3(0.7, 0.42, 0.28), e = vec3(0.36, 0.16, 0.12);
  if (hair > 0.5) {
    float streak = sin(fibre * 5.0) * 0.12;
    day = inside(0.42 + streak - light); bright = inside(0.74 + streak - light);
    a = vec3(0.62, 0.2, 0.18); b = vec3(0.34, 0.11, 0.11); c = vec3(0.19, 0.065, 0.075); e = vec3(0.09, 0.035, 0.045);
  } else if (band > 0.5 || wrap > 0.5) {
    a = vec3(1.0, 0.98, 0.94); b = vec3(0.9, 0.87, 0.83); c = vec3(0.64, 0.58, 0.58); e = vec3(0.34, 0.27, 0.3);
  } else if (cloth > 0.5) {
    a = vec3(0.93, 0.16, 0.2); b = vec3(0.77, 0.07, 0.12); c = vec3(0.5, 0.03, 0.075); e = vec3(0.24, 0.012, 0.04);
  }
  vec3 red = vec3(1.0, 0.2, 0.26);
  float glow = inside(0.5 - lit);
  a = mix(a, vec3(1.0, 0.45, 0.45), glow); b = mix(b, red, glow);
  c = mix(c, red * 0.72, glow); e = mix(e, red * 0.42, glow);
  vec3 colour = mix(mix(mix(e, c, dusk), b, day), a, bright);

  // Strokes along the fibres, from the edge of a muscle inwards
  float cut = skin * smoothstep(0.05, 0.5, size) * (1.0 - fat);
  float step_ = 0.95;
  float which = floor(fibre / step_);
  float reach = (0.3 + 2.6 * hash(vec3(which, 5.0, 3.0))) * mix(0.55, 1.0, size);
  float width = 0.17 * (1.0 - line / reach);
  float stroke = inside(abs(fract(fibre / step_) - 0.5) * step_ - width) * step(line, reach);
  stroke *= cut * (1.0 - smoothstep(0.12, 0.4, fwidth(fibre))) * (face ? 0.0 : 1.0);
  colour = mix(colour, mix(e, c, day), stroke * 0.85);

  // Veins: a dark side and a light one
  float side = (k.x * 255.0 - 128.0) / 63.0;
  float vein = skin * (1.0 - fat) * step(k.y * 2.0, 0.6) * smoothstep(0.1, 0.4, size);
  colour = mix(colour, mix(e, c, day), vein * inside(abs(side - 0.07) - 0.06) * 0.8);
  colour = mix(colour, a, vein * inside(abs(side + 0.06) - 0.05) * day * 0.7);

  // The chest's and the navel's own marks
  colour = mix(colour, c * vec3(1.0, 0.8, 0.8), skin * step(3.0, p.z) * inside(length((p.xy - vec2(12.6, 138.4)) * vec2(1.0, 1.25)) - 0.95) * 0.75);
  colour = mix(colour, INK, skin * step(3.0, p.z) * inside(length((p.xy - vec2(0.0, 110.8)) * vec2(1.7, 0.8)) - 0.55));
  if (wrap > 0.5) {
    float turn_ = abs(fract((p.y + p.x * 0.45 - p.z * 0.2) / 1.7) - 0.5) * 1.7;
    colour = mix(colour, c * 0.8, inside(turn_ - 0.07));
  }
  if (band > 0.5) colour = mix(colour, c, inside(abs(fract(atan(p.z, p.x) * 14.0) - 0.5) - 0.1));

  if (face) {
    vec2 q = p.xy;
    // Brows low and heavy, eyes narrow under them
    float brow = along(q, vec2(1.2, 173.9), vec2(5.9, 175.9)) - mix(0.62, 0.16, smoothstep(1.8, 6.0, q.x));
    vec2 o = q - vec2(3.2, 172.3 + (q.x - 3.2) * 0.2);
    float lid = 0.5 * (1.0 - pow(abs(o.x) / 1.55, 2.0));
    float eye = inside(max(abs(o.y) - lid, abs(o.x) - 1.55));
    colour = mix(colour, c, inside(length(o * vec2(0.55, 1.0)) - 1.15) * 0.9);
    vec3 ball = mix(vec3(0.97, 0.94, 0.92), vec3(0.45, 0.04, 0.05), inside(length(o - vec2(-0.1, 0.12)) - 0.46));
    ball = mix(ball, vec3(0.05, 0.0, 0.01), inside(length(o - vec2(-0.1, 0.12)) - 0.2));
    colour = mix(colour, ball, eye);
    colour = mix(colour, INK, inside(max(abs(o.y - lid - 0.04) - 0.17, abs(o.x) - 1.7)));
    colour = mix(colour, INK, inside(max(abs(o.y + lid) - 0.05, abs(o.x - 0.5) - 0.9)));
    colour = mix(colour, INK, inside(brow));
    // The mouth: one firm line, a shadow under the lip
    float mouth = q.y - 166.4 + q.x * q.x * 0.03;
    colour = mix(colour, INK, inside(max(abs(mouth) - mix(0.13, 0.04, q.x / 2.6), q.x - 2.6)));
    colour = mix(colour, c, inside(max(abs(q.y - 164.95) - 0.14, q.x - 1.1)));
    // The hollow of the cheek
    colour = mix(colour, c, inside(along(q, vec2(6.2, 170.2), vec2(4.3, 166.8)) - 0.34 * smoothstep(166.4, 169.5, q.y)));
  }

  // Red light from behind, with a hard edge too
  float rim = inside(0.72 - (1.0 - N.z)) * inside(0.25 - N.x) * step(0.35, open);
  colour = mix(colour, vec3(0.95, 0.12, 0.2), rim * 0.8);

  // Ink where shapes meet: thick in deep valleys, running out at their ends
  float pen = 0.34 * smoothstep(0.12, 0.6, deep) * mix(1.0, 0.45, fat * skin);
  pen = max(pen, smoothstep(0.14, 0.3, deep) * 0.6 * fwidth(line));
  colour = mix(colour, INK, inside(line - pen) * step(0.02, pen) * (face ? 0.0 : 1.0));
  result = vec4(colour, 1.0);
}`

function program(gl: WebGL2RenderingContext): WebGLProgram {
  const made = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)
    if (!shader) throw new Error('no shader')
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(made, shader)
  }
  gl.linkProgram(made)
  if (!gl.getProgramParameter(made, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(made) ?? 'no program')
  return made
}

/**
 * Rounds the normals off along a belly, never across a line: the hard edge of
 * a shadow would show every small unevenness of the mesh.
 */
function calm(normal: Float32Array, triangles: Uint32Array, spare: Float32Array) {
  for (let round = 0; round < 2; round++) {
    spare.set(normal)
    for (let i = 0; i < triangles.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const p = 3 * triangles[i + k]
        const q = 3 * triangles[i + ((k + 1) % 3)]
        const like = spare[p] * spare[q] + spare[p + 1] * spare[q + 1] + spare[p + 2] * spare[q + 2]
        if (like < 0.82) continue
        for (let j = 0; j < 3; j++) {
          normal[p + j] += spare[q + j]
          normal[q + j] += spare[p + j]
        }
      }
    }
    for (let i = 0; i < normal.length; i += 3) {
      const length = Math.hypot(normal[i], normal[i + 1], normal[i + 2]) || 1
      for (let j = 0; j < 3; j++) normal[i + j] /= length
    }
  }
}

/** Up to four numbers of each point, side by side. */
function woven(points: number, ...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(4 * points)
  parts.forEach((part, k) => {
    for (let i = 0; i < points; i++) out[4 * i + k] = part[i]
  })
  return out
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t

type Camera = { turn: number; height: number; reach: number }
/** The whole figure, hair to boots. */
const WHOLE: Camera = { turn: -0.45, height: 95, reach: 204 }
const FIELD = 0.42 // of the view, in radians

/** The angle a muscle is best seen from. */
const BACK: ReadonlySet<MuscleId> = new Set(['triceps', 'delt_rear', 'traps', 'mid_back', 'lats', 'lower_back', 'glutes', 'hamstrings', 'calves'])
const SIDE: ReadonlySet<MuscleId> = new Set(['delt_side', 'abductors', 'forearms', 'obliques'])

export class Figure {
  private gl: WebGL2RenderingContext
  private uniforms: Record<'view' | 'turn' | 'ink', WebGLUniformLocation | null>
  private place: Float32Array<ArrayBuffer>
  private normal: Float32Array<ArrayBuffer>
  private spare: Float32Array<ArrayBuffer>
  private out: Float32Array<ArrayBuffer>
  private chest: number[] = []
  private buffers: WebGLBuffer[] = []
  private now: Look | null = null
  private goal: Look | null = null
  private camera: Camera = { ...WHOLE }
  private aim: Camera = { ...WHOLE }
  private frame = 0
  private last = 0
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)').matches

  private canvas: HTMLCanvasElement
  private mesh: Mesh

  constructor(canvas: HTMLCanvasElement, mesh: Mesh) {
    this.canvas = canvas
    this.mesh = mesh
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true })
    if (!gl) throw new Error('no WebGL 2')
    this.gl = gl
    this.place = new Float32Array(mesh.place)
    this.normal = new Float32Array(mesh.normal)
    this.spare = new Float32Array(3 * mesh.points)
    this.out = new Float32Array(mesh.points)
    for (let i = 0; i < mesh.triangles.length; i++) {
      const next = i % 3 === 2 ? i - 2 : i + 1
      const [p, q] = [mesh.triangles[i], mesh.triangles[next]]
      if (mesh.who[p] < 3 && mesh.who[q] < 3) this.chest.push(p, q)
    }
    const used = program(gl)
    gl.useProgram(used)
    this.uniforms = {
      view: gl.getUniformLocation(used, 'view'),
      turn: gl.getUniformLocation(used, 'turn'),
      ink: gl.getUniformLocation(used, 'ink'),
    }
    gl.enable(gl.DEPTH_TEST)
    gl.enable(gl.CULL_FACE)
    const slots: [data: BufferSource, size: number, type: number][] = [
      [this.place, 3, gl.FLOAT],
      [this.normal, 3, gl.FLOAT],
      [new Uint8Array(4 * mesh.points), 4, gl.UNSIGNED_BYTE],
      [mesh.place, 3, gl.FLOAT],
      [woven(mesh.points, mesh.line, mesh.light, mesh.fibre, mesh.deep), 4, gl.UNSIGNED_BYTE],
      [woven(mesh.points, mesh.veinSide, mesh.veinAway, mesh.hair, mesh.wrap), 4, gl.UNSIGNED_BYTE],
    ]
    slots.forEach(([data, size, type], slot) => {
      const buffer = gl.createBuffer()
      this.buffers.push(buffer)
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW)
      gl.enableVertexAttribArray(slot)
      gl.vertexAttribPointer(slot, size, type, type !== gl.FLOAT, 0, 0)
    })
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.triangles, gl.STATIC_DRAW)
  }

  /** Grow (or shrink) to a new look; the first one appears as it is. */
  show(look: Look) {
    if (!this.now) this.now = { ...look, size: [...look.size] }
    this.goal = look
    this.shape()
    this.wake()
  }

  /** Turn by a drag of so many pixels. */
  drag(pixels: number) {
    this.aim.turn += pixels * 0.011
    this.camera.turn = this.aim.turn
    this.wake()
  }

  /** Go round to a muscle and closer; null: the whole figure again. */
  focus(muscle: MuscleId | null) {
    if (muscle === null) {
      this.aim = { ...WHOLE, turn: this.near(WHOLE.turn) }
    } else {
      const angle = BACK.has(muscle) ? Math.PI - 0.4 : SIDE.has(muscle) ? -1.25 : -0.35
      const id = MUSCLES.indexOf(muscle)
      let sum = 0
      let count = 0
      this.mesh.who.forEach((who, i) => {
        if (who !== id) return
        sum += this.mesh.place[3 * i + 1]
        count++
      })
      const height = Math.min(Math.max(sum / count, 48), 146)
      this.aim = { turn: this.near(angle), height, reach: 100 }
    }
    this.wake()
  }

  turnTo(side: 'front' | 'back') {
    this.aim.turn = this.near(side === 'front' ? WHOLE.turn : Math.PI + WHOLE.turn)
    this.wake()
  }

  /** The same angle, by the shortest way from where the figure stands. */
  private near(angle: number): number {
    const round = 2 * Math.PI
    return angle + Math.round((this.camera.turn - angle) / round) * round
  }

  /** The muscle drawn at a place of the page, if any. */
  pick(clientX: number, clientY: number): MuscleId | null {
    const box = this.canvas.getBoundingClientRect()
    const x = ((clientX - box.left) / box.width) * 2 - 1
    const y = 1 - ((clientY - box.top) / box.height) * 2
    const m = this.view()
    const { points, triangles, who } = this.mesh
    const seen = new Float32Array(3 * points)
    for (let i = 0; i < points; i++) {
      const [px, py, pz] = this.place.subarray(3 * i, 3 * i + 3)
      const w = m[3] * px + m[7] * py + m[11] * pz + m[15]
      seen[3 * i] = (m[0] * px + m[4] * py + m[8] * pz + m[12]) / w
      seen[3 * i + 1] = (m[1] * px + m[5] * py + m[9] * pz + m[13]) / w
      seen[3 * i + 2] = w
    }
    let best = Infinity
    let found = -1
    for (let i = 0; i < triangles.length; i += 3) {
      const [a, b, c] = [3 * triangles[i], 3 * triangles[i + 1], 3 * triangles[i + 2]]
      if (seen[a + 2] >= best) continue
      const side = (p: number, q: number) =>
        (seen[q] - seen[p]) * (y - seen[p + 1]) - (seen[q + 1] - seen[p + 1]) * (x - seen[p])
      if (side(a, b) < 0 || side(b, c) < 0 || side(c, a) < 0) continue
      best = seen[a + 2]
      found = who[triangles[i]]
    }
    return MUSCLES[found] ?? null
  }

  /** Move every point to where this look has it. */
  private shape() {
    const { now, goal, mesh } = this
    if (!now || !goal) return
    const rise = MUSCLES.map((id, i) => mix(THIN, RISE[id] ?? RISE_MOST, now.size[i]))
    const state = new Uint8Array(4 * mesh.points)
    for (let i = 0; i < mesh.points; i++) {
      const who = mesh.who[i]
      const inside = mesh.inside[i] / 255
      const padding = (mesh.soft[i] / 255) * now.fat
      const muscle = who < MUSCLE_COUNT
      let out = padding * (BELLY + 0.9 * (1 - inside))
      if (muscle) out += inside * rise[who] * (1 - 0.5 * padding)
      this.out[i] = out
      state[4 * i] = muscle && goal.lit.has(MUSCLES[who]) ? 255 : 0
      state[4 * i + 1] = muscle ? 255 * Math.min(now.size[who] * 1.5, 1) : 0
      state[4 * i + 2] = 255 * Math.min(padding * 1.3, 1)
      state[4 * i + 3] = mesh.cloth[i]
    }
    // The chest is one plate whatever its three parts have grown to
    for (let round = 0; round < 10; round++) {
      for (let i = 0; i < this.chest.length; i += 2) {
        const [p, q] = [this.chest[i], this.chest[i + 1]]
        const step = (this.out[q] - this.out[p]) * 0.15
        this.out[p] += step
        this.out[q] -= step
      }
    }
    for (let i = 0; i < 3 * mesh.points; i++) {
      this.place[i] = mesh.place[i] + mesh.normal[i] * this.out[(i / 3) | 0]
    }
    normals(this.place, mesh.triangles, this.normal)
    calm(this.normal, mesh.triangles, this.spare)
    const { gl, buffers } = this
    for (const [buffer, data] of [
      [buffers[0], this.place],
      [buffers[1], this.normal],
      [buffers[2], state],
    ] as const) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data)
    }
  }

  private view(): Float32Array<ArrayBuffer> {
    const { turn, height, reach } = this.camera
    const { width, height: tall } = this.canvas
    const shape = width / tall
    // `reach` centimetres fit from top to bottom, and the arms side to side
    const fit = Math.max(reach, (reach * 0.5) / shape)
    const distance = fit / 2 / Math.tan(FIELD / 2)
    const f = 1 / Math.tan(FIELD / 2)
    const [near, far] = [distance - 90, distance + 90]
    const [s, c] = [Math.sin(turn), Math.cos(turn)]
    const a = -(far + near) / (far - near)
    const b = (-2 * far * near) / (far - near)
    // Projection × (step back) × (turn about y)
    return new Float32Array([
      (f / shape) * c, 0, a * -s, s,
      0, f, 0, 0,
      (f / shape) * s, 0, a * c, -c,
      0, -f * height, -a * distance + b, distance,
    ])
  }

  private wake() {
    if (this.frame) return
    this.last = performance.now()
    this.frame = requestAnimationFrame(this.step)
  }

  private step = (time: number) => {
    this.frame = 0
    const part = this.calm ? 1 : 1 - Math.exp(-Math.min(time - this.last, 60) / 190)
    this.last = time
    let moving = false
    const toward = (from: number, to: number, close: number) => {
      if (Math.abs(to - from) < close) return to
      moving = true
      return mix(from, to, part)
    }
    const { camera, aim, now, goal } = this
    camera.turn = toward(camera.turn, aim.turn, 0.003)
    camera.height = toward(camera.height, aim.height, 0.1)
    camera.reach = toward(camera.reach, aim.reach, 0.1)
    if (now && goal && (now.fat !== goal.fat || now.size.some((size, i) => size !== goal.size[i]))) {
      now.fat = toward(now.fat, goal.fat, 0.004)
      now.size = now.size.map((size, i) => toward(size, goal.size[i], 0.004))
      this.shape()
    }
    this.draw()
    if (moving) this.frame = requestAnimationFrame(this.step)
  }

  /** Fit the canvas to its box, and draw. */
  draw() {
    const { gl, canvas } = this
    const dots = Math.min(devicePixelRatio, 2)
    const [width, height] = [Math.round(canvas.clientWidth * dots), Math.round(canvas.clientHeight * dots)]
    if (!width || !height) return
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    gl.viewport(0, 0, width, height)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    const [s, c] = [Math.sin(this.camera.turn), Math.cos(this.camera.turn)]
    gl.uniformMatrix4fv(this.uniforms.view, false, this.view())
    gl.uniformMatrix3fv(this.uniforms.turn, false, [c, 0, -s, 0, 1, 0, s, 0, c])
    // The back of a slightly larger body, all ink, is the outline
    for (const [cull, ink] of [
      [gl.FRONT, 0.3],
      [gl.BACK, 0],
    ]) {
      gl.cullFace(cull)
      gl.uniform1f(this.uniforms.ink, ink)
      gl.drawElements(gl.TRIANGLES, this.mesh.triangles.length, gl.UNSIGNED_INT, 0)
    }
  }

  stop() {
    cancelAnimationFrame(this.frame)
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
