import * as THREE from 'three'

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)

/** The player's head: where it is, where it looks, and how hard it is being shaken. */
export class Rig {
  readonly position = new THREE.Vector3(0, 1.56, 0)
  yaw = 0
  pitch = 0
  calm: boolean
  private trauma = 0
  private roll = 0
  private rollSpeed = 0
  private zoom = 0
  private time = 0
  private baseFov = 70
  private readonly push = new THREE.Vector3()
  private readonly pushSpeed = new THREE.Vector3()
  private readonly pushGoal = new THREE.Vector3()
  private rollGoal = 0
  private buzzing = 0

  constructor(private readonly camera: THREE.PerspectiveCamera, calm: boolean) {
    this.calm = calm
  }

  /** Portrait phones get a taller field of view so the car does not feel like a corridor. */
  fit(aspect: number) {
    this.baseFov = aspect < 1 ? 80 : aspect > 1.9 ? 60 : 68
  }

  forward(out: THREE.Vector3) {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw))
  }

  right(out: THREE.Vector3) {
    return out.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw))
  }

  look(dx: number, dy: number) {
    this.yaw -= dx
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy, -1.2, 0.9)
  }

  /** Keeps the head within reach of where the body faces. */
  limit(yaw: number, range: number, pitch: number) {
    this.yaw = yaw + THREE.MathUtils.clamp(wrap(this.yaw - yaw), -range, range)
    this.pitch = THREE.MathUtils.clamp(this.pitch, -pitch, pitch)
  }

  turnTo(at: THREE.Vector3, rate: number, dt: number) {
    const dx = at.x - this.position.x
    const dz = at.z - this.position.z
    const k = ease(rate, dt)
    this.yaw += wrap(Math.atan2(-dx, -dz) - this.yaw) * k
    const pitch = Math.atan2(at.y - this.position.y, Math.max(0.35, Math.hypot(dx, dz)))
    this.pitch += (THREE.MathUtils.clamp(pitch, -1.05, 0.5) - this.pitch) * k
  }

  angleTo(at: THREE.Vector3) {
    const { position: p, push } = this
    return wrap(Math.atan2(-(at.x - p.x - push.x), -(at.z - p.z - push.z)) - this.yaw)
  }

  shake(amount: number) {
    if (!this.calm) this.trauma = Math.min(1, this.trauma + amount)
  }

  tilt(amount: number) {
    if (!this.calm) this.rollSpeed += amount
  }

  punchZoom(amount: number) {
    if (!this.calm) this.zoom = Math.max(this.zoom, amount)
  }

  /** A knock from outside: a bag in the face, an elbow. */
  bump(x: number, y: number, z: number) {
    if (this.calm) return
    this.pushSpeed.x += x
    this.pushSpeed.y += y
    this.pushSpeed.z += z
  }

  /** Squeezed aside for as long as this stays set; buzz is a fine, constant jitter. */
  crowd(x: number, z: number, roll: number, buzz: number) {
    this.pushGoal.set(x, 0, z)
    this.rollGoal = this.calm ? 0 : roll
    this.buzzing = this.calm ? 0 : buzz
  }

  /** Where the eyes really are, shoves included. */
  eye(out: THREE.Vector3) {
    return out.copy(this.position).add(this.push)
  }

  /** tremble is a steady shiver for when the anger is nearly full. */
  apply(dt: number, tremble: number, sway: number) {
    this.time += dt
    this.trauma = Math.max(0, this.trauma - dt * 2.4)
    this.rollSpeed += ((this.rollGoal - this.roll) * 220 - this.rollSpeed * 18) * dt
    this.pushSpeed.addScaledVector(this.pushGoal, 130 * dt).addScaledVector(this.push, -130 * dt).multiplyScalar(Math.exp(-15 * dt))
    this.push.addScaledVector(this.pushSpeed, dt)
    const buzz = Math.sin(this.time * 41) * 0.0035 * this.buzzing
    this.roll += this.rollSpeed * dt
    this.zoom *= Math.exp(-dt * 9)
    const s = this.trauma * this.trauma + (this.calm ? 0 : tremble * 0.02)
    const t = this.time * 37
    const wobble = (k: number) => Math.sin(t * k) * 0.6 + Math.sin(t * k * 1.7 + k) * 0.4
    const ride = this.calm ? 0 : sway
    this.camera.position.set(
      this.position.x + this.push.x + wobble(1.1) * s * 0.05,
      this.position.y + this.push.y + buzz + wobble(1.3) * s * 0.05 + Math.sin(this.time * 2.1) * 0.004 * ride,
      this.position.z + this.push.z + buzz * 0.6 + wobble(0.9) * s * 0.05,
    )
    this.camera.rotation.set(
      this.pitch + wobble(1.5) * s * 0.055,
      this.yaw + wobble(1.2) * s * 0.055,
      this.roll + wobble(0.8) * s * 0.07 + Math.sin(this.time * 0.9) * 0.006 * ride,
      'YXZ',
    )
    const fov = this.baseFov - this.zoom * 14
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov = fov
      this.camera.updateProjectionMatrix()
    }
  }
}
