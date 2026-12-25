import * as THREE from 'three'
import { J } from './scene/joints'
import { seatZ } from './scene/layout'
import type { PoseName } from './scene/poses'
import type { Person } from './scene/person'
import { phone } from './scene/props'

const palm = new THREE.Vector3()
const head = new THREE.Vector3()

export const SEAT_X = 1.13

/** One slipper on its own, centred, toe along +z. */
export function looseSlipper(owner: THREE.Object3D, name: string): THREE.Group {
  const out = new THREE.Group()
  const box = new THREE.Box3()
  owner.getObjectByName(name)?.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.geometry.computeBoundingBox()
    box.union(mesh.geometry.boundingBox!)
    const copy = new THREE.Mesh(mesh.geometry, mesh.material)
    copy.castShadow = true
    copy.receiveShadow = true
    out.add(copy)
  })
  const c = box.getCenter(new THREE.Vector3())
  for (const m of out.children) m.position.set(-c.x, -box.min.y, -c.z)
  return out
}

interface Spot {
  x: number
  z: number
  yaw: number
  pose: PoseName
  /** Where this passenger waits out the fight. */
  hide: readonly [number, number]
}

/** None of them stands between the player and anyone worth staring at. */
export const BYSTANDERS: Record<string, Spot> = {
  salaryman: { x: 0.63, z: -1.92, yaw: Math.PI / 2, pose: 'strap', hide: [0.5, -7.35] },
  'office-lady': { x: SEAT_X, z: seatZ(2, 6), yaw: -Math.PI / 2, pose: 'phone', hide: [-0.1, 7.35] },
  auntie: { x: SEAT_X, z: seatZ(2, 0), yaw: -Math.PI / 2, pose: 'doze', hide: [0.55, 7.55] },
  girl: { x: -SEAT_X, z: seatZ(2, 6), yaw: Math.PI / 2, pose: 'phone', hide: [-0.6, 6.9] },
  student: { x: -SEAT_X, z: seatZ(1, 5), yaw: Math.PI / 2, pose: 'phone', hide: [-0.3, -6.9] },
}

const RUN_SPEED = 3.7

/** Someone who only wanted to get home. Never a target: runs to the end of the car and ducks. */
export class Bystander {
  private fleeing = false
  private readonly phone: THREE.Object3D | null

  constructor(readonly person: Person, private readonly spot: Spot, scene: THREE.Object3D) {
    this.phone = spot.pose === 'phone' ? phone() : null
    if (this.phone) scene.add(this.phone)
  }

  get place() {
    return this.spot
  }

  sitDown() {
    const { person: p, spot } = this
    this.fleeing = false
    Object.assign(p, { x: spot.x, y: 0, z: spot.z, yaw: spot.yaw, pose: spot.pose, lookYaw: 0, lookPitch: 0 })
    p.setFace(spot.pose === 'doze' ? 'sleep' : 'idle')
    p.settle()
  }

  private carry() {
    const { phone: held, person: p } = this
    if (!held) return
    held.visible = !this.fleeing
    if (this.fleeing) return
    p.bones.palmAt('r', palm)
    p.jointAt(J.head, head)
    held.position.copy(palm).lerp(head, 0.05)
    held.up.set(0, 1, 0)
    held.lookAt(head)
  }

  glance(at: THREE.Vector3 | null) {
    if (this.spot.pose === 'doze' || this.fleeing) return
    const { person: p } = this
    p.lookYaw = at ? THREE.MathUtils.clamp(turnTo(p, at) - p.yaw, -1, 1) : 0
    p.setFace(at ? 'angry' : 'idle')
  }

  flee() {
    this.fleeing = true
    this.person.lookYaw = 0
    this.person.setFace('scared')
  }

  update(dt: number) {
    const { person: p, spot } = this
    if (this.fleeing) {
      const [hx, hz] = spot.hide
      const dz = hz - p.z
      const aisle = Math.abs(dz) > 1.2 ? 0.42 * Math.sign(p.x || 1) : hx
      const dx = aisle - p.x
      const left = Math.hypot(hx - p.x, dz)
      if (left > 0.12) {
        const l = Math.hypot(dx, dz) || 1
        const step = Math.min(left, RUN_SPEED * dt)
        p.x += (dx / l) * step
        p.z += (dz / l) * step
        p.pose = 'run'
        p.yaw = swing(p.yaw, Math.atan2(dx, dz), dt * 9)
      } else {
        p.pose = 'duck'
        p.yaw = swing(p.yaw, hz > 0 ? Math.PI : 0, dt * 6)
      }
    }
    p.update(dt)
    this.carry()
  }
}

/** The yaw that would make this person face a point. */
export function turnTo(p: Person, at: THREE.Vector3) {
  return p.yaw + wrap(Math.atan2(at.x - p.x, at.z - p.z) - p.yaw)
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

export function swing(from: number, to: number, k: number) {
  return from + wrap(to - from) * Math.min(1, k)
}
