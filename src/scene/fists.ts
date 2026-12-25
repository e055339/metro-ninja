import * as THREE from 'three'

export type Swing = 'hookR' | 'hookL' | 'body' | 'upper' | 'pound' | 'slapR' | 'slapL' | 'kick'

type Limb = 'left' | 'right' | 'leg'
type P3 = readonly [number, number, number]

/** Where a fist or sole is in camera space, the joint its limb comes from, and the turn about its own length. */
interface Hold {
  at: P3
  from: P3
  roll: number
}

interface Track {
  limb: Limb
  windUp: Hold
  contact: Hold
  follow: Hold
  /** Seconds to land, and seconds to come back. */
  out: number
  back: number
}

const SHOULDER_R: P3 = [0.34, -0.62, 0]
const HIP: P3 = [0.13, -0.86, 0.3]
const hold = (at: P3, from: P3, roll: number): Hold => ({ at, from, roll })

const TRACKS: Record<Swing, Track> = {
  hookR: {
    limb: 'right', out: 0.075, back: 0.2,
    windUp: hold([0.48, -0.16, -0.36], [0.52, -0.4, 0.2], -0.5),
    contact: hold([0.05, -0.05, -0.88], [0.56, -0.52, -0.1], 0.1),
    follow: hold([-0.2, -0.13, -0.7], [0.48, -0.6, -0.05], 0.35),
  },
  hookL: {
    limb: 'left', out: 0.075, back: 0.2,
    windUp: hold([-0.48, -0.16, -0.36], [-0.52, -0.4, 0.2], 0.5),
    contact: hold([-0.05, -0.05, -0.88], [-0.56, -0.52, -0.1], -0.1),
    follow: hold([0.2, -0.13, -0.7], [-0.48, -0.6, -0.05], -0.35),
  },
  body: {
    limb: 'right', out: 0.075, back: 0.2,
    windUp: hold([0.32, -0.42, -0.26], [0.36, -0.6, 0.3], -1.4),
    contact: hold([0.05, -0.38, -0.95], SHOULDER_R, -0.3),
    follow: hold([0.08, -0.38, -0.82], SHOULDER_R, -0.2),
  },
  upper: {
    limb: 'left', out: 0.09, back: 0.28,
    windUp: hold([-0.22, -0.7, -0.42], [-0.3, -0.6, 0.2], 2.4),
    contact: hold([-0.03, -0.12, -0.8], [-0.16, -0.95, -0.34], 2.7),
    follow: hold([0.02, 0.26, -0.6], [-0.08, -0.7, -0.34], 2.8),
  },
  pound: {
    limb: 'right', out: 0.085, back: 0.2,
    windUp: hold([0.26, 0.24, -0.42], [0.4, -0.5, 0], -1.3),
    contact: hold([0.05, -0.18, -0.9], [0.4, -0.5, 0], -1.1),
    follow: hold([0.05, -0.34, -0.8], [0.4, -0.7, 0], -1),
  },
  slapR: {
    limb: 'right', out: 0.08, back: 0.2,
    windUp: hold([0.58, 0.04, -0.4], [0.5, -0.5, 0.1], -0.7),
    contact: hold([0.16, -0.04, -0.74], [0.5, -0.4, 0], 0),
    follow: hold([-0.4, -0.12, -0.56], [0.4, -0.45, 0.05], 0.5),
  },
  slapL: {
    limb: 'right', out: 0.08, back: 0.2,
    windUp: hold([-0.42, 0.02, -0.5], [0.4, -0.5, 0], 2.3),
    contact: hold([-0.08, -0.03, -0.74], [0.44, -0.45, 0], 2.9),
    follow: hold([0.52, -0.06, -0.52], [0.5, -0.5, 0.05], 3.4),
  },
  kick: {
    limb: 'leg', out: 0.1, back: 0.32,
    windUp: hold([0.16, -0.9, -0.3], [0.13, -0.7, 0.4], 0),
    contact: hold([0.04, -0.26, -1.02], HIP, 0),
    follow: hold([0.04, -0.32, -0.95], HIP, 0),
  },
}

const REST: Record<Limb, Hold> = {
  left: hold([-0.2, -0.27, -0.5], [-0.3, -0.78, -0.14], 0.75),
  right: hold([0.2, -0.27, -0.5], [0.3, -0.78, -0.14], -0.75),
  leg: hold([0.16, -1.4, -0.2], HIP, 0),
}

/** The model's arm ends at the shoulder; the sleeve is drawn out so that end never comes into view. */
const SLEEVE_FROM = 0.16
const SLEEVE_STRETCH = 1.9

/** The player's own arms and leg, hung on the camera. */
export class Fists {
  readonly group = new THREE.Group()
  private readonly limbs: Record<Limb, THREE.Group>
  private readonly slipper = new THREE.Group()
  private active: { track: Track; time: number }[] = []
  private raised = 0
  private raisedGoal = 0
  private time = 0

  constructor(model: THREE.Object3D, slipper: THREE.Object3D) {
    const parts = { arm: [] as THREE.Mesh[], leg: [] as THREE.Mesh[] }
    model.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh) return
      const mesh = o as THREE.Mesh
      mesh.castShadow = mesh.receiveShadow = false
      mesh.frustumCulled = false
      parts[mesh.name.startsWith('arm') ? 'arm' : 'leg'].push(mesh)
    })
    for (const { geometry } of parts.arm) {
      const p = geometry.attributes.position
      for (let i = 0; i < p.count; i++) {
        const z = p.getZ(i)
        if (z <= SLEEVE_FROM) continue
        const slim = 1 - Math.min(1, (z - SLEEVE_FROM) / 0.3) * 0.3
        p.setXYZ(i, p.getX(i) * slim, p.getY(i) * slim, SLEEVE_FROM + (z - SLEEVE_FROM) * SLEEVE_STRETCH)
      }
    }
    const make = (meshes: THREE.Mesh[], mirrored: boolean) => {
      const limb = new THREE.Group()
      const flip = new THREE.Group()
      flip.scale.x = mirrored ? -1 : 1
      flip.add(...meshes.map((m) => m.clone()))
      limb.add(flip)
      this.group.add(limb)
      return limb
    }
    this.limbs = { left: make(parts.arm, true), right: make(parts.arm, false), leg: make(parts.leg, false) }

    // Held by the heel: toe forward and a little up, sole turned to the side it slaps with.
    const toe = new THREE.Vector3(0, 0.34, -0.94)
    const top = new THREE.Vector3(1, 0, 0)
    this.slipper.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(top.clone().cross(toe), top, toe))
    this.slipper.position.set(-0.012, 0.03, -0.075)
    this.slipper.add(slipper)
    this.slipper.visible = false
    this.limbs.right.add(this.slipper)
    this.group.visible = false
  }

  /** A copy of the left arm on its own, knuckles at the origin and the elbow along +z. */
  spareArm() {
    const arm = this.limbs.left.children[0].clone()
    const out = new THREE.Group()
    out.add(arm)
    return out
  }

  raise(on: boolean) {
    this.raisedGoal = on ? 1 : 0
    if (!on) this.active = []
  }

  /** Puts everything away at once, for leaving a fight half way. */
  hide() {
    this.raise(false)
    this.raised = 0
    this.group.visible = false
    this.holdSlipper(false)
  }

  holdSlipper(on: boolean) {
    this.slipper.visible = on
  }

  swing(kind: Swing) {
    const track = TRACKS[kind]
    this.active = this.active.filter((a) => a.track.limb !== track.limb)
    this.active.push({ track, time: 0 })
  }

  update(dt: number, walk: number) {
    this.time += dt
    this.raised += (this.raisedGoal - this.raised) * Math.min(1, dt * 9)
    this.group.visible = this.raised > 0.02
    if (!this.group.visible) return
    for (const key of ['left', 'right', 'leg'] as const) {
      const limb = this.limbs[key]
      blend(limb, REST[key], REST[key], 0)
      const beat = Math.sin(this.time * 7 + (key === 'left' ? 1.4 : 0)) * 0.008
      const step = Math.sin(this.time * 13 + (key === 'left' ? Math.PI : 0)) * 0.025 * walk
      limb.position.y += beat + step - (1 - this.raised) * 0.6
      limb.visible = key !== 'leg'
    }
    for (const a of this.active) {
      a.time += dt
      const { limb: key, windUp, contact, follow, out, back } = a.track
      const limb = this.limbs[key]
      limb.visible = true
      if (a.time < out) {
        const t = a.time / out
        blend(limb, windUp, contact, t * t * (1.6 - 0.6 * t))
        continue
      }
      const t = Math.min(1, (a.time - out) / back)
      if (t < 0.4) blend(limb, contact, follow, Math.sqrt(t / 0.4))
      else blend(limb, follow, REST[key], THREE.MathUtils.smoothstep((t - 0.4) / 0.6, 0, 1))
    }
    this.active = this.active.filter((a) => a.time < a.track.out + a.track.back)
  }
}

const end = new THREE.Vector3()
const x = new THREE.Vector3()
const y = new THREE.Vector3()
const z = new THREE.Vector3()
const basis = new THREE.Matrix4()

function blend(o: THREE.Object3D, a: Hold, b: Hold, t: number) {
  o.position.set(...a.at).lerp(end.set(...b.at), t)
  z.set(...a.from).lerp(end.set(...b.from), t).sub(o.position).normalize()
  x.set(0, 1, 0).cross(z).normalize()
  y.copy(z).cross(x)
  o.quaternion.setFromRotationMatrix(basis.makeBasis(x, y, z))
  o.rotateZ(a.roll + (b.roll - a.roll) * t)
}

/** Seconds from starting a swing to the moment it lands. */
export const contactTime = (kind: Swing) => TRACKS[kind].out
