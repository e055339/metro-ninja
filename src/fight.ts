import * as THREE from 'three'
import type { Sound } from './audio'
import { swing as swingTo, turnTo } from './cast'
import type { Hud } from './hud'
import type { Input } from './input'
import type { Offender } from './offenders'
import type { Rig } from './rig'
import { type Brawl, type Move, createBrawl, stepBrawl, strike } from './rules/brawl'
import type { BrawlTuning } from './rules/config'
import { type Fists, type Swing, contactTime } from './scene/fists'
import type { Fx, Word } from './scene/fx'
import { J } from './scene/joints'
import { POLES } from './scene/layout'
import type { PoseName } from './scene/poses'

export interface FightDeps {
  rig: Rig
  input: Input
  hud: Hud
  sound: Sound
  fx: Fx
  fists: Fists
  offenders: Offender[]
}

type Mood = 'taunt' | 'brace' | 'flee' | 'cower' | 'beg'

const REACH = 0.9
const CLEAR_OF_EYES = 0.46
const REACH_SLACK = 0.42
const DASH_SPEED = 9
const WALK_SPEED = 2.8
/** The fight keeps to the middle of the car; everyone else is hiding at the ends. */
const RING = { x: 0.62, z: 4.6 }
const ROOM = 0.5
/** How far along the car the next ones wait for their turn. */
const QUEUE = { first: 1.35, gap: 0.8 }
const TALKERS = 3
const EYES = 1.56
/** Blows keep him down no longer than this; then he scrambles up for more. */
const LONGEST_DOWN = 1.2
/** Down until everyone gets up again. */
const OUT_COLD = 1e6

const COMBO: Swing[] = ['hookR', 'hookL', 'body', 'hookL', 'hookR', 'hookL', 'hookR', 'upper']
const SLAPS: Swing[] = ['slapR', 'slapL', 'slapR', 'slapL', 'slapR', 'slapL', 'slapR', 'upper']
const MOOD_POSE: Record<Mood, PoseName> = { taunt: 'taunt', brace: 'brace', flee: 'run', cower: 'cower', beg: 'beg' }
const MOOD_SECONDS: Record<Mood, number> = { taunt: 1.6, brace: 2.2, flee: 2.4, cower: 1.8, beg: 2.4 }

const { clamp } = THREE.MathUtils
const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]

const aim = new THREE.Vector3()
const ahead = new THREE.Vector3()
const side = new THREE.Vector3()
const spot = new THREE.Vector3()
const near = new THREE.Vector3()

/** One offender's nerves and bruised pride during the fight. */
class Foe {
  mood: Mood = 'brace'
  moodLeft = Math.random() * 1.2
  stunned = 0
  quiet = Math.random() * 2
  wasLimp = false
  /** Seconds spent on the floor in a row. */
  down = 0
  /** Which way along the car from the player, and which side of the aisle. */
  end = 1

  constructor(readonly o: Offender, readonly lane: number) {}

  get person() {
    return this.o.person
  }

  setMood(mood: Mood) {
    this.mood = mood
    this.moodLeft = MOOD_SECONDS[mood] * (0.8 + Math.random() * 0.5)
    this.person.pose = MOOD_POSE[mood]
    this.person.setFace(mood === 'taunt' ? 'smug' : mood === 'brace' ? 'angry' : 'scared')
  }
}

/** Thirty seconds of getting even: moves the player, lands the blows and runs everyone's nerves. */
export class Fight {
  readonly brawl: Brawl
  private readonly foes: Foe[]
  private target: Foe
  private pending: { kind: Swing; move: Move; left: number; foe: Foe } | null = null
  private wantPunch = 0
  private wantKick = 0
  private nextSwingAt = 0
  private step = 0
  private freeze = 0
  private slow = 0
  private manual = 0
  private walking = 0

  constructor(private readonly d: FightDeps, recorded: ReadonlySet<string>, tuning: BrawlTuning) {
    this.brawl = createBrawl(d.offenders.map((o) => ({ id: o.id, recorded: recorded.has(o.id) })), tuning)
    this.foes = d.offenders.map((o, i) => new Foe(o, i % 2 ? 1 : -1))
    this.target = this.foes[0]
    this.target = this.choose()
    d.hud.setScore(0)
    d.hud.setClock(tuning.seconds)
    this.showHp()
    this.showPips()
    d.hud.say(this.target.o.id, this.target.o.say('taunt'), 1.4)
  }

  /** On the ledger and still standing, so the red mark stays over them. */
  get marked() {
    return this.brawl.fighters.filter((f) => f.recorded && f.hp > 0).map((f) => f.id)
  }

  /** How fast the world runs: it catches on each hit and drags through a knockout. */
  pace(dt: number) {
    if (this.freeze > 0) {
      this.freeze -= dt
      return 0.03
    }
    if (this.slow > 0) {
      this.slow -= dt
      return 0.28
    }
    return 1
  }

  /** real is the player's time, world the slowed time. Returns true once the clock has run out. */
  update(real: number, world: number): boolean {
    const { hud, sound } = this.d
    let over = false
    for (const e of stepBrawl(this.brawl, real)) {
      if (e.type === 'combo-lost') hud.setCombo(0)
      if (e.type === 'time-up') over = true
      if (e.type === 'revive') {
        for (const f of this.foes) {
          f.person.limpFor = 0
          f.setMood('brace')
        }
        hud.announce('還敢站起來？')
        this.showHp()
        this.speak(this.target, 'revive', 1.2)
        sound.yelp(false)
      }
    }
    hud.setClock(Math.max(0, this.brawl.tuning.seconds - this.brawl.time))
    this.control(real, world)
    if (this.pending && !over) this.land(world)
    this.lineUp()
    for (const f of this.foes) this.think(f, world)
    this.keepApart()
    for (const f of this.foes) this.settleBody(f, world)
    this.d.fists.update(world, this.walking)
    return over
  }

  private hp(f: Foe) {
    return this.brawl.fighters.find((x) => x.id === f.o.id)!
  }

  private gap(f: Foe) {
    f.person.jointAt(J.pelvis, spot)
    return Math.hypot(spot.x - this.d.rig.position.x, spot.z - this.d.rig.position.z)
  }

  private showHp() {
    const f = this.hp(this.target)
    this.d.hud.setHp(this.target.o.name, f.hp / f.maxHp)
  }

  private showPips() {
    this.d.hud.setPips(this.brawl.fighters.map((f) => (f.hp > 0 ? 'up' : 'down')))
  }

  private speak(f: Foe, kind: Parameters<Offender['say']>[0], seconds: number) {
    this.d.hud.say(f.o.id, f.o.say(kind), seconds, TALKERS)
  }

  /** Whoever is nearest and still up, finishing off the worn-out first; turning the head by hand counts for more than distance. */
  private choose(): Foe {
    const { rig } = this.d
    const up = this.foes.filter((f) => this.hp(f).hp > 0)
    const looking = this.manual > 0
    let best = this.target
    let least = Infinity
    for (const f of up.length ? up : this.foes) {
      const gap = this.gap(f)
      const off = Math.abs(rig.angleTo(spot))
      const { hp, maxHp } = this.hp(f)
      const cost = gap + off * (looking ? 3 : 0.45) + hp / maxHp + (f.person.limp ? 1.1 : 0) - (f === this.target ? 0.6 : 0)
      if (cost >= least) continue
      least = cost
      best = f
    }
    return best
  }

  private control(real: number, world: number) {
    const { rig, input } = this.d
    const [lx, ly] = input.takeLook(real)
    if (lx || ly) this.manual = 0.5
    this.manual -= real
    rig.look(lx, ly)

    this.wantPunch = input.takePunches() > 0 ? 0.3 : Math.max(0, this.wantPunch - real)
    if (input.takeKicks() > 0) this.wantKick = 0.45
    else this.wantKick = Math.max(0, this.wantKick - real)
    const attacking = this.wantPunch > 0 || this.wantKick > 0 || input.holding

    if (!this.pending) {
      const next = this.choose()
      if (next !== this.target) {
        this.target = next
        this.showHp()
      }
    }
    const t = this.target.person
    t.jointAt(t.limp ? J.chest : J.head, aim)
    if (attacking) rig.turnTo(aim, 13, real)
    else if (this.manual <= 0) rig.turnTo(aim, 3, real)

    t.jointAt(J.pelvis, spot)
    const dx = spot.x - rig.position.x
    const dz = spot.z - rig.position.z
    const gap = Math.hypot(dx, dz)
    const before = rig.position.clone()
    if (attacking && gap > REACH) {
      const step = Math.min(gap - REACH, DASH_SPEED * world)
      rig.position.x += (dx / gap) * step
      rig.position.z += (dz / gap) * step
    } else {
      const [sx, fy] = input.move()
      rig.forward(ahead).multiplyScalar(fy).addScaledVector(rig.right(side), sx)
      rig.position.addScaledVector(ahead, WALK_SPEED * real)
    }
    if (gap < 0.62 && !t.limp) {
      rig.position.x -= (dx / (gap || 1)) * (0.62 - gap)
      rig.position.z -= (dz / (gap || 1)) * (0.62 - gap)
    }
    // Limbs fly everywhere; none of them may end up inside the player's head.
    for (const f of this.foes)
      for (const j of [J.head, J.chest, J.pelvis, J.knL, J.knR, J.foL, J.foR]) {
        f.person.jointAt(j, near)
        const away = near.sub(rig.position)
        const d = away.length()
        if (d >= CLEAR_OF_EYES) continue
        const flat = Math.hypot(away.x, away.z) || 0.001
        rig.position.x -= (away.x / flat) * (CLEAR_OF_EYES - d)
        rig.position.z -= (away.z / flat) * (CLEAR_OF_EYES - d)
      }
    for (const pole of POLES) {
      const px = rig.position.x - pole.x
      const pz = rig.position.z - pole.z
      const d = Math.hypot(px, pz) || 0.001
      if (d < 0.16) {
        rig.position.x = pole.x + (px / d) * 0.16
        rig.position.z = pole.z + (pz / d) * 0.16
      }
    }
    rig.position.x = clamp(rig.position.x, -RING.x - 0.1, RING.x + 0.1)
    rig.position.z = clamp(rig.position.z, -RING.z - 0.6, RING.z + 0.6)
    const moved = real > 0 ? Math.hypot(rig.position.x - before.x, rig.position.z - before.z) / real : 0
    this.walking += (clamp(moved / 3, 0, 1) - this.walking) * Math.min(1, real * 10)
    // Crouches over someone who is down.
    const eyes = t.limp && gap < 1.6 ? clamp(aim.y + 0.72, 1.02, EYES) : EYES
    rig.position.y += (eyes - rig.position.y) * Math.min(1, real * 9)

    if (this.pending || this.brawl.time < this.nextSwingAt || gap > REACH + REACH_SLACK) return
    if (this.wantKick > 0 && this.brawl.time >= this.brawl.nextAt.kick) {
      this.wantKick = 0
      this.start('kick', 'kick')
    } else if (this.wantPunch > 0 || input.holding) {
      this.wantPunch = 0
      const n = this.step++ % COMBO.length
      // Every eighth blow scoops them off the floor again.
      const low = t.limp && aim.y < 0.75 && COMBO[n] !== 'upper'
      this.start(low ? (this.brawl.slipper && n % 2 ? 'slapR' : 'pound') : (this.brawl.slipper ? SLAPS : COMBO)[n], 'punch')
    }
  }

  private start(kind: Swing, move: Move) {
    this.d.fists.swing(kind)
    this.d.sound.whoosh()
    this.pending = { kind, move, left: contactTime(kind), foe: this.target }
    this.nextSwingAt = this.brawl.time + this.brawl.tuning.punchInterval
  }

  private land(world: number) {
    const hit = this.pending!
    hit.left -= world
    // Never early: a quick swing after a slow one waits the last few milliseconds.
    if (hit.left > 0 || this.brawl.time < this.brawl.nextAt[hit.move]) return
    this.pending = null
    const { rig, hud, sound, fx, fists } = this.d
    const foe = hit.foe
    const t = foe.person
    if (this.gap(foe) > REACH + REACH_SLACK + 0.15) return
    const r = strike(this.brawl, foe.o.id, hit.move)
    if (!r) return

    const kick = hit.move === 'kick'
    const slap = hit.kind === 'slapR' || hit.kind === 'slapL'
    const heavy = kick || hit.kind === 'upper'
    const joint = kick || hit.kind === 'body' ? J.belly : t.limp ? this.nearest(foe) : J.head
    t.jointAt(joint, aim)
    rig.forward(ahead)
    const from = hit.kind === 'hookL' || hit.kind === 'slapL' ? 1 : hit.kind === 'hookR' || hit.kind === 'slapR' ? -1 : 0
    rig.right(side).multiplyScalar(from)

    if (r.knockedOut) this.knockOut(foe, r.cleared)
    else if (kick) this.boot(foe, 8.6)
    else if (hit.kind === 'upper') t.throw(ahead.x * 2.2, t.limp ? 5.2 : 4.3, ahead.z * 2.2, 0.75)
    else this.rattle(foe, joint, slap)
    if (this.hp(foe).hp === 0) t.limpFor = OUT_COLD

    t.flashFace(kick ? 'dazed' : 'pain', 0.45)
    t.whip(from * -9, hit.kind === 'upper' ? -12 : -3, from * 6)
    foe.stunned = 0.5
    this.freeze = r.knockedOut ? 0.12 : heavy ? 0.1 : 0.045
    rig.shake(r.knockedOut ? 0.75 : heavy ? 0.55 : 0.26)
    rig.tilt(from * 0.55 || 0.2)
    rig.punchZoom(heavy ? 0.55 : 0.22)
    if (navigator.vibrate) navigator.vibrate(heavy ? 35 : 12)

    fx.impact(aim.addScaledVector(ahead, -0.1), heavy ? 1 : 0.45, ahead)
    // A kick lets the pole or window it ends in do the talking.
    if (r.knockedOut || (!kick && (heavy || r.combo % 6 === 0))) {
      const word: Word = r.knockedOut ? '轟' : slap ? '啪' : pick(['咚', '碰'] as const)
      aim.addScaledVector(rig.right(side), Math.random() < 0.5 ? -0.34 : 0.34)
      fx.say(word, aim.setY(aim.y + 0.14), heavy ? 0.26 : 0.18)
    }
    if (kick) sound.kick()
    else if (slap) sound.slap(r.combo)
    else sound.punch(r.combo, hit.kind === 'upper' ? 1 : 0.75)
    if (foe.quiet <= 0) {
      sound.yelp(heavy)
      if (heavy || Math.random() < 0.5) this.speak(foe, 'hurt', 0.9)
      foe.quiet = 0.8
    }
    hud.hitFlash(heavy ? 0.4 : 0.14)
    hud.setCombo(r.combo)
    hud.setScore(this.brawl.score)
    this.showHp()
    if (r.slipperUnlocked) {
      fists.holdSlipper(true)
      for (const f of this.foes) f.o.loseSlipper()
      hud.announce('撿起藍白拖')
      sound.fanfare()
    }
  }

  /** The part of them closest to the player's fist. */
  private nearest(foe: Foe) {
    const { rig } = this.d
    let best: number = J.chest
    let least = Infinity
    for (const j of [J.head, J.chest, J.belly]) {
      foe.person.jointAt(j, spot)
      const d = Math.hypot(spot.x - rig.position.x, spot.z - rig.position.z)
      if (d < least) {
        least = d
        best = j
      }
    }
    return best
  }

  private rattle(foe: Foe, joint: number, slap: boolean) {
    const t = foe.person
    const k = slap ? 1.25 : 1
    if (t.limp) {
      t.body.hit(joint, ahead.x * 1.6 * k + side.x, 2.1, ahead.z * 1.6 * k + side.z)
      t.body.hit(J.belly, ahead.x * 0.5, 1.2, ahead.z * 0.5)
      if (foe.down < LONGEST_DOWN) t.limpFor = Math.max(t.limpFor ?? 0, 0.4)
      return
    }
    t.body.muscle = Math.min(t.body.muscle, 0.42)
    t.body.hit(joint, ahead.x * 5.2 * k + side.x * 3.2, 0.7, ahead.z * 5.2 * k + side.z * 3.2)
    t.body.hit(J.chest, ahead.x * 2, 0.2, ahead.z * 2)
    t.x = clamp(t.x + ahead.x * 0.07, -RING.x, RING.x)
    t.z = clamp(t.z + ahead.z * 0.07, -RING.z, RING.z)
  }

  private knockOut(foe: Foe, cleared: boolean) {
    const { hud, sound } = this.d
    this.boot(foe, 9.4, 2.8)
    this.slow = cleared ? 0.9 : 0.3
    this.showPips()
    if (!cleared) return
    hud.announce('全車清空')
    sound.fanfare()
  }

  /** Sends them into whichever pole or window the player is roughly facing. */
  private boot(foe: Foe, speed: number, lift = 1.5) {
    const t = foe.person
    t.jointAt(J.pelvis, spot)
    let dirX = ahead.x
    let dirZ = ahead.z
    let least = 1.15
    let found = false
    for (const pole of POLES) {
      const dx = pole.x - spot.x
      const dz = pole.z - spot.z
      const d = Math.hypot(dx, dz)
      if (d < 0.45 || d > 3.6 || Math.abs(pole.z) > RING.z + 0.2) continue
      const off = Math.acos(clamp((dx * ahead.x + dz * ahead.z) / d, -1, 1)) + d * 0.09
      if (off >= least) continue
      least = off
      found = true
      dirX = dx / d
      dirZ = dz / d
    }
    if (!found) {
      const out = Math.sign(ahead.x || 1)
      const l = Math.hypot(1, ahead.z * 0.4)
      dirX = out / l
      dirZ = (ahead.z * 0.4) / l
    }
    t.throw(dirX * speed, lift, dirZ * speed, 0.7)
  }

  /** Those waiting their turn string out along the aisle on either side of the player. */
  private lineUp() {
    const { rig } = this.d
    for (const end of [-1, 1]) {
      const waiting = this.foes
        .filter((f) => !f.person.limp && f !== this.target && f.end === end)
        .sort((a, b) => Math.abs(a.person.z - rig.position.z) - Math.abs(b.person.z - rig.position.z))
      waiting.forEach((f, i) => {
        this.goals.set(f, rig.position.z + end * (QUEUE.first + i * QUEUE.gap + (f.mood === 'flee' ? 1.1 : 0)))
      })
    }
  }

  private readonly goals = new Map<Foe, number>()

  private think(f: Foe, dt: number) {
    const { rig } = this.d
    const t = f.person
    f.quiet -= dt
    f.stunned -= dt
    const offset = t.z - rig.position.z
    if (Math.abs(offset) > 0.35) f.end = Math.sign(offset)
    if (t.limp) {
      f.wasLimp = true
      f.down += dt
      return
    }
    if (f.wasLimp) {
      t.yaw = turnTo(t, rig.position)
      t.z = clamp(t.z, -RING.z, RING.z)
    }
    f.down = 0
    f.moodLeft -= dt
    if (f.wasLimp || f.moodLeft <= 0) {
      f.wasLimp = false
      const h = this.hp(f)
      const left = h.hp / h.maxHp
      const next: Mood[] = left > 0.62 ? ['brace', 'taunt', 'brace'] : left > 0.28 ? ['flee', 'brace', 'cower'] : ['beg', 'flee', 'cower']
      f.setMood(pick(next.filter((m) => m !== f.mood)))
      if (f.quiet <= 0 && (f === this.target || Math.random() < 0.35)) this.speak(f, f.mood, 1.3)
    }
    if (f.stunned > 0) {
      t.yaw = swingTo(t.yaw, turnTo(t, rig.position), dt * 5)
      return
    }
    if (f === this.target) this.standGround(f, dt)
    else this.keepAway(f, dt)
  }

  /** Next in line: squares up, edges back, or bolts. */
  private standGround(f: Foe, dt: number) {
    const { rig } = this.d
    const t = f.person
    if (f.mood === 'flee') {
      if (Math.abs(t.z) > RING.z - 0.2 && Math.sign(t.z) === f.end) {
        f.setMood('cower')
        return
      }
      t.z += f.end * 2.5 * dt
      t.x += (Math.sign(t.x || 1) * 0.42 - t.x) * Math.min(1, dt * 3)
      t.yaw = swingTo(t.yaw, f.end > 0 ? 0 : Math.PI, dt * 9)
      return
    }
    t.pose = MOOD_POSE[f.mood]
    t.yaw = swingTo(t.yaw, turnTo(t, rig.position), dt * 8)
    const away = Math.atan2(t.x - rig.position.x, t.z - rig.position.z)
    const back = f.mood === 'brace' && Math.hypot(t.x - rig.position.x, t.z - rig.position.z) < 1.5 ? 0.45 : 0
    t.x = clamp(t.x + Math.sin(away) * back * dt, -RING.x, RING.x)
    t.z = clamp(t.z + Math.cos(away) * back * dt, -RING.z, RING.z)
  }

  private keepAway(f: Foe, dt: number) {
    const { rig } = this.d
    const t = f.person
    const goal = clamp(this.goals.get(f) ?? t.z, -RING.z, RING.z)
    const dz = goal - t.z
    const dx = f.lane * 0.36 - t.x
    const far = Math.hypot(dx, dz)
    // A little slack, so they do not shuffle after every step the player takes.
    const running = far > (t.pose === 'run' ? 0.12 : 0.55)
    if (running) {
      const step = Math.min(far, 2.7 * dt)
      t.x += (dx / far) * step
      t.z += (dz / far) * step
      t.pose = 'run'
      t.yaw = swingTo(t.yaw, Math.atan2(dx, dz), dt * 9)
      return
    }
    t.pose = f.mood === 'flee' ? 'cower' : MOOD_POSE[f.mood]
    t.yaw = swingTo(t.yaw, turnTo(t, rig.position), dt * 8)
  }

  private keepApart() {
    for (const [i, a] of this.foes.entries()) {
      if (a.person.limp) continue
      for (const b of this.foes.slice(i + 1)) {
        if (b.person.limp) continue
        const dx = b.person.x - a.person.x
        const dz = b.person.z - a.person.z
        const d = Math.hypot(dx, dz) || 0.01
        if (d >= ROOM) continue
        const push = ((ROOM - d) / d) * 0.25
        a.person.x = clamp(a.person.x - dx * push, -RING.x, RING.x)
        b.person.x = clamp(b.person.x + dx * push, -RING.x, RING.x)
        a.person.z = clamp(a.person.z - dz * push, -RING.z, RING.z)
        b.person.z = clamp(b.person.z + dz * push, -RING.z, RING.z)
      }
    }
  }

  /** Anyone still on their feet goes down when somebody comes flying into them. */
  private topple(f: Foe) {
    const { v } = f.person.body
    const n = J.pelvis * 3
    const speed = Math.hypot(v[n], v[n + 2])
    if (!f.person.limp || f.person.body.stick || speed < 3) return
    f.person.jointAt(J.pelvis, spot)
    if (spot.y < 0.45) return
    for (const o of this.foes) {
      if (o === f || o.person.limp || Math.hypot(o.person.x - spot.x, o.person.z - spot.z) > 0.42) continue
      o.person.throw(v[n] * 0.55, 1.9, v[n + 2] * 0.55, 0.5)
      o.person.flashFace('pain', 0.6)
      o.person.jointAt(J.chest, near)
      this.d.fx.impact(near, 0.7)
      this.d.sound.surface('seat', 6)
      this.speak(o, 'hurt', 0.9)
      for (const k of [n, n + 2]) v[k] *= 0.6
    }
  }

  private settleBody(f: Foe, dt: number) {
    const { fx, sound, rig } = this.d
    const t = f.person
    for (const e of t.update(dt)) {
      const close = Math.abs(e.z - rig.position.z) < 4
      if (close) sound.surface(e.type, e.speed)
      spot.set(e.x, e.y, e.z)
      const force = clamp(e.speed / 9, 0, 1)
      if ((e.type === 'pole' || e.type === 'window') && e.speed > 3) {
        fx.impact(spot, 0.4 + force)
        fx.say(e.type === 'pole' ? '匡' : '磅', spot.setY(spot.y + 0.4), 0.36)
        if (close) {
          this.freeze = Math.max(this.freeze, 0.06)
          rig.shake(0.35 + force * 0.4)
        }
        t.setFace('dazed')
      } else if (e.speed > 3 && (e.type === 'floor' || e.type === 'seat')) {
        fx.dust(spot)
        rig.shake(force * 0.35)
      }
    }
    this.topple(f)
    f.o.carry(dt)
  }
}
