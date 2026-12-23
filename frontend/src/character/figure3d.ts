/**
 * The character in 3D: one mesh, one light, an ink outline, drawn with plain
 * WebGL 2. The mesh (body.bin) comes from scripts/sculpt-character.py: every
 * point knows its muscle, how far it is from that muscle's edge and how soft
 * the body is there, so muscles and belly grow by moving points along their
 * normals. Draws only when something moves.
 */
import bodyUrl from './body.bin?url'
import { MUSCLES } from './muscles'
import type { MuscleId } from './muscles'

type Colour = [number, number, number]

const INK: Colour = [0.075, 0.08, 0.1]
const BONE: Colour = [0.93, 0.9, 0.84]
const IRON: Colour = [0.33, 0.35, 0.41]
const CRIMSON: Colour = [0.84, 0.07, 0.17]
// After the muscles: skin between them, face, hair, headband, eyes, cloth, boots
const OTHERS: Colour[] = [[0.16, 0.17, 0.21], BONE, [0.13, 0.135, 0.17], CRIMSON, [1, 0.16, 0.27], CRIMSON, [0.17, 0.175, 0.21]]
const MUSCLE_COUNT = MUSCLES.length
const EYES = MUSCLE_COUNT + 4

/** How many centimetres a muscle can rise; the small ones less. */
const RISE: Partial<Record<MuscleId, number>> = { abs: 0.9, obliques: 0.9, neck: 0.9, forearms: 1.3, traps: 1.5, lower_back: 1.1 }
const RISE_MOST = 2
const THIN = -0.9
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
  const mesh = { points: 2 * half, place, triangles, who: twice(), inside: twice(), light: twice(), soft: twice() }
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
layout(location=2) in vec4 colour;
layout(location=3) in float light;
uniform mat4 view;
uniform mat3 turn;
uniform float ink;
out vec3 n;
out vec4 c;
out float l;
void main() {
  n = turn * normal;
  c = colour;
  l = light;
  gl_Position = view * vec4(place + normal * ink, 1.0);
}`

// Two hard steps of shadow, as inked, and a crimson light from behind
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 n;
in vec4 c;
in float l;
uniform float ink;
out vec4 result;
void main() {
  if (ink > 0.0) { result = vec4(0.02, 0.02, 0.028, 1.0); return; }
  vec3 m = normalize(n);
  float d = dot(m, normalize(vec3(-0.5, 0.62, 0.62))) * mix(0.6, 1.0, l) + (l - 1.0) * 0.35;
  float lit = 0.42 + 0.3 * smoothstep(-0.08, 0.02, d) + 0.3 * smoothstep(0.42, 0.56, d);
  float shine = smoothstep(0.955, 0.985, dot(m, normalize(vec3(-0.42, 0.6, 0.8))));
  float edge = smoothstep(0.62, 0.78, 1.0 - m.z) * smoothstep(0.05, 0.4, m.x);
  vec3 colour = c.rgb * mix(lit, 1.0, c.a) + shine * 0.12 * (1.0 - c.a);
  result = vec4(mix(colour, vec3(0.86, 0.08, 0.18), edge * 0.8 * l), 1.0);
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

const mix = (a: number, b: number, t: number) => a + (b - a) * t

type Camera = { turn: number; height: number; reach: number }
/** The whole figure, hair to boots. */
const WHOLE: Camera = { turn: -0.45, height: 97, reach: 212 }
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
      [mesh.light, 1, gl.UNSIGNED_BYTE],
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

  /** Move every point to where this look has it, and colour it. */
  private shape() {
    const { now, goal, mesh } = this
    if (!now || !goal) return
    const rise = MUSCLES.map((id, i) => mix(THIN, RISE[id] ?? RISE_MOST, now.size[i]))
    const tones = MUSCLES.map((id, i): Colour => {
      if (goal.lit.has(id)) return CRIMSON
      const t = Math.min(now.size[i] * 1.7, 1)
      return [mix(IRON[0], BONE[0], t), mix(IRON[1], BONE[1], t), mix(IRON[2], BONE[2], t)]
    })
    const colour = new Uint8Array(4 * mesh.points)
    for (let i = 0; i < mesh.points; i++) {
      const who = mesh.who[i]
      const inside = mesh.inside[i] / 255
      const padding = (mesh.soft[i] / 255) * now.fat
      let out = padding * (BELLY + 0.9 * (1 - inside))
      if (who < MUSCLE_COUNT) out += inside * rise[who] * (1 - 0.5 * padding)
      const tone = who < MUSCLE_COUNT ? tones[who] : OTHERS[who - MUSCLE_COUNT]
      // The creases are ink; under fat they fade
      const clear = who === MUSCLE_COUNT ? 1 : Math.min(inside * 2 + padding * 1.3, 1)
      for (let k = 0; k < 3; k++) {
        this.place[3 * i + k] = mesh.place[3 * i + k] + mesh.normal[3 * i + k] * out
        colour[4 * i + k] = 255 * mix(INK[k], tone[k], clear)
      }
      colour[4 * i + 3] = who === EYES ? 255 : 0
    }
    normals(this.place, mesh.triangles, this.normal)
    const { gl, buffers } = this
    for (const [buffer, data] of [
      [buffers[0], this.place],
      [buffers[1], this.normal],
      [buffers[2], colour],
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
      [gl.FRONT, 0.42],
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
