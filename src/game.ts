import * as THREE from 'three'
import type { Sound } from './audio'
import { BYSTANDERS, Bystander, swing, turnTo } from './cast'
import { Fight } from './fight'
import type { Hud } from './hud'
import type { Input } from './input'
import { OFFENDERS, type Offender, type OffenderId, type Seat, type Touch, castFor, createOffender, placesFor } from './offenders'
import type { Rig } from './rig'
import { ARRIVAL, BRAWL, PATIENCE } from './rules/config'
import { type Patience, createPatience, stepPatience } from './rules/patience'
import { rankFor } from './rules/rank'
import type { Car } from './scene/car'
import type { Fists } from './scene/fists'
import type { Fx } from './scene/fx'
import { J } from './scene/joints'
import type { Person } from './scene/person'
import type { Stage } from './scene/stage'
import { STATIONS } from './scene/textures'
import { SendOff } from './sendoff'

export interface World {
  stage: Stage
  car: Car
  rig: Rig
  input: Input
  hud: Hud
  sound: Sound
  fx: Fx
  fists: Fists
  people: Record<string, Person>
}

type Phase = 'title' | 'ride' | 'burst' | 'brawl' | 'arrive' | 'result'

const VIEW: Record<Seat, { x: number; y: number; z: number }> = {
  stand: { x: -0.5, y: 1.56, z: 2.6 },
  sit: { x: -1.06, y: 1.17, z: 2.6 },
}
/** Straight ahead is the window across the car; the shoulders are as far as the head turns. */
const FACING = -Math.PI / 2 - 0.07
const HEAD_RANGE = 1.82
const STARE_ANGLE = { mouse: 0.13, touch: 0.17 }
/** Half the width of a person, so someone in the next seat is as easy to look at as they are to see. */
const HALF_BODY = 0.2
/** The pole the player holds on to, and how high. */
const GRIP = new THREE.Vector3(0, 1.14, 1.95)
const BURST_SECONDS = 2.9
const TITLE_CAST: OffenderId[] = ['uncle', 'snacker', 'spreader', 'shaker', 'loud', 'caller']
const UP_AT = 1.5
const SHOUT = ['忍', '無', '可', '忍']
const BEST_KEY = 'metro-ninja-best'
/** Seconds until the rank is stamped on the result card; style.css has the same wait. */
const RANK_LANDS = 0.85

const at = new THREE.Vector3()
const eye = new THREE.Vector3()
const look = new THREE.Vector3()

function readBest(): number {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0
  } catch {
    return 0
  }
}

function saveBest(score: number) {
  try {
    localStorage.setItem(BEST_KEY, String(score))
  } catch {
    // Private windows may refuse; the round still counts for this visit.
  }
}

export class Game {
  phase: Phase = 'title'
  paused = false
  private seat: Seat = 'stand'
  private clock = 0
  private time = 0
  private patience: Patience | null = null
  private fight: Fight | null = null
  private sendOff: SendOff | null = null
  private readonly everyone: Record<OffenderId, Offender>
  /** Those who misbehave this ride, in the order they start. */
  private cast: Offender[] = []
  private readonly bystanders: Record<string, Bystander>
  private readonly hand: THREE.Group
  private readonly smellIn = new Map<OffenderId, number>()
  private handHurt = 0
  private squeeze = 0
  private shouted = 0
  private best = readBest()
  private station = STATIONS[0]
  private asked = false

  constructor(private readonly w: World) {
    const { scene } = w.stage
    this.everyone = Object.fromEntries(
      (Object.keys(OFFENDERS) as OffenderId[]).map((id) => [id, createOffender(id, w.people[id], scene)]),
    ) as Record<OffenderId, Offender>
    for (const o of Object.values(this.everyone)) o.onTouch = (kind) => this.touched(kind)
    this.bystanders = Object.fromEntries(
      Object.entries(BYSTANDERS).map(([name, spot]) => [name, new Bystander(w.people[name], spot, scene)]),
    )
    this.hand = holdPole(w.fists.spareArm())
    scene.add(this.hand)
    w.input.onUnlock = () => this.pause()
    w.input.onMute = () => this.toggleSound()
    w.input.onTouchChange = (touch) => w.hud.setTouch(touch)
    w.hud.setTouch(w.input.touch)
    w.input.bindStick(w.hud.stick, w.hud.knob)
    w.hud.kick.addEventListener('pointerdown', (e) => {
      e.stopPropagation()
      w.input.kick()
    })
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause() })
    this.title()
  }

  toggleSound() {
    const { sound, hud } = this.w
    sound.unlock()
    sound.muted = !sound.muted
    hud.setSound(sound.muted)
  }

  private title() {
    const { hud, rig, input, fists, sound, stage, car } = this.w
    this.phase = 'title'
    this.paused = false
    this.fight = null
    input.setMode('off')
    fists.hide()
    hud.setRage(0)
    sound.setMusic(false)
    sound.ride(0)
    stage.setMood(1, 0)
    car.setLights(1, 0)
    car.led.set('捷運忍者　忍一時　越想越氣')
    // The same tableau every time, with nobody standing right in front of the lens.
    this.seatEveryone(TITLE_CAST, () => 0.9)
    for (const o of this.cast) {
      o.act(true)
      o.person.settle()
      o.carry()
    }
    this.hand.visible = false
    // Beside the title card on wide screens, above it on tall ones.
    const wide = innerWidth > innerHeight
    rig.position.set(wide ? 0.1 : 0.15, 1.5, wide ? 5 : 5.5)
    rig.turnTo(wide ? look.set(-0.25, 0.95, 2) : look.set(0.1, 0.35, 2), 1000, 1)
    hud.title((seat) => {
      this.seat = seat
      if (this.asked) {
        this.ride()
        return
      }
      hud.askSound((on) => {
        this.asked = true
        sound.unlock()
        sound.muted = !on
        hud.setSound(!on)
        this.ride()
      })
    })
  }

  /** A fresh lot of offenders in fresh places. */
  private seatEveryone(ids: OffenderId[], rng = Math.random) {
    const places = placesFor(rng)
    for (const o of Object.values(this.everyone)) o.show(false)
    this.cast = ids.map((id) => this.everyone[id])
    for (const o of this.cast) o.sitDown(places[o.id], rng)
    for (const b of Object.values(this.bystanders)) b.sitDown()
    this.squeeze = 0
    this.sendOff = null
    this.w.car.setStation(null)
    this.w.car.setDoors(0)
    this.w.stage.setOutdoors(false)
    this.w.rig.crowd(0, 0, 0, 0)
    this.w.sound.hushNags()
    this.w.hud.clearBubbles()
    this.w.hud.clearShout()
  }

  private ride() {
    const { hud, rig, input, fists, sound, stage, car } = this.w
    this.phase = 'ride'
    this.clock = 0
    this.fight = null
    this.seatEveryone(castFor(this.seat, Math.random))
    this.patience = createPatience(this.cast.map((o) => o.id), PATIENCE, Math.random)
    this.hand.visible = this.seat === 'stand'
    this.smellIn.clear()
    this.station = STATIONS[Math.floor(Math.random() * STATIONS.length)]
    car.led.set(`下一站　${this.station}`)
    stage.setMood(1, 0)
    car.setLights(1, 0)
    fists.hide()
    const v = VIEW[this.seat]
    rig.position.set(v.x, v.y, v.z)
    rig.yaw = FACING
    rig.pitch = -0.06
    hud.ride(this.station)
    hud.setRage(0)
    hud.setLedger(0, this.cast.length)
    hud.setStare(0, false)
    input.setMode('look')
    input.lock()
    sound.setMusic(false)
    sound.ride(1)
    sound.chime()
    sound.announce(`下一站，${this.station}`)
    hud.tip(input.touch ? '拖曳畫面轉頭，盯住沒禮貌的人 1 秒' : '移動滑鼠轉頭，盯住沒禮貌的人 1 秒', 6)
  }

  pause() {
    if (this.paused || !['ride', 'burst', 'brawl', 'arrive'].includes(this.phase)) return
    const { input, hud, sound } = this.w
    this.paused = true
    const mode = input.mode
    input.setMode('off')
    sound.suspend(true)
    hud.pause(
      () => {
        this.paused = false
        hud.hidePanel()
        sound.suspend(false)
        input.setMode(mode)
        input.lock()
      },
      () => {
        sound.suspend(false)
        this.title()
      },
    )
  }

  /** dt is already clamped, so a stalled tab never skips ahead. */
  update(dt: number) {
    if (this.paused) return
    this.time += dt
    const { stage, car, rig, sound, fx, hud } = this.w
    const world = dt * ((this.sendOff ?? this.fight)?.pace(dt) ?? 1)
    const speed = this.sendOff?.speed ?? 1
    let tremble = 0
    let rage = 0
    if (this.phase === 'ride') {
      rage = this.stepRide(dt)
      tremble = Math.max(0, (rage - 0.55) / 0.45)
    } else if (this.phase === 'burst') {
      rage = 1
      tremble = 1
      this.stepBurst(dt)
    } else if (this.phase === 'brawl') this.stepBrawl(dt, world)
    else if (this.phase === 'arrive' && this.sendOff!.update(dt, world)) this.result()
    if (this.phase === 'title' || this.phase === 'result') this.idle(dt)
    for (const b of Object.values(this.bystanders)) b.update(world)
    if (this.phase === 'title') rig.yaw += Math.sin(this.time * 0.35) * 0.00035

    const sway = Math.sin(this.time * 0.8) * 0.6 + Math.sin(this.time * 2.3) * 0.25
    car.update(world, speed, sway * speed)
    fx.update(world)
    rig.apply(dt, tremble, speed)
    sound.update(dt, this.phase === 'title' || this.phase === 'result' ? 0 : speed, this.phase === 'ride' ? rage : 0)
    hud.place(stage.camera, this.headOf, this.marked(), dt)
  }

  private idle(dt: number) {
    for (const o of this.cast) {
      o.update(dt, null)
      o.carry(dt)
    }
  }

  private marked(): string[] {
    if (this.phase === 'ride') return [...this.patience!.ledger]
    return this.phase === 'brawl' ? this.fight!.marked : []
  }

  /** Something of theirs has reached the player. */
  private touched(kind: Touch) {
    if (this.phase !== 'ride') return
    const { rig, sound } = this.w
    if (kind === 'pack') {
      const side = Math.random() < 0.5 ? -1 : 1
      rig.bump(side * 0.5, 0.15, -2.1)
      rig.tilt(-1.3 * side)
      rig.shake(0.3)
      sound.thud()
    } else {
      this.handHurt = 0.5
      rig.bump(0.9, -0.25, -0.9)
      rig.shake(0.18)
      sound.squash()
    }
  }

  private readonly headOf = (owner: string, out: THREE.Vector3) => {
    const p = this.w.people[owner]
    return p ? p.jointAt(J.head, out) : null
  }

  /** How far off the middle of the view someone is, where below 1 counts as looking at them. */
  private missOf(o: Offender) {
    const { rig, input } = this.w
    look.set(-Math.sin(rig.yaw) * Math.cos(rig.pitch), Math.sin(rig.pitch), -Math.cos(rig.yaw) * Math.cos(rig.pitch))
    let least = Infinity
    for (const j of [J.head, J.chest]) {
      const to = o.person.jointAt(j, at).sub(rig.eye(eye))
      const size = Math.max(input.touch ? STARE_ANGLE.touch : STARE_ANGLE.mouse, Math.atan(HALF_BODY / to.length()))
      least = Math.min(least, look.angleTo(to) / size)
    }
    return least
  }

  /** Who the player is looking at: nobody, or whoever is closest to the middle of the view. */
  private gazedAt(): Offender | null {
    let best: Offender | null = null
    let least = 1
    for (const o of this.cast) {
      const miss = this.missOf(o)
      if (miss >= least) continue
      least = miss
      best = o
    }
    return best
  }

  private stepRide(dt: number): number {
    const { rig, input, hud, sound } = this.w
    const p = this.patience!
    rig.look(...input.takeLook(dt))
    rig.limit(FACING, HEAD_RANGE, 0.8)

    const gazed = this.gazedAt()
    for (const e of stepPatience(p, dt, gazed?.id ?? null)) {
      if (e.type === 'burst') this.burst()
      if (e.type === 'rush' || e.type === 'burst') continue
      const o = this.everyone[e.id as OffenderId]
      if (e.type === 'act-start') {
        o.act(true)
        hud.say(o.id, o.say('act'), 2.8)
        this.glances(o)
      }
      if (e.type === 'act-end') {
        o.act(false)
        this.glances(null)
        if (o.spec.nag) sound.hushNag(o.spec.nag)
      }
      if (e.type === 'caught-idle') {
        hud.say(o.id, o.say('idle'), 1.8)
        o.playInnocent()
      }
      if (e.type === 'recorded') {
        hud.setLedger(p.ledger.size, this.cast.length)
        hud.popLedger()
        hud.say(o.id, o.say('recorded'), 2)
        if (p.ledger.size === 1) hud.tip('記在帳上了，爆發時扁他傷害加倍', 3)
        sound.stamp()
        rig.punchZoom(0.6)
      }
    }
    if (this.phase !== 'ride') return 1

    for (const o of this.cast) {
      o.update(dt, o === gazed ? rig.position : null)
      o.carry(dt)
      if (o.acting) this.bother(o, dt)
    }
    this.crowd(dt)
    hud.setRage(p.rage / 100)
    hud.setStare(p.stare / p.tuning.stareSeconds, gazed !== null && gazed.acting && !p.ledger.has(gazed.id))
    hud.point(this.outOfSight())
    sound.ride(1, p.rage > 70 ? (p.rage - 70) / 40 : 0)
    return p.rage / 100
  }

  /** What reaches the player's ears and nose from someone at it. */
  private bother(o: Offender, dt: number) {
    const { rig, sound, fx } = this.w
    o.person.jointAt(J.head, at)
    const { nag, smell } = o.spec
    if (nag) sound.nag(nag, -Math.sin(rig.angleTo(at)), 1 / (1 + at.distanceTo(rig.position) * 0.35))
    if (!smell) return
    const left = (this.smellIn.get(o.id) ?? 0.6) - dt
    this.smellIn.set(o.id, left > 0 ? left : 0.42)
    if (left > 0) return
    if (smell === 'feet') fx.stink(o.person.jointAt(J.foL, at).setY(at.y + 0.08))
    else fx.stink(o.person.jointAt(J.haL, at).setY(at.y + 0.1), true)
  }

  /** The nearest passengers who are awake look round too. */
  private glances(o: Offender | null) {
    for (const b of Object.values(this.bystanders)) {
      const close = o && Math.hypot(b.place.x - o.person.x, b.place.z - o.person.z) < 2.6
      b.glance(o && close ? o.person.jointAt(J.head, at) : null)
    }
  }

  /** The neighbour's knees push the player along the bench, and the other one's shoe never stops. */
  private crowd(dt: number) {
    const { spreader, shaker } = this.everyone
    const here = this.seat === 'sit'
    const on = here && spreader.acting
    this.squeeze += ((on ? 1 : 0) - this.squeeze) * Math.min(1, dt * 7)
    const away = Math.sign(this.w.rig.position.z - spreader.person.z) || 1
    this.w.rig.crowd(0.03 * this.squeeze, away * 0.17 * this.squeeze, away * -0.07 * this.squeeze, here && shaker.acting ? 1 : 0)
    this.handHurt = Math.max(0, this.handHurt - dt)
    this.hand.position.x = Math.sin(this.handHurt * 60) * 0.012 * this.handHurt
  }

  /** For each edge of the screen, whoever started longest ago beyond it and is not on the ledger yet. */
  private outOfSight(): Record<'left' | 'right', string | null> {
    const out: Record<'left' | 'right', string | null> = { left: null, right: null }
    const half = this.halfView()
    for (const o of this.cast) {
      if (!o.acting || this.patience!.ledger.has(o.id)) continue
      const turn = this.w.rig.angleTo(o.person.jointAt(J.head, at))
      if (Math.abs(turn) > half) out[turn > 0 ? 'left' : 'right'] ??= o.spec.alert
    }
    return out
  }

  private halfView() {
    const { camera } = this.w.stage
    return Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect) * 0.86
  }

  private burst() {
    const { hud, sound } = this.w
    this.phase = 'burst'
    this.clock = 0
    this.shouted = 0
    hud.burst()
    hud.clearBubbles()
    sound.ride(1, 0.95)
    sound.hushNags()
    this.w.rig.crowd(0, 0, 0, 0)
    for (const o of this.cast) o.act(false)
  }

  private stepBurst(dt: number) {
    const { hud, sound, rig, input, stage, car, fists } = this.w
    input.takeLook(dt)
    const before = this.clock
    this.clock += dt
    const t = this.clock
    const dark = Math.min(1, t / 0.4) * (1 - THREE.MathUtils.smoothstep(t, 1.95, 2.4) * 0.75)
    stage.setMood(1 - dark * 0.55, dark)
    car.setLights(1 - dark * 0.62, dark)
    const goal = this.seat === 'sit' ? THREE.MathUtils.smoothstep(t, 0.3, 1.5) : 1
    const v = VIEW[this.seat]
    rig.position.set(THREE.MathUtils.lerp(v.x, -0.5, goal), THREE.MathUtils.lerp(v.y, 1.56, goal), v.z)
    const { uncle } = this.everyone
    rig.turnTo(uncle.person.jointAt(J.head, at), 7, dt)

    if (this.shouted < SHOUT.length && t > 0.35 + this.shouted * 0.36) {
      hud.shoutOut(SHOUT[this.shouted])
      sound.drum(this.shouted)
      rig.shake(0.45 + this.shouted * 0.12)
      if (this.shouted === 1) {
        for (const o of this.cast) o.person.setFace('scared')
        hud.say(uncle.id, '啊⋯你要幹嘛？', 1.6)
      }
      this.shouted++
      if (this.shouted === SHOUT.length) for (const b of Object.values(this.bystanders)) b.flee()
    }
    if (before <= UP_AT && t > UP_AT) {
      this.hand.visible = false
      for (const o of this.cast) {
        o.rise()
        o.person.pose = 'brace'
      }
    }
    for (const o of this.cast) {
      if (t > UP_AT) this.stepOut(o, dt)
      o.person.update(dt)
      o.carry(dt)
    }
    if (t > 1.95) {
      hud.clearShout()
      fists.raise(true)
    }
    fists.update(dt, 0)
    if (t >= BURST_SECONDS) this.startBrawl()
  }

  /** Off the seats and into the aisle, clear of the pole between the player and the first of them. */
  private stepOut(o: Offender, dt: number) {
    const { person: p } = o
    const k = Math.min(1, dt * 5)
    const first = o.id === 'uncle'
    const x = first ? 0.45 : THREE.MathUtils.clamp(p.x, -0.45, 0.45)
    p.x += (x - p.x) * k
    const { z } = this.w.rig.position
    const gap = first ? -0.15 : Math.sign(p.z - z || 1) * Math.max(1.2, Math.abs(p.z - z))
    p.z += (THREE.MathUtils.clamp(z + gap, -4.5, 4.5) - p.z) * k
    p.yaw = swing(p.yaw, turnTo(p, this.w.rig.position), dt * 9)
  }

  private startBrawl() {
    const { hud, sound, input, rig, fx, fists } = this.w
    this.phase = 'brawl'
    hud.brawl()
    this.fight = new Fight({ rig, input, hud, sound, fx, fists, offenders: this.cast }, this.patience!.ledger, BRAWL)
    input.setMode('fight')
    hud.announce('算帳')
    hud.tip(input.touch ? '狂點或按住畫面出拳，紅鈕踢飛' : '左鍵出拳（可按住），右鍵或空白鍵踢飛', 4)
    sound.whistle()
    sound.ride(1, 0.5)
    sound.setMusic(true)
  }

  private stepBrawl(dt: number, world: number) {
    const fight = this.fight!
    if (fight.update(dt, world)) {
      this.arrive()
      return
    }
    this.w.hud.setKickReady(fight.brawl.time >= fight.brawl.nextAt.kick)
  }

  private arrive() {
    const { sound, stage, car } = this.w
    this.phase = 'arrive'
    sound.setMusic(false)
    stage.setMood(1, 0)
    stage.setOutdoors(true)
    car.setLights(1, 0)
    const handled = new Set(this.fight!.brawl.fighters.filter((f) => f.handled).map((f) => f.id))
    this.sendOff = new SendOff(this.w, this.cast, handled, this.station, ARRIVAL)
  }

  private result() {
    const { hud, sound, rig, input, fists } = this.w
    const { brawl } = this.fight!
    this.phase = 'result'
    this.fight = null
    input.setMode('off')
    fists.raise(false)
    const score = Math.round(brawl.score)
    const standing = rankFor(score)
    const isBest = score > this.best
    if (isBest) {
      this.best = score
      saveBest(score)
    }
    this.seatEveryone(this.cast.map((o) => o.id))
    this.hand.visible = this.seat === 'stand'
    const v = VIEW[this.seat]
    rig.position.set(v.x, v.y, v.z)
    rig.yaw = FACING + 0.2
    rig.pitch = -0.12
    sound.ride(1)
    sound.chime()
    sound.stamp(RANK_LANDS)
    if (!standing.next) sound.fanfare(RANK_LANDS + 0.15)
    hud.whiteOut()
    hud.result(
      {
        standing, score, best: this.best, isBest, combo: brawl.bestCombo, seat: this.seat,
        rows: brawl.fighters.map((f) => {
          const { name, crime } = OFFENDERS[f.id as OffenderId]
          return { name, crime, recorded: f.recorded, handled: f.handled }
        }),
      },
      () => this.ride(),
      () => {
        this.seat = this.seat === 'stand' ? 'sit' : 'stand'
        this.ride()
      },
    )
  }
}

/** Wraps the player's own fist round the pole, arm running back to where the shoulder is. */
function holdPole(arm: THREE.Group) {
  const back = new THREE.Vector3(-0.33, 1, 2.3).sub(GRIP).normalize()
  const thumb = new THREE.Vector3(0, 1, 0).addScaledVector(back, -back.y).normalize()
  const right = thumb.clone()
  arm.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, back.clone().cross(right), back))
  arm.position.copy(new THREE.Vector3(0, -0.032, 0.035).applyQuaternion(arm.quaternion)).negate().add(GRIP)
  const out = new THREE.Group()
  out.add(arm)
  return out
}
