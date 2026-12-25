import * as THREE from 'three'
import { Body, type BodyEvent } from './body'
import { Face, type Expression } from './face'
import { J, JOINTS } from './joints'
import { type PoseName, mirrorPose, placePose, writePose } from './poses'
import { Skeleton } from './skeleton'

const euler = new THREE.Euler()

/** How tightly the hands close in each pose; the rest hang half open. */
const GRIP: Partial<Record<PoseName, number>> = {
  brace: 1, taunt: 0.6, strap: 1.05, phone: 0.75, run: 0.8, beg: 0.05, cower: 0.15,
  watch: 0.6, text: 0.7, call: 0.7, bag: 0.6, eat: 0.75, straps: 1, lean: 0.7, crossed: 0.7, spread: 0.2,
  shove: 0.1, mock: 0.05,
}
const ROLL: Partial<Record<PoseName, number>> = { sit: 1.45, doze: 0.9, feetUp: 0.7, spread: 1.45 }

/** Spring-loaded head turn, so punches whip it round and it wobbles back. */
class Swivel {
  value = 0
  speed = 0
  update(dt: number, goal: number) {
    this.speed += ((goal - this.value) * 260 - this.speed * 12) * dt
    this.value = THREE.MathUtils.clamp(this.value + this.speed * dt, -1.25, 1.25)
  }
}

export class Person {
  readonly body: Body
  readonly bones: Skeleton
  readonly face: Face
  x = 0
  y = 0
  z = 0
  yaw = 0
  pose: PoseName = 'stand'
  /** Swaps left and right, for sitting on somebody's other side. */
  mirrored = false
  lookYaw = 0
  lookPitch = 0
  /** Seconds left lying about before he climbs back up; null while standing. */
  limpFor: number | null = null
  private readonly local = new Float32Array(JOINTS * 3)
  private readonly target = new Float32Array(JOINTS * 3)
  private readonly cloth: THREE.MeshStandardMaterial[] = []
  /** Room for every limb at full stretch, so people out of view are not drawn. */
  private readonly reach = new THREE.Sphere(new THREE.Vector3(), 1.3)
  private readonly turn = { yaw: new Swivel(), pitch: new Swivel(), roll: new Swivel() }
  /** Runs the idle motion in every pose. */
  time = Math.random() * 10
  private steady: Expression = 'idle'
  private flash = 0

  constructor(readonly group: THREE.Group) {
    this.bones = new Skeleton(group)
    this.face = new Face(group)
    this.body = new Body(this.bones.build)
    group.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) o.boundingSphere = this.reach
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined
      if (m && /suit/.test(m.name) && !this.cloth.includes(m)) this.cloth.push(m)
    })
    this.settle()
  }

  /** A slightly different wash of the same clothes. */
  dye(r: number, g: number, b: number) {
    for (const m of this.cloth) m.color.setRGB(r, g, b)
  }

  get limp() {
    return this.limpFor !== null
  }

  jointAt(j: number, out: THREE.Vector3) {
    return out.fromArray(this.body.p, j * 3)
  }

  /** Jumps straight to the current pose and place, with no spring-in. */
  settle() {
    this.compose()
    this.body.place(this.target)
    this.limpFor = null
    this.bones.grip = GRIP[this.pose] ?? 0.3
    this.bones.roll = ROLL[this.pose] ?? 0
    this.draw(0)
  }

  setFace(e: Expression) {
    this.steady = e
    if (this.flash <= 0) this.face.set(e)
  }

  flashFace(e: Expression, seconds: number) {
    this.flash = seconds
    this.face.set(e)
  }

  whip(yaw: number, pitch: number, roll: number) {
    this.turn.yaw.speed += yaw
    this.turn.pitch.speed += pitch
    this.turn.roll.speed += roll
  }

  /** Moves with the platform under them. */
  drift(dz: number) {
    this.z += dz
    this.body.drift(dz)
  }

  /** seconds is how long he stays down once thrown. */
  throw(vx: number, vy: number, vz: number, seconds: number) {
    this.body.launch(vx, vy, vz)
    this.limpFor = seconds
  }

  update(dt: number): BodyEvent[] {
    this.time += dt
    if (this.flash > 0) {
      this.flash -= dt
      if (this.flash <= 0) this.face.set(this.steady)
    }
    if (this.limpFor !== null) {
      this.x = this.body.p[J.pelvis * 3]
      this.z = this.body.p[J.pelvis * 3 + 2]
      if (!this.body.stick) this.limpFor -= dt
      if (this.limpFor <= 0) {
        this.limpFor = null
        if (!this.body.exit) this.x = THREE.MathUtils.clamp(this.x, -0.72, 0.72)
      }
    } else if (this.body.muscle < 1) {
      this.body.muscle = Math.min(1, Math.max(0.12, this.body.muscle) + dt * 1.9)
    }
    this.compose()
    const events = this.body.step(dt, this.target)
    this.draw(dt)
    return events
  }

  private compose() {
    writePose(this.pose, this.time, this.bones.build, this.local)
    if (this.mirrored) mirrorPose(this.local)
    placePose(this.local, this.target, this.x, this.y, this.z, this.yaw)
  }

  private draw(dt: number) {
    const awake = this.body.muscle
    this.turn.yaw.update(dt, this.lookYaw * awake)
    this.turn.pitch.update(dt, this.lookPitch * awake)
    this.turn.roll.update(dt, 0)
    euler.set(this.turn.pitch.value, this.turn.yaw.value, this.turn.roll.value, 'YXZ')
    this.bones.headTurn.setFromEuler(euler)
    this.bones.grip += ((GRIP[this.pose] ?? 0.3) - this.bones.grip) * Math.min(1, dt * 12)
    this.bones.roll += ((ROLL[this.pose] ?? 0) * awake - this.bones.roll) * Math.min(1, dt * 12)
    this.bones.update(this.body.p, awake)
    this.jointAt(J.belly, this.reach.center)
    this.face.update(dt)
  }
}
