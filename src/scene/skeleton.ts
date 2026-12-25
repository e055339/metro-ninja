import * as THREE from 'three'
import { J, JOINTS, type Build, type Joint } from './joints'

const V = THREE.Vector3
const Q = THREE.Quaternion
type Vec = THREE.Vector3
type Quat = THREE.Quaternion

const m4 = new THREE.Matrix4()
const ex = new V()
const ey = new V()
const ez = new V()

/** Rotation whose y runs along `along` and whose x is as near `across` as it can be. */
function frame(along: Vec, across: Vec, out: Quat): Quat {
  ey.copy(along).normalize()
  ez.crossVectors(across, ey)
  if (ez.lengthSq() < 1e-8) ez.set(0, 0, 1)
  ez.normalize()
  ex.crossVectors(ey, ez)
  return out.setFromRotationMatrix(m4.makeBasis(ex, ey, ez))
}

interface Bone {
  node: THREE.Object3D
  /** Orientation as modelled, in the figure's space. */
  rest: Quat
  restLocal: Quat
  parent: Bone | null
  /** Turn away from rest this frame, in the figure's space. */
  now: Quat
}

interface Limb {
  root: number
  mid: number
  end: number
  upper: Bone
  lower: Bone
  tip: Bone
  hinge: Vec
  upper0: Quat
  lower0: Quat
  /** Which part of the trunk the limb hangs from. */
  trunk: Bone
  leg: boolean
}

interface Finger {
  bone: Bone
  axis: Vec
  reach: number
}

const SIDES = ['L', 'R'] as const

/** Turns the bones of a model so they line up with sixteen moving joints. */
export class Skeleton {
  readonly build: Build = new Float32Array(JOINTS * 3)
  private readonly bones = new Map<string, Bone>()
  private readonly order: Bone[] = []
  private readonly limbs: Limb[]
  private readonly fingers: Finger[] = []
  private readonly palms: Record<'l' | 'r', { hand: THREE.Object3D; at: Vec }>
  private readonly hips0 = new Q()
  private readonly chest0 = new Q()
  private readonly head0 = new Q()
  private readonly pelvisRest = new V()
  private readonly a = new V()
  private readonly b = new V()
  private readonly c = new V()
  private readonly q = new Q()
  private readonly q2 = new Q()
  /** Added on top of the head's own direction: glances and whiplash. */
  readonly headTurn = new Q()
  /** 0 open hands, 1 fists. */
  grip = 0.25
  /** Radians the forearms roll to turn the palms down. */
  roll = 0

  constructor(root: THREE.Object3D) {
    root.updateMatrixWorld(true)
    const visit = (node: THREE.Object3D, parent: Bone | null) => {
      let here = parent
      if ((node as THREE.Bone).isBone) {
        here = { node, rest: node.getWorldQuaternion(new Q()), restLocal: node.quaternion.clone(), parent, now: new Q() }
        this.bones.set(node.name, here)
        this.order.push(here)
      }
      for (const child of node.children) visit(child, here)
    }
    visit(root, null)

    const at = (name: string) => this.bone(name).node.getWorldPosition(new V())
    const put = (j: Joint, p: Vec) => p.toArray(this.build, J[j] * 3)
    put('pelvis', at('pelvis'))
    put('belly', at('spine_02'))
    const shoulders = at('upperarm_l').add(at('upperarm_r')).multiplyScalar(0.5)
    put('chest', shoulders)
    put('head', at('head').add(new V(0, 0.09, 0.005)))
    for (const S of SIDES) {
      const l = S.toLowerCase()
      put(`sh${S}`, at(`upperarm_${l}`))
      put(`el${S}`, at(`lowerarm_${l}`))
      put(`ha${S}`, at(`hand_${l}`))
      put(`hip${S}`, at(`thigh_${l}`))
      put(`kn${S}`, at(`calf_${l}`))
      put(`fo${S}`, at(`foot_${l}`))
    }
    this.pelvisRest.copy(at('pelvis'))
    this.trunkFrames(this.build, this.hips0, this.chest0, this.head0)

    this.limbs = SIDES.flatMap((S): Limb[] => {
      const l = S.toLowerCase()
      const arm = this.limb(J[`sh${S}`], J[`el${S}`], J[`ha${S}`], `upperarm_${l}`, `lowerarm_${l}`, `hand_${l}`, 'spine_03', false)
      const leg = this.limb(J[`hip${S}`], J[`kn${S}`], J[`fo${S}`], `thigh_${l}`, `calf_${l}`, `foot_${l}`, 'pelvis', true)
      this.addFingers(l)
      return [arm, leg]
    })
    this.palms = { l: this.palmOf('l'), r: this.palmOf('r') }
  }

  private bone(name: string): Bone {
    const b = this.bones.get(name)
    if (!b) throw new Error(`model has no bone called ${name}`)
    return b
  }

  private limb(root: number, mid: number, end: number, upper: string, lower: string, tip: string, trunk: string, leg: boolean): Limb {
    const u = this.span(this.build, root, mid, new V())
    const w = this.span(this.build, mid, end, new V())
    const hinge = leg ? new V(1, 0, 0) : new V().crossVectors(u, w).normalize()
    return {
      root, mid, end, leg, hinge,
      upper: this.bone(upper), lower: this.bone(lower), tip: this.bone(tip), trunk: this.bone(trunk),
      upper0: frame(u, hinge, new Q()).invert(),
      lower0: frame(w, hinge, new Q()).invert(),
    }
  }

  private addFingers(l: string) {
    const p = (name: string) => this.bone(name).node.getWorldPosition(new V())
    const along = p(`middle_01_${l}`).sub(p(`hand_${l}`)).normalize()
    const across = p(`index_01_${l}`).sub(p(`pinky_01_${l}`)).normalize()
    const palm = new V().crossVectors(along, across).normalize()
    if (palm.dot(p(`thumb_03_${l}`).sub(p(`thumb_01_${l}`))) < 0) palm.negate()
    const axis = new V().crossVectors(along, palm).normalize()
    for (const f of ['index', 'middle', 'ring', 'pinky'])
      for (const n of [1, 2, 3]) this.fingers.push({ bone: this.bone(`${f}_0${n}_${l}`), axis, reach: n === 1 ? 1.25 : 1.45 })
    for (const n of [2, 3]) this.fingers.push({ bone: this.bone(`thumb_0${n}_${l}`), axis, reach: 0.7 })
  }

  /** The hollow of the hand, remembered in the hand bone's own space. */
  private palmOf(l: string) {
    const p = (name: string) => this.bone(name).node.getWorldPosition(new V())
    const wrist = p(`hand_${l}`)
    const along = p(`middle_01_${l}`).sub(wrist)
    const across = p(`index_01_${l}`).sub(p(`pinky_01_${l}`))
    const palm = new V().crossVectors(along, across).normalize()
    if (palm.dot(p(`thumb_03_${l}`).sub(p(`thumb_01_${l}`))) < 0) palm.negate()
    const hand = this.bone(`hand_${l}`).node
    return { hand, at: hand.worldToLocal(wrist.addScaledVector(along, 0.95).addScaledVector(palm, 0.028)) }
  }

  /** Where something held in that hand sits right now. */
  palmAt(side: 'l' | 'r', out: Vec) {
    const { hand, at } = this.palms[side]
    hand.updateWorldMatrix(true, false)
    return hand.localToWorld(out.copy(at))
  }

  private span(p: Float32Array, from: number, to: number, out: Vec) {
    return out.set(p[to * 3] - p[from * 3], p[to * 3 + 1] - p[from * 3 + 1], p[to * 3 + 2] - p[from * 3 + 2])
  }

  private trunkFrames(p: Float32Array, hips: Quat, chest: Quat, head: Quat) {
    frame(this.span(p, J.pelvis, J.belly, this.a), this.span(p, J.hipR, J.hipL, this.b), hips)
    this.span(p, J.shR, J.shL, this.b)
    frame(this.span(p, J.belly, J.chest, this.a), this.b, chest)
    frame(this.span(p, J.chest, J.head, this.a), this.b, head)
  }

  /** muscle 1 keeps soles flat on the floor; 0 lets the ankles hang. */
  update(p: Float32Array, muscle: number) {
    const { q, q2, a, b, c } = this
    const get = (n: string) => this.bone(n)
    const pelvis = get('pelvis')
    const chest = get('spine_03')
    const head = get('head')
    this.trunkFrames(p, pelvis.now, chest.now, head.now)
    // The rest frames are only inverted here, so the build above stays readable.
    pelvis.now.multiply(q.copy(this.hips0).invert())
    chest.now.multiply(q.copy(this.chest0).invert())
    head.now.multiply(q.copy(this.head0).invert())
    get('Root').now.identity()
    get('spine_01').now.slerpQuaternions(pelvis.now, chest.now, 0.4)
    get('spine_02').now.slerpQuaternions(pelvis.now, chest.now, 0.8)
    get('neck_01').now.slerpQuaternions(chest.now, head.now, 0.6)
    head.now.multiply(this.headTurn)
    get('neck_01').now.multiply(q.identity().slerp(this.headTurn, 0.35))

    for (const l of this.limbs) {
      this.span(p, l.root, l.mid, a)
      this.span(p, l.mid, l.end, b)
      const carried = c.copy(l.hinge).applyQuaternion(l.trunk.now)
      // A nearly straight limb has no bend to read, and a backward bend would spin it round.
      const bend = new V().crossVectors(l.leg ? b : a, l.leg ? a : b).divideScalar(a.length() * b.length())
      if (l.leg) bend.negate()
      const sure = THREE.MathUtils.smoothstep(bend.dot(carried), 0.02, 0.25)
      const loose = l.leg ? sure * 0.9 : Math.max(sure, THREE.MathUtils.smoothstep(bend.length(), 0.2, 0.6))
      const hinge = bend.normalize().lerp(carried, 1 - loose)
      frame(a, hinge, l.upper.now).multiply(l.upper0)
      frame(b, hinge, l.lower.now).multiply(l.lower0)
      if (l.leg) {
        l.tip.now.copy(l.lower.now)
        const down = THREE.MathUtils.smoothstep(-b.y / b.length(), 0.35, 0.8)
        const low = 1 - THREE.MathUtils.smoothstep(p[l.end * 3 + 1], 0.14, 0.3)
        a.set(-hinge.z, 0, hinge.x)
        if (hinge.x * hinge.x + hinge.z * hinge.z > 0.05) {
          q2.setFromAxisAngle(b.set(0, 1, 0), Math.atan2(-hinge.z, hinge.x))
          l.tip.now.slerp(q2, down * low * muscle)
        }
      } else {
        const m = l.root === J.shL ? 1 : -1
        b.normalize()
        l.tip.now.copy(q2.setFromAxisAngle(b, this.roll * m)).multiply(l.lower.now)
        l.lower.now.premultiply(q2.setFromAxisAngle(b, this.roll * m * 0.55))
      }
    }
    for (const l of ['l', 'r']) {
      const arm = get(`upperarm_${l}`).now
      get(`clavicle_${l}`).now.copy(chest.now).slerp(arm, 0.16)
      get(`ball_${l}`).now.copy(get(`foot_${l}`).now)
    }

    for (const bone of this.order) {
      if (bone.node.name.match(/_0\d_/)) continue
      const parent = bone.parent
      if (parent) {
        q.copy(parent.now).multiply(parent.rest).invert()
        bone.node.quaternion.copy(q.multiply(q2.copy(bone.now).multiply(bone.rest)))
      } else {
        bone.node.quaternion.copy(bone.restLocal)
      }
    }
    for (const f of this.fingers) {
      q.copy(f.bone.parent!.rest).invert()
      a.copy(f.axis).applyQuaternion(q)
      f.bone.node.quaternion.copy(f.bone.restLocal).premultiply(q2.setFromAxisAngle(a, this.grip * f.reach))
    }
    const root = pelvis.parent!
    a.set(p[J.pelvis * 3], p[J.pelvis * 3 + 1], p[J.pelvis * 3 + 2])
    root.node.parent!.worldToLocal(a)
    root.node.updateMatrix()
    pelvis.node.position.copy(a.applyMatrix4(m4.copy(root.node.matrix).invert()))
  }
}
