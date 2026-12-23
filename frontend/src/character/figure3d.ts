/**
 * The character in 3D: one mesh, skin and light, drawn with plain WebGL 2.
 * The mesh (body.bin) comes from scripts/sculpt-character.py: every point
 * knows its muscle, how far it is from that muscle's edge, which fibre it lies
 * on, how near a vein is and how soft the body is there. Muscles and belly
 * grow by moving points along their normals; fibres and veins come out as a
 * muscle grows and sink under fat. Draws only when something moves.
 */
import bodyUrl from './body.bin?url'
import { MUSCLES } from './muscles'
import type { MuscleId } from './muscles'

const MUSCLE_COUNT = MUSCLES.length
// After the muscles: skin between them, hair, the wraps on the hands
const HAIR = MUSCLE_COUNT + 1
const WRAP = MUSCLE_COUNT + 2

/** How many centimetres a muscle can rise; the small ones less. */
const RISE: Partial<Record<MuscleId, number>> = { abs: 0.9, obliques: 0.9, neck: 0.9, forearms: 1.3, traps: 1.5, lower_back: 1.1 }
const RISE_MOST = 2.7
const THIN = -0.7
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
  furrow: Uint8Array<ArrayBuffer>
  fibre: Uint8Array<ArrayBuffer>
  veinSide: Uint8Array<ArrayBuffer>
  veinAway: Uint8Array<ArrayBuffer>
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
    who: twice(), inside: twice(), light: twice(), soft: twice(), furrow: twice(),
    fibre: twice(), veinSide: twice(), veinAway: twice(),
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

// Skin under three lights. What is finer than the mesh (fibres, veins, eyes,
// brows, the trunks) is worked out for each dot from its place on the body.
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 n; // the normal and the place, as turned
in vec3 v;
in vec3 p; // the place on the body before it grew, both halves as one
in vec4 s; // lit, size, fat, furrow
in vec4 d; // inside, open to light, fibre, -
in vec4 k; // vein side, vein away, hair, wrap
uniform float ink;
out vec4 result;

float hash(vec3 q) { return fract(sin(dot(q, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float noise(vec3 q) {
  vec3 i = floor(q), f = fract(q);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float along(vec2 q, vec2 a, vec2 b) {
  return length(q - a - (b - a) * clamp(dot(q - a, b - a) / dot(b - a, b - a), 0.0, 1.0));
}

// The fibres of a muscle, -1 to 1: bundles of uneven depth
float threads(vec3 q, float fibre) {
  float wave = noise(q * 0.45);
  return (sin(fibre * 8.0 + wave * 5.0) * 0.6 + sin(fibre * 15.0 + wave * 9.0) * 0.4) * smoothstep(0.2, 0.65, wave);
}

struct Fine { float cut, vein, skin, cloth, wrap, hair; };

// The relief finer than the mesh, in centimetres
float relief(vec3 q, float fibre, float side, Fine f) {
  float h = threads(q, fibre) * f.cut * 0.036;
  h += exp(-pow(side / 0.17, 2.0)) * f.vein * 0.08;
  h += (noise(q * 4.0) - 0.5) * 0.012 * f.skin;
  h += noise(q * vec3(0.9, 0.22, 0.9)) * 0.28 * f.cloth;
  h += smoothstep(0.2, 0.8, abs(fract((q.y + q.x * 0.5) / 1.5) - 0.5) * 2.0) * 0.06 * f.wrap;
  return h + sin(fibre * 7.0) * 0.04 * f.hair;
}

void main() {
  if (ink > 0.0) { result = vec4(0.02, 0.012, 0.014, 1.0); return; }
  float lit = s.x, size = s.y, fat = s.z;
  float hair = smoothstep(0.45, 0.55, k.z), wrap = smoothstep(0.45, 0.55, k.w);
  float body = (1.0 - hair) * (1.0 - wrap);
  float hem = 83.5 - p.x * 0.1 + smoothstep(2.0, 0.0, p.x) * 2.0;
  float cloth = body * step(p.x, 28.0) * smoothstep(hem - 0.12, hem + 0.12, p.y) * smoothstep(105.1, 104.9, p.y);
  float belt = cloth * smoothstep(101.4, 101.6, p.y);
  float skin = body * (1.0 - cloth);

  float fibre = (d.z * 255.0 - 128.0) / 10.0;
  float side = (k.x * 255.0 - 128.0) / 63.0;
  float fine = 1.0 - smoothstep(0.1, 0.36, fwidth(fibre));
  float cut = d.x * smoothstep(0.08, 0.6, size) * (1.0 - fat) * fine * body * mix(1.0, 0.25, cloth);
  float vein = (1.0 - smoothstep(0.45, 0.8, k.y * 2.0)) * skin * (1.0 - fat) * mix(0.3, 1.0, smoothstep(0.1, 0.5, size));
  Fine f = Fine(cut, vein, skin, cloth, wrap, hair * (1.0 - smoothstep(0.2, 0.6, fwidth(fibre))));
  float height = relief(p, fibre, side, f);
  // What is next to this dot, followed along the surface: finer than the
  // steps of two dots that derivatives of the height itself would give
  vec3 dx = dFdx(v), dy = dFdy(v);
  float hx = relief(p + dFdx(p) * 0.7, fibre + dFdx(fibre) * 0.7, side + dFdx(side) * 0.7, f) - height;
  float hy = relief(p + dFdy(p) * 0.7, fibre + dFdy(fibre) * 0.7, side + dFdy(side) * 0.7, f) - height;
  vec3 N = normalize(n);
  vec3 r1 = cross(dy, N), r2 = cross(N, dx);
  float det = dot(dx, r1);
  vec3 M = normalize(abs(det) * N - sign(det) * (hx * r1 + hy * r2) / 0.7);
  float valley = clamp(-threads(p, fibre), 0.0, 1.0) * cut;
  float lock_ = sin(fibre * 7.0);
  vein *= exp(-pow(side / 0.17, 2.0));

  // What it is made of
  float blush = noise(p * 0.18) * 0.5 + noise(p * 0.7) * 0.25;
  vec3 colour = mix(vec3(0.33, 0.145, 0.08), vec3(0.44, 0.21, 0.125), blush);
  colour = mix(colour, vec3(0.38, 0.2, 0.16), vein * 0.5);
  float crease = s.w * (1.0 - fat);
  colour *= mix(vec3(1.0), vec3(0.2, 0.1, 0.09), crease * mix(0.5, 0.95, size));
  colour *= 1.0 - vec3(0.34, 0.45, 0.45) * valley;
  float front = step(3.0, p.z);
  // Chest and navel
  colour *= 1.0 - vec3(0.35, 0.5, 0.5) * front * smoothstep(1.25, 1.0, length(p.xy - vec2(12.4, 138.6)));
  colour *= 1.0 - 0.75 * front * smoothstep(0.9, 0.2, length((p.xy - vec2(0.0, 110.6)) * vec2(1.0, 0.6)));
  float gloss = 0.55;
  if (p.y > 160.0 && p.z > 2.0) {
    // The face: lips, brows, eyes
    vec2 q = p.xy;
    float lips = smoothstep(0.12, -0.12, abs(q.y - 166.35) - 0.8 * (1.0 - pow(q.x / 2.6, 2.0)));
    colour = mix(colour, colour * vec3(0.8, 0.55, 0.55), lips * step(q.x, 2.7));
    colour *= 1.0 - 0.8 * smoothstep(0.16, 0.02, abs(q.y - 166.4 - q.x * q.x * 0.012)) * step(q.x, 2.6);
    float brow = along(q, vec2(1.5, 174.35), vec2(5.4, 175.75)) - mix(0.5, 0.22, smoothstep(2.0, 5.6, q.x));
    colour = mix(colour, vec3(0.02, 0.012, 0.01), smoothstep(0.12, -0.12, brow) * 0.95);
    vec2 e = q - vec2(3.15, 172.4 + (q.x - 3.15) * 0.14);
    float open = 0.52 * (1.0 - pow(abs(e.x) / 1.4, 2.0));
    float eye = smoothstep(0.05, -0.05, abs(e.y) - open) * step(abs(e.x), 1.4);
    float lash = smoothstep(0.2, 0.02, abs(e.y - open)) * step(abs(e.x), 1.5) * step(-0.1, e.y);
    colour *= 1.0 - 0.45 * smoothstep(1.3, 0.3, length(e * vec2(0.62, 1.0)));
    float iris = length(e - vec2(-0.08, 0.12));
    vec3 ball = mix(vec3(0.62, 0.58, 0.55), vec3(0.2, 0.035, 0.02), smoothstep(0.52, 0.46, iris));
    ball = mix(ball, vec3(0.005), smoothstep(0.24, 0.18, iris));
    ball += smoothstep(0.13, 0.05, length(e - vec2(-0.25, 0.3))) * 1.5;
    colour = mix(colour, ball * mix(1.0, 0.45, smoothstep(0.0, open, e.y)), eye);
    colour = mix(colour, vec3(0.012), lash);
  }
  vec3 fabric = mix(vec3(0.009, 0.009, 0.012), vec3(0.26, 0.005, 0.016), max(belt, smoothstep(1.5, 1.3, abs(p.z + 0.6)) * step(12.0, p.x)));
  colour = mix(colour, fabric, cloth);
  colour = mix(colour, vec3(0.28, 0.006, 0.018), wrap);
  colour = mix(colour, vec3(0.035, 0.02, 0.018) * (1.0 + 0.5 * lock_), hair);
  gloss = mix(gloss, 0.12, max(cloth, wrap));
  colour = mix(colour, vec3(0.5, 0.008, 0.028), lit * 0.88);

  // Key from the upper left, a cold fill, red light from behind
  float open_ = pow(d.y, 2.2);
  vec3 eyeward = vec3(0.0, 0.0, 1.0);
  vec3 key = normalize(vec3(-0.66, 0.7, 0.24));
  float facing = dot(M, key);
  float direct = smoothstep(0.05, 0.85, facing) * mix(0.15, 1.0, open_);
  vec3 soft = vec3(direct) + vec3(0.16, 0.03, 0.01) * skin * smoothstep(-0.35, 0.05, facing) * smoothstep(0.45, 0.05, facing) * open_;
  vec3 light = soft * vec3(3.2, 2.75, 2.3);
  light += vec3(0.09, 0.1, 0.16) * (0.5 + 0.5 * M.y) * open_;
  light += vec3(0.17, 0.15, 0.18) * max(dot(M, normalize(vec3(0.5, 0.1, 0.8))), 0.0) * open_;
  vec3 seen = colour * light;
  float shine = pow(max(dot(M, normalize(key + eyeward)), 0.0), 44.0) * 0.65;
  shine += pow(max(dot(M, normalize(vec3(0.75, 0.35, 0.3) + eyeward)), 0.0), 22.0) * 0.12;
  seen += shine * gloss * open_ * mix(vec3(1.0, 0.9, 0.8), vec3(0.5, 0.42, 0.4), hair);
  float rim = pow(1.0 - max(M.z, 0.0), 2.6);
  seen += rim * smoothstep(0.0, 0.7, M.x) * vec3(1.5, 0.06, 0.13) * mix(0.3, 1.0, open_);
  seen += rim * smoothstep(0.1, 0.8, -M.x) * vec3(0.3, 0.32, 0.4) * open_;
  seen += lit * vec3(0.1, 0.0, 0.008);
  result = vec4(pow(1.0 - exp(-seen * 1.25), vec3(1.0 / 2.2)), 1.0);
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
      [woven(mesh.points, mesh.inside, mesh.light, mesh.fibre), 4, gl.UNSIGNED_BYTE],
      [
        woven(
          mesh.points, mesh.veinSide, mesh.veinAway,
          mesh.who.map((who) => (who === HAIR ? 255 : 0)),
          mesh.who.map((who) => (who === WRAP ? 255 : 0)),
        ), 4, gl.UNSIGNED_BYTE,
      ],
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
      for (let k = 0; k < 3; k++) this.place[3 * i + k] = mesh.place[3 * i + k] + mesh.normal[3 * i + k] * out
      state[4 * i] = muscle && goal.lit.has(MUSCLES[who]) ? 255 : 0
      state[4 * i + 1] = muscle ? 255 * Math.min(now.size[who] * 1.5, 1) : 0
      state[4 * i + 2] = 255 * Math.min(padding * 1.3, 1)
      state[4 * i + 3] = muscle ? mesh.furrow[i] : 0
    }
    normals(this.place, mesh.triangles, this.normal)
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
      [gl.FRONT, 0.16],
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
