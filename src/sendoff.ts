import * as THREE from 'three'
import type { Sound } from './audio'
import { swing, turnTo } from './cast'
import type { Hud } from './hud'
import type { Input } from './input'
import type { Offender } from './offenders'
import type { Rig } from './rig'
import { SURGE, type Arrival, type Slot, bootOut, createArrival, doorsOpen, jam, platformAt, stepArrival, trainSpeed } from './rules/arrival'
import type { ArrivalTuning } from './rules/config'
import type { Car } from './scene/car'
import { type Fists, contactTime } from './scene/fists'
import type { Fx } from './scene/fx'
import { J } from './scene/joints'
import { CAR, CRUISE, nearestDoor } from './scene/layout'

export interface SendOffDeps {
  rig: Rig
  input: Input
  hud: Hud
  sound: Sound
  fx: Fx
  fists: Fists
  car: Car
}

const STAND = new THREE.Vector3(-0.55, 1.56, 0)
/** Close enough to put a foot in, then to the door to watch them go. */
const LUNGE_X = -0.28
const WATCH_X = 0.7
const RUN_SPEED = 3.9
/** The clear way along the car, between the poles and the seats. */
const LANE = 0.48
/** They never get up again. */
const OUT_COLD = 1e6
const DOOR_ROOM = CAR.doorHalf - 0.26

const JAM = ['不要擠啦！', '我先下車！', '門快開啊！', '借過借過借過！', '你踩到我了！', '讓我出去！']
const MOCK = ['略略略～', '抓不到～', '掰掰～慢慢搭～', '明天還來喔～']

const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]
const at = new THREE.Vector3()
const goal = new THREE.Vector3()

/** Knocked down at least once, so too slow to get away: wedged in the doorway with the rest. */
interface Stuck {
  o: Offender
  slot: Slot
  /** Faces the player and pleads instead of pushing. */
  pleads: boolean
  there: boolean
}

/** Never touched. Slips out by another door and comes back along the platform to gloat. */
interface Free {
  o: Offender
  way: THREE.Vector3[]
  taunt: string
}

/** The end of the line: everyone makes for the doors, and the player sees the slow ones off. */
export class SendOff {
  private readonly a: Arrival
  private readonly stuck: Stuck[]
  private readonly free: Free[]
  private contact: number | null = null
  private freeze = 0
  private slow = 0
  private time = 0
  private chatter = 0.5
  private platform = 0

  constructor(private readonly d: SendOffDeps, cast: Offender[], handled: ReadonlySet<string>, station: string, tuning: ArrivalTuning) {
    const { car, hud, sound, input } = d
    this.stuck = wedge(cast.filter((o) => handled.has(o.id)))
    this.free = cast.filter((o) => !handled.has(o.id)).map((o, i, all) => ({ o, way: wayOut(o, i, all), taunt: MOCK[i % MOCK.length] }))
    this.a = createArrival(this.stuck.length > 0, tuning)
    cast.forEach((o, i) => {
      if (o.person.limp) o.person.limpFor = 0.05 + i * 0.07
      o.person.setFace('scared')
    })
    // Whatever was being mashed when the time ran out does not count as the last kick.
    input.setMode('fight')
    car.platform.setName(station)
    car.led.set(`${station}　到了`)
    this.ride()
    hud.arrive()
    hud.announce('到站', 1.6)
    sound.chime()
    sound.announce(`${station}，到了`)
    sound.brake(tuning.brakeSeconds)
  }

  /** Of full speed, 0 to 1. */
  get speed() {
    return trainSpeed(this.a, CRUISE)
  }

  /** How fast the world runs: it all but stops as the kick lands, then they sail out slowly. */
  pace(dt: number) {
    if (this.freeze > 0) {
      this.freeze -= dt
      return 0.03
    }
    if (this.slow > 0) {
      this.slow -= dt
      return 0.24
    }
    return 1
  }

  /** real is the player's time, world the slowed time. Returns true once the train is on its way. */
  update(real: number, world: number): boolean {
    const { input, hud, sound, rig } = this.d
    this.time += world
    input.takeLook(real)
    const press = input.takePunches() + input.takeKicks() > 0
    let gone = false
    for (const e of stepArrival(this.a, world, press)) {
      if (e === 'stopped') {
        rig.bump(0, 0, 0.7)
        sound.doors(this.a.tuning.doorSeconds)
        for (const { o } of [...this.stuck, ...this.free]) o.person.body.exit = true
        if (!this.a.crowd) hud.announce('全部溜掉了', 2)
      }
      if (e === 'ready') {
        hud.announce('最後一腳！', this.a.tuning.waitSeconds)
        hud.setLastKick(true, input.touch ? '點一下，把他們踢下車' : '按左鍵或空白鍵，把他們踢下車')
      }
      if (e === 'kick') {
        hud.setLastKick(false)
        this.d.fists.swing('kick')
        sound.whoosh()
        this.contact = contactTime('kick')
      }
      if (e === 'closing') {
        sound.warning()
        if (this.a.crowd) hud.announce('慢走不送', 2)
        sound.doors(this.a.tuning.doorSeconds)
        this.d.fists.raise(false)
      }
      if (e === 'gone') gone = true
    }
    if (this.contact !== null && (this.contact -= world) <= 0) {
      this.contact = null
      this.boot()
    }
    const before = this.platform
    this.ride()
    // The platform takes everyone on it along.
    if (this.a.stage === 'leaving') for (const { o } of [...this.stuck, ...this.free]) if (o.person.x > CAR.halfWidth) o.person.drift(this.platform - before)

    this.stand(real)
    for (const s of this.stuck) this.push(s, world)
    for (const f of this.free) this.slip(f, world)
    this.talk(real)
    for (const { o } of [...this.stuck, ...this.free]) this.settle(o, world)
    this.d.fists.update(world, 0)
    return gone
  }

  /** Moves the doors and everything outside them to where the timetable has them. */
  private ride() {
    const { car, sound } = this.d
    this.platform = platformAt(this.a, CRUISE)
    car.setStation(this.platform)
    car.setDoors(doorsOpen(this.a))
    sound.ride(this.speed)
  }

  private get kicked() {
    return this.contact === null && !['braking', 'open'].includes(this.a.stage)
  }

  /** The player walks up to the crowd by themselves. */
  private stand(real: number) {
    const { rig } = this.d
    const { stage } = this.a
    const x = this.contact !== null ? LUNGE_X : this.kicked && this.stuck.length ? WATCH_X : STAND.x
    const k = 1 - Math.exp(-real * (this.contact !== null ? 16 : 3.4))
    rig.position.x += (x - rig.position.x) * k
    rig.position.y += (STAND.y - rig.position.y) * k
    rig.position.z += (STAND.z - rig.position.z) * k
    goal.set(1.5, 1.22, 0)
    if (this.kicked) goal.set(4, 0.75, 0)
    // Whoever got away has the last word.
    const gloats = this.free.find((f) => f.way.length === 0) ?? this.free[0]
    if (gloats && (stage === 'closing' || stage === 'leaving' || (!this.a.crowd && this.a.clock > 0.8))) gloats.o.person.jointAt(J.chest, goal)
    rig.turnTo(goal, 5, real)
  }

  /** Gets to their place in the crush and fights for the door. */
  private push(s: Stuck, dt: number) {
    const { person: p } = s.o
    if (p.limp) return
    const open = doorsOpen(this.a)
    const x = s.slot.x + SURGE * open + Math.sin(this.time * 9 + s.slot.z * 20) * 0.012
    const z = s.slot.z + Math.sin(this.time * 6.1 + s.slot.x * 9 + s.slot.z * 14) * 0.022
    const far = Math.abs(z - p.z) > 0.7
    const dx = (far ? LANE : x) - p.x
    const dz = z - p.z
    const left = Math.hypot(dx, dz)
    if (!s.there) {
      const step = Math.min(left, RUN_SPEED * dt)
      p.x += (dx / (left || 1)) * step
      p.z += (dz / (left || 1)) * step
      p.pose = 'run'
      p.yaw = swing(p.yaw, Math.atan2(dx, dz), dt * 10)
      s.there = !far && left < 0.07
      return
    }
    p.x += dx * Math.min(1, dt * 10)
    p.z += dz * Math.min(1, dt * 10)
    p.pose = s.pleads ? 'beg' : 'shove'
    p.yaw = swing(p.yaw, s.pleads ? turnTo(p, this.d.rig.position) : Math.PI / 2, dt * 9)
    // Now and then a worried look back.
    const glance = Math.sin(this.time * 1.7 + s.slot.z * 11 + s.slot.x * 5) > (s.slot.front ? 0.5 : -0.2)
    p.lookYaw = s.pleads || !glance ? 0 : s.slot.z < 0 ? -1.2 : 1.2
  }

  private slip(f: Free, dt: number) {
    const { person: p } = f.o
    if (p.limp) return
    const [next] = f.way
    if (next) {
      // Waits by the door until it opens.
      const inside = next.x < CAR.halfWidth
      const dx = next.x - p.x
      const dz = next.z - p.z
      const left = Math.hypot(dx, dz)
      if (left < 0.08) {
        if (!inside || doorsOpen(this.a) > 0.7 || f.way[1]?.x < CAR.halfWidth) f.way.shift()
        else {
          p.pose = 'shove'
          p.yaw = swing(p.yaw, Math.PI / 2, dt * 9)
        }
        return
      }
      const step = Math.min(left, RUN_SPEED * dt)
      p.x += (dx / left) * step
      p.z += (dz / left) * step
      p.pose = 'run'
      p.yaw = swing(p.yaw, Math.atan2(dx, dz), dt * 10)
      if (f.way.length === 1 && left < 0.4) this.d.hud.say(f.o.id, f.taunt, 2.4, 3)
      return
    }
    p.pose = 'mock'
    p.setFace('laugh')
    p.yaw = swing(p.yaw, turnTo(p, this.d.rig.position), dt * 9)
  }

  /** One foot, everybody out. */
  private boot() {
    const { hud, sound, fx, rig } = this.d
    this.freeze = 0.16
    this.slow = 1.15
    rig.shake(1)
    rig.punchZoom(0.9)
    if (navigator.vibrate) navigator.vibrate([60, 30, 90])
    sound.kick()
    sound.punch(40, 1)
    hud.hitFlash(0.5)
    hud.clearBubbles()
    this.stuck.forEach(({ o, slot }, i) => {
      const { person: p } = o
      const [vx, vy, vz] = bootOut(p.x, p.z, slot.front, DOOR_ROOM, Math.random)
      p.throw(vx, vy, vz, OUT_COLD)
      p.lookYaw = 0
      p.setFace('dazed')
      p.flashFace('pain', 0.8)
      p.whip(0, -9, (Math.random() - 0.5) * 14)
      p.body.hit(J.foL, -1.5 * Math.random(), 2.5 * Math.random(), 0)
      p.body.hit(J.foR, -1.5 * Math.random(), 2.5 * Math.random(), 0)
      fx.impact(p.jointAt(J.belly, at), slot.front ? 0.5 : 1)
      if (i % 3 === 0) hud.say(o.id, o.say('sendoff'), 2.2, 2)
      if (i < 4) sound.yelp(true, 0.09 + i * 0.11)
    })
    fx.say('轟', at.set(2.6, 1.75, 0), 0.8)
  }

  private talk(real: number) {
    this.chatter -= real
    if (this.chatter > 0 || this.a.stage !== 'open' && this.a.stage !== 'braking') return
    this.chatter = 0.75
    const ready = this.stuck.filter((s) => s.there)
    if (ready.length) {
      const { o, pleads } = pick(ready)
      this.d.hud.say(o.id, pleads ? o.say('beg') : pick(JAM), 1.3, 2)
    }
  }

  private settle(o: Offender, dt: number) {
    const { fx, sound, rig } = this.d
    for (const e of o.person.update(dt)) {
      sound.surface(e.type, e.speed * 0.8)
      at.set(e.x, e.y, e.z)
      if (e.type === 'wall' && e.speed > 3) {
        fx.impact(at, 0.8)
        fx.say('磅', at.setY(at.y + 0.3), 0.5)
        rig.shake(0.25)
      } else if (e.type === 'floor' && e.speed > 3) fx.dust(at)
    }
    o.carry(dt)
  }
}

/** Those nearest the door get the front row; each row keeps its order along the car. */
function wedge(cast: Offender[]): Stuck[] {
  const byDoor = [...cast].sort((a, b) => Math.hypot(a.person.x - 1.2, a.person.z) - Math.hypot(b.person.x - 1.2, b.person.z))
  const slots = jam(cast.length)
  const front = slots.filter((s) => s.front)
  const back = slots.filter((s) => !s.front)
  const along = (a: Offender, b: Offender) => a.person.z - b.person.z
  const seat = (people: Offender[], row: Slot[]) => people.sort(along).map((o, i): Stuck => ({ o, slot: row[i], pleads: false, there: false }))
  const all = [...seat(byDoor.slice(0, front.length), front), ...seat(byDoor.slice(front.length), back)]
  // The middle one of the last row has given up on the door.
  const last = all.filter((s) => !s.slot.front)
  if (last.length > 1) last[Math.floor(last.length / 2)].pleads = true
  return all
}

/** Along the aisle, out by the next door along, and back to where the player can see them. */
function wayOut({ person: p }: Offender, n: number, all: Offender[]): THREE.Vector3[] {
  const side = p.z < 0 ? -1 : 1
  // Side by side once they are back, nearest first.
  const place = all.slice(0, n).filter((o) => o.person.z < 0 === p.z < 0).length
  const door = nearestDoor(side * CAR.halfLength)
  const lane = n % 3 * 0.32 - 0.32
  return [
    new THREE.Vector3(LANE, 0, door),
    new THREE.Vector3(1.12, 0, door + lane),
    new THREE.Vector3(2.5 + (n % 3) * 0.4, 0, door + lane),
    new THREE.Vector3(2.45 + (place % 2) * 0.45, 0, side * (1.05 + place * 0.62)),
  ]
}
