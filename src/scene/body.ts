import { J, JOINTS, type Build, type Joint } from './joints'
import { CAR, PLATFORM, POLES, SEAT_BOXES, isWindow, nearestDoor } from './layout'

export type SurfaceHit = 'pole' | 'window' | 'wall' | 'floor' | 'seat' | 'ceiling'

export interface BodyEvent {
  type: SurfaceHit
  x: number
  y: number
  z: number
  speed: number
}

const H = 1 / 150
const GRAVITY = 11
const MAX_SPEED = 20
const ITERATIONS = 7

const RADIUS = [0.13, 0.15, 0.13, 0.115, 0.07, 0.07, 0.045, 0.045, 0.045, 0.045, 0.09, 0.09, 0.06, 0.06, 0.05, 0.05]
/** Spring pull toward the pose. The head and belly are looser so they wobble. */
const STIFFNESS = [520, 380, 480, 300, 520, 520, 330, 330, 300, 300, 560, 560, 620, 620, 700, 700]
const DAMPING = [22, 13, 20, 11, 22, 22, 15, 15, 14, 14, 24, 24, 26, 26, 28, 28]

interface Link {
  a: number
  b: number
  stiffness: number
  /** Loosened while he is folded round a pole. */
  brace: boolean
}

const link = (a: Joint, b: Joint, stiffness = 1, brace = false): Link => ({ a: J[a], b: J[b], stiffness, brace })

const LINKS: Link[] = [
  link('pelvis', 'belly'), link('belly', 'chest'), link('chest', 'head'),
  link('chest', 'shL'), link('chest', 'shR'), link('shL', 'shR'),
  link('pelvis', 'hipL'), link('pelvis', 'hipR'), link('hipL', 'hipR'),
  link('shL', 'elL'), link('elL', 'haL'), link('shR', 'elR'), link('elR', 'haR'),
  link('hipL', 'knL'), link('knL', 'foL'), link('hipR', 'knR'), link('knR', 'foR'),
  link('shL', 'head', 0.25), link('shR', 'head', 0.25),
  link('shL', 'belly', 0.4, true), link('shR', 'belly', 0.4, true),
  link('hipL', 'belly', 0.4, true), link('hipR', 'belly', 0.4, true),
  link('chest', 'pelvis', 0.3, true),
  link('head', 'belly', 0.2, true),
]

const LEGS = [
  { hip: J.hipL, knee: J.knL, out: 1 },
  { hip: J.hipR, knee: J.knR, out: -1 },
]

const TORSO = new Set<number>([J.pelvis, J.belly, J.chest, J.head])

type Stick =
  | { kind: 'pole'; x: number; z: number; y: number; dirX: number; dirZ: number; left: number }
  | { kind: 'window'; side: number; left: number }

/**
 * Sixteen joints joined by bones. With muscle at 1 they spring toward a pose;
 * at 0 they fall like a rag doll.
 */
export class Body {
  readonly p: Float32Array
  readonly v: Float32Array
  muscle = 1
  stick: Stick | null = null
  /** The doors on the platform side stand open for this one. */
  exit = false
  private readonly prev: Float32Array
  private readonly lastTarget: Float32Array
  private readonly targetV: Float32Array
  private readonly bounce = new Float32Array(JOINTS * 3)
  private readonly quiet: Record<SurfaceHit, number> = { pole: 0, window: 0, wall: 0, floor: 0, seat: 0, ceiling: 0 }
  private readonly lengths: number[]
  private left = 0

  constructor(build: Build, start: Float32Array = build) {
    this.lengths = LINKS.map((l) =>
      Math.hypot(...[0, 1, 2].map((k) => build[l.a * 3 + k] - build[l.b * 3 + k])),
    )
    this.p = new Float32Array(start)
    this.v = new Float32Array(start.length)
    this.prev = new Float32Array(start)
    this.lastTarget = new Float32Array(start)
    this.targetV = new Float32Array(start.length)
  }

  hit(joint: number, vx: number, vy: number, vz: number) {
    this.v[joint * 3] += vx
    this.v[joint * 3 + 1] += vy
    this.v[joint * 3 + 2] += vz
  }

  /** Turns the muscles off and throws the whole figure. */
  launch(vx: number, vy: number, vz: number) {
    this.muscle = 0
    this.stick = null
    this.quiet.pole = this.quiet.window = 0
    for (let i = 0; i < JOINTS; i++) {
      const lead = i === J.belly || i === J.pelvis ? 1.12 : i === J.head || i >= J.knL ? 0.85 : 1
      this.v[i * 3] = vx * lead
      this.v[i * 3 + 1] = vy * lead
      this.v[i * 3 + 2] = vz * lead
    }
  }

  place(target: Float32Array) {
    this.p.set(target)
    this.prev.set(target)
    this.lastTarget.set(target)
    this.v.fill(0)
    this.muscle = 1
    this.stick = null
    this.exit = false
  }

  /** Carried along the car with whatever they are standing or lying on. */
  drift(dz: number) {
    for (const list of [this.p, this.prev, this.lastTarget]) for (let n = 2; n < list.length; n += 3) list[n] += dz
  }

  settled(): boolean {
    if (this.stick) return false
    let speed = 0
    for (let i = 0; i < 4; i++) speed += Math.hypot(this.v[i * 3], this.v[i * 3 + 1], this.v[i * 3 + 2])
    return speed / 4 < 0.5
  }

  step(dt: number, target: Float32Array): BodyEvent[] {
    const events: BodyEvent[] = []
    if (dt <= 0) return events
    for (let i = 0; i < target.length; i++) {
      this.targetV[i] = Math.max(-8, Math.min(8, (target[i] - this.lastTarget[i]) / dt))
      this.lastTarget[i] = target[i]
    }
    this.left = Math.min(this.left + dt, 0.1)
    while (this.left >= H) {
      this.left -= H
      this.substep(target, events)
    }
    return events
  }

  private substep(target: Float32Array, events: BodyEvent[]) {
    const { p, v, prev, muscle: m } = this
    for (const k in this.quiet) this.quiet[k as SurfaceHit] -= H
    this.bounce.fill(0)
    const drag = 1 - (1 - m) * 0.25 * H
    for (let i = 0; i < JOINTS; i++) {
      const pull = STIFFNESS[i] * m * m
      const damp = DAMPING[i] * m
      for (let k = 0; k < 3; k++) {
        const n = i * 3 + k
        let vel = v[n]
        vel += ((target[n] - p[n]) * pull - (vel - this.targetV[n]) * damp) * H
        if (k === 1) vel -= GRAVITY * (1 - m) * H
        v[n] = vel * drag
      }
      const speed = Math.hypot(v[i * 3], v[i * 3 + 1], v[i * 3 + 2])
      if (speed > MAX_SPEED) for (let k = 0; k < 3; k++) v[i * 3 + k] *= MAX_SPEED / speed
    }
    if (this.stick) this.holdStick()
    for (let n = 0; n < p.length; n++) {
      prev[n] = p[n]
      p[n] += v[n] * H
    }
    if (!this.stick && m < 0.1 && !this.exit) this.catchPole(events)
    const folded = this.stick?.kind === 'pole'
    for (let it = 0; it < ITERATIONS; it++) {
      for (let i = 0; i < LINKS.length; i++) if (!(folded && LINKS[i].brace)) this.solve(LINKS[i], this.lengths[i])
      if (m < 0.5) for (const leg of LEGS) this.limitHip(leg)
      if (this.stick?.kind === 'pole') this.pin(this.stick)
      this.collide(it === ITERATIONS - 1 ? events : null)
    }
    for (let n = 0; n < p.length; n++) v[n] = (p[n] - prev[n]) / H + this.bounce[n]
  }

  /** Keeps a thigh where a hip can really put it: not far behind him, across him, or up through his ribs. */
  private limitHip({ hip, knee, out }: (typeof LEGS)[number]) {
    const { p } = this
    const at = (j: number, k: number) => p[j * 3 + k]
    const up = [0, 1, 2].map((k) => at(J.belly, k) - at(J.pelvis, k))
    const side = [0, 1, 2].map((k) => at(J.hipL, k) - at(J.hipR, k))
    const front = [side[1] * up[2] - side[2] * up[1], side[2] * up[0] - side[0] * up[2], side[0] * up[1] - side[1] * up[0]]
    const thigh = [0, 1, 2].map((k) => at(knee, k) - at(hip, k))
    const length = Math.hypot(thigh[0], thigh[1], thigh[2]) || 1e-6
    const keep = (axis: number[], sign: number, least: number) => {
      const l = (Math.hypot(axis[0], axis[1], axis[2]) || 1e-6) * sign
      const reach = (thigh[0] * axis[0] + thigh[1] * axis[1] + thigh[2] * axis[2]) / l
      const short = least * length - reach
      if (short <= 0) return
      for (let k = 0; k < 3; k++) {
        const move = (axis[k] / l) * short * 0.5
        p[knee * 3 + k] += move
        p[hip * 3 + k] -= move * 0.3
      }
    }
    keep(front, 1, -0.3)
    keep(side, out, -0.25)
    keep(side, -out, -0.75)
    keep(up, -1, -0.45)
  }

  private solve(b: Link, length: number) {
    const { p } = this
    const a = b.a * 3
    const c = b.b * 3
    const dx = p[c] - p[a]
    const dy = p[c + 1] - p[a + 1]
    const dz = p[c + 2] - p[a + 2]
    const d = Math.hypot(dx, dy, dz) || 1e-6
    const f = ((d - length) / d) * 0.5 * b.stiffness
    p[a] += dx * f
    p[a + 1] += dy * f
    p[a + 2] += dz * f
    p[c] -= dx * f
    p[c + 1] -= dy * f
    p[c + 2] -= dz * f
  }

  private catchPole(events: BodyEvent[]) {
    const { p, v } = this
    const n = J.belly * 3
    const speed = Math.hypot(v[n], v[n + 2])
    if (speed < 3.2 || this.quiet.pole > 0) return
    for (const pole of POLES) {
      const dx = p[n] - pole.x
      const dz = p[n + 2] - pole.z
      if (Math.hypot(dx, dz) > CAR.poleRadius + RADIUS[J.belly] + 0.03) continue
      if (dx * v[n] + dz * v[n + 2] >= 0) continue
      const keep = CAR.poleRadius + 0.13
      this.stick = {
        kind: 'pole',
        x: pole.x - (v[n] / speed) * keep,
        z: pole.z - (v[n + 2] / speed) * keep,
        y: Math.max(0.45, p[n + 1]),
        dirX: v[n] / speed,
        dirZ: v[n + 2] / speed,
        left: 0.8,
      }
      this.emit(events, 'pole', J.belly, speed)
      this.quiet.pole = 0.9
      return
    }
  }

  private holdStick() {
    const s = this.stick!
    s.left -= H
    if (s.left <= 0) {
      this.stick = null
      return
    }
    const { v, p } = this
    if (s.kind === 'pole') {
      s.y = Math.max(0.3, s.y - 0.35 * H)
      // Momentum keeps wrapping him round the pole instead of springing him straight.
      for (let i = 0; i < JOINTS; i++) {
        v[i * 3] = v[i * 3] * 0.985 + s.dirX * 34 * H
        v[i * 3 + 2] = v[i * 3 + 2] * 0.985 + s.dirZ * 34 * H
      }
      return
    }
    for (let i = 0; i < JOINTS; i++) {
      const gap = s.side * (CAR.halfWidth - RADIUS[i] * 0.5) - p[i * 3]
      v[i * 3] = gap * 14
      v[i * 3 + 1] += (-0.55 - v[i * 3 + 1]) * 0.16
      v[i * 3 + 2] *= 0.94
    }
  }

  private pin(s: Extract<Stick, { kind: 'pole' }>) {
    const n = J.belly * 3
    this.p[n] = s.x
    this.p[n + 1] = s.y
    this.p[n + 2] = s.z
  }

  private emit(events: BodyEvent[], type: SurfaceHit, joint: number, speed: number) {
    if (this.quiet[type] > 0) return
    this.quiet[type] = 0.22
    const n = joint * 3
    events.push({ type, x: this.p[n], y: this.p[n + 1], z: this.p[n + 2], speed })
  }

  private collide(events: BodyEvent[] | null) {
    const { p } = this
    const limp = this.muscle < 0.5
    const squash = this.stick?.kind === 'window' ? 0.5 : 1
    for (let i = 0; i < JOINTS; i++) {
      const n = i * 3
      const r = RADIUS[i]
      this.plane(i, 1, 1, r * (limp ? 0.8 : 0.3), 'floor', events)
      const wallX = CAR.halfWidth - r * squash
      this.plane(i, 0, 1, -wallX, 'wall', events)
      if (this.exit && this.leave(i, r, events)) continue
      this.plane(i, 1, -1, -(CAR.height - r), 'ceiling', events)
      this.plane(i, 0, -1, -wallX, 'wall', events)
      this.plane(i, 2, 1, -(CAR.halfLength - r), 'wall', events)
      this.plane(i, 2, -1, -(CAR.halfLength - r), 'wall', events)
      if (!limp) continue
      this.hitSeats(i, r * 0.7, events)
      for (const pole of POLES) {
        const dx = p[n] - pole.x
        const dz = p[n + 2] - pole.z
        const d = Math.hypot(dx, dz)
        const min = CAR.poleRadius + r * 0.6
        if (d >= min || d === 0) continue
        p[n] += (dx / d) * (min - d)
        p[n + 2] += (dz / d) * (min - d)
      }
    }
  }

  /** Lets a joint through an open doorway and no other way. Returns whether it has left the car. */
  private leave(i: number, r: number, events: BodyEvent[] | null): boolean {
    const { p, prev } = this
    const n = i * 3
    const outer = CAR.halfWidth + CAR.wall + r
    if (prev[n] >= outer) {
      this.plane(i, 0, 1, outer, 'wall', null)
      this.plane(i, 0, -1, -(PLATFORM.back - r), 'wall', events)
      this.plane(i, 1, -1, -(PLATFORM.height - r), 'ceiling', events)
      return true
    }
    if (p[n] <= CAR.halfWidth - r) return false
    const door = nearestDoor(p[n + 2])
    const span = CAR.doorHalf - r * 0.6
    if (prev[n] <= CAR.halfWidth - r && Math.abs(p[n + 2] - door) > span) return false
    p[n + 2] = Math.min(door + span, Math.max(door - span, p[n + 2]))
    p[n + 1] = Math.min(p[n + 1], CAR.doorHeight - r * 0.6)
    return true
  }

  /** Keeps sign * p[axis] at or above limit. */
  private plane(i: number, axis: number, sign: number, limit: number, type: SurfaceHit, events: BodyEvent[] | null) {
    const n = i * 3 + axis
    const depth = limit - sign * this.p[n]
    if (depth <= 0) return
    this.p[n] += sign * depth
    if (!events || this.muscle > 0.5) return
    this.land(i, axis, sign, type, events)
  }

  private land(i: number, axis: number, sign: number, surface: SurfaceHit, events: BodyEvent[]) {
    const n = i * 3 + axis
    const incoming = -this.v[n] * sign
    const type = surface === 'wall' && axis === 0 && !this.exit && isWindow(this.p[i * 3 + 1], this.p[i * 3 + 2]) ? 'window' : surface
    if (incoming > 1.4) {
      this.bounce[n] = sign * incoming * (type === 'floor' ? 0.32 : 0.4)
      if (TORSO.has(i)) this.emit(events, type, i, incoming)
      if (type === 'window' && !this.stick && TORSO.has(i) && incoming > 3.4) {
        this.stick = { kind: 'window', side: -sign, left: 1.15 }
      }
    }
    if (surface !== 'floor' && surface !== 'seat') return
    for (let k = 0; k < 3; k += 2) this.p[i * 3 + k] += (this.prev[i * 3 + k] - this.p[i * 3 + k]) * 0.07
  }

  private hitSeats(i: number, r: number, events: BodyEvent[] | null) {
    const { p } = this
    const n = i * 3
    for (const { min, max } of SEAT_BOXES) {
      if (p[n + 1] > max[1] + r || p[n + 2] < min[2] - r || p[n + 2] > max[2] + r) continue
      if (p[n] < min[0] - r || p[n] > max[0] + r) continue
      const up = max[1] + r - p[n + 1]
      const side = min[0] < 0 ? max[0] + r - p[n] : p[n] - (min[0] - r)
      if (up <= side) {
        p[n + 1] += up
        if (events) this.land(i, 1, 1, 'seat', events)
      } else {
        const sign = min[0] < 0 ? 1 : -1
        p[n] += sign * side
        if (events) this.land(i, 0, sign, 'seat', events)
      }
    }
  }
}
