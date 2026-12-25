import { CAR } from './layout'
import { J, JOINTS, type Build, type Joint } from './joints'

export type PoseName =
  | 'stand' | 'sit' | 'feetUp' | 'phone' | 'doze' | 'strap' | 'run' | 'cower' | 'beg' | 'duck' | 'brace' | 'taunt'
  | 'watch' | 'text' | 'call' | 'bag' | 'eat' | 'straps' | 'lean' | 'spread' | 'crossed' | 'shove' | 'mock'

type V3 = readonly [number, number, number]
type Side = 'L' | 'R'

interface Torso {
  /** Moves the hips from their standing place. */
  x?: number
  y?: number
  z?: number
  /** Radians: forward from the hips, sideways to his left, and turning to his left. */
  lean?: number
  side?: number
  twist?: number
  /** Extra forward bend that starts at the ribs. */
  curl?: number
  nod?: number
  /** Turns the hips themselves. */
  hips?: number
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const size = (a: V3) => Math.hypot(a[0], a[1], a[2])

function turn(v: V3, lean: number, side: number, yaw: number): V3 {
  let [x, y, z] = v
  let c = Math.cos(lean)
  let s = Math.sin(lean)
  ;[y, z] = [y * c - z * s, y * s + z * c]
  c = Math.cos(side)
  s = Math.sin(side)
  ;[x, y] = [x * c + y * s, y * c - x * s]
  c = Math.cos(yaw)
  s = Math.sin(yaw)
  return [x * c + z * s, y, z * c - x * s]
}

/** Lays one body out joint by joint, keeping every bone its true length. */
class Figure {
  constructor(private readonly build: Build, private readonly out: Float32Array) {}

  rest(j: Joint): V3 {
    const n = J[j] * 3
    return [this.build[n], this.build[n + 1], this.build[n + 2]]
  }

  at(j: Joint): V3 {
    const n = J[j] * 3
    return [this.out[n], this.out[n + 1], this.out[n + 2]]
  }

  private put(j: Joint, p: V3) {
    this.out.set(p, J[j] * 3)
  }

  torso({ x = 0, y = 0, z = 0, lean = 0, side = 0, twist = 0, curl = 0, nod = 0, hips = 0 }: Torso) {
    const root = this.rest('pelvis')
    const from = (a: Joint, b: Joint) => sub(this.rest(b), this.rest(a))
    const pelvis = add(root, [x, y, z])
    this.put('pelvis', pelvis)
    for (const j of ['hipL', 'hipR'] as const) this.put(j, add(pelvis, turn(from('pelvis', j), lean * 0.4, side * 0.3, hips)))
    const belly = add(pelvis, turn(from('pelvis', 'belly'), lean * 0.6, side * 0.6, hips))
    const chest = add(belly, turn(from('belly', 'chest'), lean + curl, side, hips + twist))
    this.put('belly', belly)
    this.put('chest', chest)
    for (const j of ['shL', 'shR'] as const) this.put(j, add(chest, turn(from('chest', j), lean + curl, side, hips + twist)))
    this.put('head', add(chest, turn(from('chest', 'head'), lean + curl + nod, side, hips + twist)))
  }

  /** Puts an end joint on a spot and bends the middle one toward hint. */
  private reach(root: Joint, mid: Joint, end: Joint, goal: V3, hint: V3) {
    const a = this.at(root)
    const upper = size(sub(this.rest(mid), this.rest(root)))
    const lower = size(sub(this.rest(end), this.rest(mid)))
    let line = sub(goal, a)
    const d = Math.min(Math.max(size(line), Math.abs(upper - lower) + 0.02), (upper + lower) * 0.997)
    line = scale(line, 1 / (size(line) || 1))
    const along = (upper * upper - lower * lower + d * d) / (2 * d)
    let out = sub(hint, scale(line, dot(hint, line)))
    out = scale(out, Math.sqrt(Math.max(0, upper * upper - along * along)) / (size(out) || 1))
    this.put(mid, add(add(a, scale(line, along)), out))
    this.put(end, add(a, scale(line, d)))
  }

  /** Offsets are from his own shoulder height at the centre of the chest; x is outward. */
  hand(side: Side, x: number, y: number, z: number, elbow: V3 = [0.5, -1, -0.5]) {
    const m = side === 'L' ? 1 : -1
    const c = this.at('chest')
    this.reach(`sh${side}`, `el${side}`, `ha${side}`, [c[0] + m * x, c[1] + y, c[2] + z], [m * elbow[0], elbow[1], elbow[2]])
  }

  /** x is outward, y above where the ankle stands, z forward. */
  foot(side: Side, x: number, y: number, z: number, knee: V3 = [0.12, 0, 1]) {
    const m = side === 'L' ? 1 : -1
    const base = this.rest(`fo${side}`)
    this.reach(`hip${side}`, `kn${side}`, `fo${side}`, [m * x, base[1] + y, base[2] + z], [m * knee[0], knee[1], knee[2]])
  }

  /** Hip travel that brings him down onto a seat. */
  get seatDrop() {
    return CAR.seatHeight + 0.095 - this.rest('hipL')[1]
  }
}

const s = Math.sin
const c = Math.cos

/** Where the eating hand is: 0 in the bag, 1 at the mouth. */
export function biteAt(t: number) {
  const k = (t * 0.75) % 1
  const up = Math.min(1, Math.max(0, (k - 0.15) / 0.2))
  const down = Math.min(1, Math.max(0, (k - 0.6) / 0.2))
  return up * up * (3 - 2 * up) - down * down * (3 - 2 * down)
}

/** Writes a pose in the figure's own space: feet on y = 0, facing +z. */
export function writePose(name: PoseName, t: number, build: Build, out: Float32Array) {
  const f = new Figure(build, out)
  const breath = s(t * 1.7) * 0.012
  const hang = (side: Side, sway = 0) => f.hand(side, 0.25, -0.5, 0.05 + sway, [0.6, 0, -1])
  const sit = (torso: Torso = {}) => {
    f.torso({ y: f.seatDrop, lean: -0.1, curl: 0.12 + breath, ...torso })
    f.foot('L', 0.14, 0, 0.4)
    f.foot('R', 0.14, 0, 0.4)
  }
  switch (name) {
    case 'stand':
      f.torso({ x: s(t * 0.7) * 0.012, curl: 0.04 + breath, side: s(t * 0.7) * 0.015 })
      hang('L')
      hang('R')
      f.foot('L', 0.12, 0, 0.02)
      f.foot('R', 0.12, 0, -0.02)
      break
    case 'sit':
      sit()
      f.hand('L', 0.13, -0.4, 0.29, [1, -0.6, -0.4])
      f.hand('R', 0.13, -0.4, 0.29, [1, -0.6, -0.4])
      break
    case 'feetUp': {
      // Side-on across the bench: legs out along the seats to his left, one knee up.
      const wag = s(t * 5) * 0.02
      f.torso({ x: -0.06, y: f.seatDrop + 0.01, z: -0.02, lean: -0.3, curl: 0.34 + breath, hips: 1.05, twist: -0.45, nod: -0.05 })
      f.foot('L', 0.72, CAR.seatHeight + 0.01, 0.08 + wag, [0, 1, 0.2])
      f.foot('R', -0.56, CAR.seatHeight - 0.03, 0.2 - wag, [0, 1, 0.45])
      f.hand('L', 0.3, -0.18, 0.28, [0.6, -1, 0])
      f.hand('R', 0.2, -0.42, 0.2 + s(t * 0.6) * 0.01, [0.9, -0.3, -0.4])
      break
    }
    case 'phone':
      sit({ curl: 0.26 + breath, nod: 0.3 })
      f.hand('L', 0.05, -0.2, 0.31, [0.7, -1, 0])
      f.hand('R', 0.05, -0.2, 0.31, [0.7, -1, 0])
      break
    case 'doze': {
      const nod = Math.max(0, s(t * 0.8)) * 0.25
      sit({ curl: 0.18 + breath, nod: 0.3 + nod, side: 0.06 })
      f.hand('L', 0.05, -0.38, 0.24, [1, -0.5, -0.3])
      f.hand('R', 0.05, -0.39, 0.25, [1, -0.5, -0.3])
      break
    }
    case 'watch': {
      // Phone held out for the whole car to enjoy, shaking with laughter.
      const laugh = Math.max(0, s(t * 1.5)) ** 0.6
      const heave = s(t * 17) * 0.02 * laugh
      sit({ lean: -0.12 - laugh * 0.05, curl: 0.12 + laugh * 0.16 + heave, nod: 0.12 - laugh * 0.42, side: laugh * 0.05 })
      f.hand('R', 0.04, -0.04 + heave, 0.36, [0.7, -1, 0])
      f.hand('L', 0.14, -0.38 + laugh * Math.abs(s(t * 8.5)) * 0.16, 0.28, [1, -0.4, -0.4])
      break
    }
    case 'text':
      f.torso({ x: s(t * 0.6) * 0.01, curl: 0.14 + breath, nod: 0.3, side: s(t * 0.6) * 0.015 })
      f.hand('R', 0.06, -0.17, 0.3, [0.7, -1, 0])
      hang('L')
      f.foot('L', 0.12, 0, 0.03)
      f.foot('R', 0.12, 0, -0.03)
      break
    case 'call': {
      // The other hand does all the talking.
      const beat = s(t * 7.5)
      f.torso({ x: s(t * 1.9) * 0.03, lean: 0.05 + beat * 0.03, curl: 0.08, twist: s(t * 1.9) * 0.3, side: -0.05 })
      f.hand('R', 0.135, 0.075, 0.075, [1, -0.8, 0.1])
      f.hand('L', 0.3 + s(t * 3.1) * 0.08, -0.06 + beat * 0.13, 0.36 + c(t * 3.1) * 0.08, [0.9, -0.8, -0.2])
      f.foot('L', 0.15, 0, 0.08)
      f.foot('R', 0.15, 0, -0.06)
      break
    }
    case 'bag':
      sit({ curl: 0.18 + breath, nod: 0.1 })
      f.hand('L', 0.04, -0.29, 0.24, [1, -0.6, -0.2])
      f.hand('R', 0.05, -0.31, 0.25, [1, -0.6, -0.2])
      break
    case 'eat': {
      const k = biteAt(t)
      sit({ curl: 0.24 + k * 0.06, nod: 0.22 - k * 0.1 })
      f.hand('L', 0.03, -0.2, 0.25, [1, -0.6, -0.2])
      f.hand('R', 0.05 - k * 0.01, -0.13 + k * 0.14, 0.27 - k * 0.05, [1, -0.5, 0])
      break
    }
    case 'straps':
      f.torso({ lean: 0.09, curl: 0.06 + breath, side: s(t * 0.8) * 0.015 })
      f.hand('L', 0.11, -0.14, 0.15, [0.9, -0.8, -0.3])
      f.hand('R', 0.11, -0.14, 0.15, [0.9, -0.8, -0.3])
      f.foot('L', 0.13, 0, 0.03)
      f.foot('R', 0.13, 0, -0.03)
      break
    case 'lean': {
      // All her weight against the pole on her left.
      const settle = s(t * 1.3) * 0.012
      f.torso({ x: 0.02, y: -0.025, side: 0.2 + settle, curl: 0.1 + breath, nod: 0.26, lean: -0.04 })
      f.hand('R', 0.03, -0.16, 0.29, [0.8, -1, 0])
      f.hand('L', 0.02, -0.24, 0.2, [1, -0.8, -0.2])
      f.foot('L', -0.05, 0, 0.12, [0.1, 0, 1])
      f.foot('R', 0.24, 0, -0.02)
      break
    }
    case 'spread': {
      const sway = s(t * 1.1) * 0.02
      f.torso({ y: f.seatDrop, z: 0.03, lean: -0.3, curl: 0.24 + breath, side: sway })
      f.foot('L', 0.4, 0, 0.36, [1.1, 0.2, 0.7])
      f.foot('R', 0.4, 0, 0.36, [1.1, 0.2, 0.7])
      f.hand('L', 0.35, -0.4, 0.26, [1, -0.2, -0.6])
      f.hand('R', 0.35, -0.4, 0.26, [1, -0.2, -0.6])
      break
    }
    case 'crossed': {
      // Right ankle over the left knee, sole out toward whoever sits on the left, never still.
      const shake = s(t * 36) * 0.026
      sit({ lean: -0.2, curl: 0.24 + breath, nod: 0.22, side: -0.04 })
      f.foot('L', 0.13, Math.max(0, shake) * 0.7, 0.36)
      f.foot('R', -0.3, 0.43 + shake, 0.36 + shake * 0.5, [1.2, 0.5, 0.5])
      f.hand('R', 0.05, -0.16, 0.29, [0.8, -1, 0])
      f.hand('L', 0.2, -0.38, 0.24, [1, -0.5, -0.4])
      break
    }
    case 'strap':
      f.torso({ x: s(t * 0.9) * 0.015, side: s(t * 0.9) * 0.03, curl: breath })
      f.hand('R', 0.17, CAR.strapWrist - f.at('chest')[1], 0.09, [1, 0.1, 0.5])
      hang('L')
      f.foot('L', 0.13, 0, 0.03)
      f.foot('R', 0.13, 0, -0.03)
      break
    case 'run': {
      const k = t * 11
      f.torso({ y: -0.05 + Math.abs(s(k)) * 0.05, lean: 0.22, curl: 0.1, twist: s(k) * 0.18, hips: -s(k) * 0.12 })
      for (const [side, phase] of [['L', k], ['R', k + Math.PI]] as const) {
        const lift = Math.max(0, c(phase))
        f.foot(side, 0.09, lift * 0.26, s(phase) * 0.36 - lift * 0.05, [0.05, 0.2, 1])
        f.hand(side, 0.24, -0.2 + s(phase) * -0.05, 0.12 - s(phase) * 0.24, [0.5, -0.6, -1])
      }
      break
    }
    case 'brace': {
      // Fists up, wobbling, plainly no idea how to fight.
      const sway = s(t * 5) * 0.03
      f.torso({ x: sway, y: -0.06, lean: 0.12, curl: 0.16, twist: -0.25, side: s(t * 5) * 0.03, hips: -0.3 })
      f.hand('L', 0.12, 0.02 + sway, 0.33, [0.7, -1, 0])
      f.hand('R', 0.1, 0.0 - sway, 0.24, [0.8, -1, 0])
      f.foot('L', 0.16, 0, 0.2)
      f.foot('R', 0.18, 0, -0.16)
      break
    }
    case 'cower': {
      const shake = s(t * 34) * 0.006
      f.torso({ x: shake, y: -0.14, z: -0.06, lean: 0.34, curl: 0.42, nod: 0.25 })
      f.hand('L', 0.08, 0.26 + shake, 0.24, [0.9, -0.5, 0.5])
      f.hand('R', 0.08, 0.28 - shake, 0.26, [0.9, -0.5, 0.5])
      f.foot('L', 0.13, 0, 0.1)
      f.foot('R', 0.14, 0, -0.08)
      break
    }
    case 'beg': {
      const rub = s(t * 12) * 0.018
      const down = 0.1 + size(sub(f.rest('hipL'), f.rest('knL'))) * 0.93 - f.rest('hipL')[1]
      f.torso({ y: down, z: -0.12, lean: 0.12, curl: 0.2 + s(t * 2.4) * 0.05, nod: -0.25 })
      f.foot('L', 0.12, -0.02, -0.42, [0.1, -1, 0.8])
      f.foot('R', 0.12, -0.02, -0.42, [0.1, -1, 0.8])
      f.hand('L', 0.055, 0.03 + rub, 0.26, [0.3, -1, -0.1])
      f.hand('R', 0.055, 0.03 - rub, 0.26, [0.3, -1, -0.1])
      break
    }
    case 'duck': {
      const shake = s(t * 28) * 0.003
      f.torso({ x: shake, y: -0.45, z: -0.12, lean: 0.55, curl: 0.45, nod: 0.2 })
      f.foot('L', 0.15, 0, 0.06, [0.35, 0.2, 1])
      f.foot('R', 0.15, 0, -0.04, [0.35, 0.2, 1])
      f.hand('L', 0.07, 0.25, 0.12, [1, -0.1, 0.6])
      f.hand('R', 0.07, 0.25, 0.12, [1, -0.1, 0.6])
      break
    }
    case 'taunt':
      f.torso({ x: s(t * 6) * 0.015, lean: 0.06, curl: 0.1, side: s(t * 6) * 0.03 })
      f.hand('R', 0.18, 0.12 + s(t * 11) * 0.05, 0.36, [0.8, -1, 0])
      f.hand('L', 0.24, -0.3, -0.02, [1, 0, -0.5])
      f.foot('L', 0.15, 0, 0.04)
      f.foot('R', 0.15, 0, -0.02)
      break
    case 'shove': {
      // Everyone wants out first: shoulder down, palms on whoever is in front, feet scrabbling.
      const k = t * 10
      const heave = Math.max(0, s(t * 5.5))
      f.torso({ y: -0.07, z: heave * 0.03, lean: 0.2 + heave * 0.12, curl: 0.08, side: s(t * 4.3) * 0.09, twist: s(t * 5.5) * 0.2 })
      f.hand('L', 0.17, 0.05 + s(k * 0.7) * 0.05, 0.3, [1, -0.7, -0.2])
      f.hand('R', 0.17, 0.05 - s(k * 0.7) * 0.05, 0.3, [1, -0.7, -0.2])
      f.foot('L', 0.12, Math.max(0, s(k)) * 0.07, -0.12 + c(k) * 0.08)
      f.foot('R', 0.12, Math.max(0, -s(k)) * 0.07, -0.12 - c(k) * 0.08)
      break
    }
    case 'mock': {
      // Thumbs at the temples, fingers waggling, backside going from side to side.
      const sway = s(t * 7)
      f.torso({ x: sway * 0.05, y: -0.06, z: -0.03, lean: 0.24, curl: 0.06, side: sway * -0.16, nod: -0.2, hips: sway * 0.12 })
      const wave = s(t * 15) * 0.025
      f.hand('L', 0.17, 0.3 + wave, 0.12, [1, -0.3, 0.1])
      f.hand('R', 0.17, 0.3 - wave, 0.12, [1, -0.3, 0.1])
      f.foot('L', 0.17, 0, 0.02, [0.4, 0, 1])
      f.foot('R', 0.17, 0, 0.02, [0.4, 0, 1])
      break
    }
  }
}

const PAIRS = (['sh', 'el', 'ha', 'hip', 'kn', 'fo'] as const).map((n) => [J[`${n}L`], J[`${n}R`]] as const)

/** The same pose seen in a looking glass. */
export function mirrorPose(p: Float32Array) {
  for (let i = 0; i < JOINTS; i++) p[i * 3] *= -1
  for (const [l, r] of PAIRS)
    for (let k = 0; k < 3; k++) [p[l * 3 + k], p[r * 3 + k]] = [p[r * 3 + k], p[l * 3 + k]]
}

/** Turns a pose by yaw and moves it to its spot in the car. */
export function placePose(local: Float32Array, out: Float32Array, x: number, y: number, z: number, yaw: number) {
  const sn = Math.sin(yaw)
  const cs = Math.cos(yaw)
  for (let i = 0; i < JOINTS; i++) {
    const n = i * 3
    out[n] = x + local[n] * cs + local[n + 2] * sn
    out[n + 1] = y + local[n + 1]
    out[n + 2] = z - local[n] * sn + local[n + 2] * cs
  }
}
