import * as THREE from 'three'
import type { Nag } from './audio'
import { SEAT_X, looseSlipper, turnTo } from './cast'
import type { Expression } from './scene/face'
import { J } from './scene/joints'
import { seatZ } from './scene/layout'
import type { Person } from './scene/person'
import { type PoseName, biteAt } from './scene/poses'
import { phone, skewer, snackBag } from './scene/props'

export type OffenderId = 'uncle' | 'loud' | 'caller' | 'snacker' | 'backpack' | 'pole' | 'spreader' | 'shaker'
export type Seat = 'stand' | 'sit'
/** What reaches the player's own body. */
export type Touch = 'pack' | 'hand'
type LineKind = 'act' | 'idle' | 'recorded' | 'taunt' | 'brace' | 'flee' | 'cower' | 'beg' | 'hurt' | 'revive' | 'sendoff'
type Holding = 'face' | 'ear' | 'upright'

interface Look {
  pose: PoseName
  face: Expression
  hold?: Holding
}

export interface Place {
  x: number
  z: number
  yaw: number
  mirrored?: boolean
}

interface Spec {
  name: string
  crime: string
  /** What the arrow at the edge of the screen says. */
  alert: string
  idle: Look
  acting: Look
  prop?: 'phone' | 'bag'
  nag?: Nag
  smell?: 'feet' | 'food'
  /** 0..1, how far the mouth is open at this moment of the act. */
  mouth?: (t: number) => number
  lines: Record<LineKind, string[]>
}

const chatter = (t: number) => Math.max(0, Math.sin(t * 13) * 0.55 + Math.sin(t * 7.3) * 0.35) * (Math.sin(t * 1.7) > -0.6 ? 1 : 0)

export const OFFENDERS: Record<OffenderId, Spec> = {
  uncle: {
    name: '脫鞋阿伯', crime: '脫鞋，腳蹺到座椅上', alert: '有人脫鞋', smell: 'feet',
    idle: { pose: 'sit', face: 'idle' }, acting: { pose: 'feetUp', face: 'smug' },
    lines: {
      act: ['腳好痠，透透氣', '位子空著也是空著', '腳也要呼吸啊'],
      idle: ['看什麼看？', '我又沒怎樣', '坐個車而已，瞪什麼'],
      recorded: ['沒看過腳喔？', '少年仔，眼睛不要那麼大'],
      taunt: ['少年仔，你想怎樣？', '我搭捷運搭二十年了啦'],
      brace: ['我練過的喔！', '來啊，誰怕誰'],
      flee: ['司機！司機！', '不要追啦！'],
      cower: ['有話好說、有話好說', '腳放下來了啦！'],
      beg: ['對不起啦，我馬上穿', '我回去叫我太太罵我'],
      hurt: ['哎唷！', '啊我的腰！', '等等等等！', '我的假牙！'],
      revive: ['我⋯我還沒輸', '再來啊！'],
      sendoff: ['我的拖鞋還在車上！', '我還沒坐夠啦！'],
    },
  },
  loud: {
    name: '外放大嬸', crime: '影片開最大聲，全車一起聽', alert: '有人外放', prop: 'phone', nag: 'tune',
    idle: { pose: 'phone', face: 'idle', hold: 'face' }, acting: { pose: 'watch', face: 'laugh', hold: 'face' },
    mouth: (t) => Math.max(0, Math.sin(t * 1.5)) * (0.35 + 0.3 * Math.sin(t * 17)),
    lines: {
      act: ['哈哈哈哈，笑死我', '這個好好笑，你聽', '再看一次'],
      idle: ['我在看時間啦', '手機沒電了', '怎樣，我又沒出聲'],
      recorded: ['我又聽不到，開大聲一點怎樣', '好聽才放給大家聽'],
      taunt: ['耳機那麼貴，你買給我啊', '年輕人就是沒幽默感'],
      brace: ['我有在跳廣場舞的喔', '你敢！我開直播喔'],
      flee: ['救命喔！有人搶手機！', '不要過來！'],
      cower: ['我關靜音、我關靜音！', '小聲一點就是了嘛'],
      beg: ['我去買耳機，現在就買', '影片我刪掉好不好'],
      hurt: ['唉唷喂呀！', '我的頭髮！', '輕一點啦！', '不好笑了！'],
      revive: ['音量⋯調大！', '還沒播完呢！'],
      sendoff: ['我影片還沒看完！', '你給我記住喔喔喔！'],
    },
  },
  caller: {
    name: '電話業務', crime: '對著手機吼，全車都知道他的業績', alert: '有人講電話', prop: 'phone', nag: 'shout',
    idle: { pose: 'text', face: 'idle', hold: 'face' }, acting: { pose: 'call', face: 'shout', hold: 'ear' },
    mouth: chatter,
    lines: {
      act: ['喂？喂！聽得到嗎？', '三百萬！我說三百萬！', '我在捷運上，你說！'],
      idle: ['剛剛訊號不好', '我等一個很重要的電話', '有事嗎？'],
      recorded: ['我這通幾百萬的！', '你知道我一分鐘多少錢嗎'],
      taunt: ['先生，這個我們可以談', '你哪間公司的？'],
      brace: ['我請律師喔！', '我認識你們主管！'],
      flee: ['我先掛了！先掛了！', '這單不做了！'],
      cower: ['打八折！打八折！', '條件都可以談！'],
      beg: ['我改傳訊息，用打字的', '合約我撕掉，拜託'],
      hurt: ['喂！喂！', '我的業績！', '訊號⋯斷了⋯', '西裝很貴！'],
      revive: ['喂？我還在線上！', '再給我一次機會！'],
      sendoff: ['喂？我先下車一下！', '我的幾百萬啊啊！'],
    },
  },
  snacker: {
    name: '鹽酥雞男', crime: '車上吃鹽酥雞，加蒜加辣', alert: '有人吃東西', prop: 'bag', nag: 'munch', smell: 'food',
    idle: { pose: 'bag', face: 'idle', hold: 'upright' }, acting: { pose: 'eat', face: 'smug', hold: 'upright' },
    mouth: (t) => (biteAt(t) > 0.8 ? 0.6 : Math.max(0, Math.sin(t * 11)) * 0.18),
    lines: {
      act: ['剛炸好的，趁熱', '蒜頭多一點才香', '嗯～九層塔'],
      idle: ['我只是拿著而已', '沒有，我沒在吃', '這是要帶回家的'],
      recorded: ['我只吃一口！', '你要不要也來一塊'],
      taunt: ['餓肚子怎麼有力氣搭車', '香就香，還怕人聞'],
      brace: ['我手很油，你別碰我', '別逼我加辣喔'],
      flee: ['我的雞排！不是，我的命！', '救命，有人搶宵夜！'],
      cower: ['給你給你，整包給你！', '我收起來了！'],
      beg: ['我以後只在月台外面吃', '魷魚也給你'],
      hurt: ['噗！', '我的甜不辣！', '要吐了要吐了', '蒜頭跑到鼻子了！'],
      revive: ['我⋯補充熱量了', '還有一塊沒吃完！'],
      sendoff: ['我的鹽酥雞！', '九層塔還沒吃到！'],
    },
  },
  backpack: {
    name: '背包學生', crime: '大背包不拿下來，轉身就撞人', alert: '背包撞人',
    idle: { pose: 'straps', face: 'idle' }, acting: { pose: 'straps', face: 'smug' },
    lines: {
      act: ['欸，這站到了沒？', '是這邊開門嗎？', '等一下，我看一下'],
      idle: ['蛤？', '沒有啊', '我站好了耶'],
      recorded: ['蛤？有撞到喔？', '車廂很擠嘛'],
      taunt: ['你不會自己閃喔', '裡面是課本，很重耶'],
      brace: ['我背包很硬喔', '我學過三天跆拳道'],
      flee: ['老師！老師！', '我要遲到了！'],
      cower: ['我揹前面！我揹前面！', '好啦我拿下來'],
      beg: ['考卷不要跟我媽講', '我幫你背包包好不好'],
      hurt: ['喔！', '我的筆電！', '便當灑了啦！', '痛痛痛！'],
      revive: ['下課十分鐘⋯夠了', '再來一題！'],
      sendoff: ['我不是這站下啦！', '我的書包！'],
    },
  },
  pole: {
    name: '霸柱姐', crime: '整個人靠在柱子上，別人沒得扶', alert: '有人霸柱', prop: 'phone',
    idle: { pose: 'text', face: 'idle', hold: 'face' }, acting: { pose: 'lean', face: 'smug', hold: 'face' },
    lines: {
      act: ['站好久，靠一下', '這根剛剛好', '啊，舒服'],
      idle: ['我有靠嗎？', '我只是站在旁邊', '看我幹嘛'],
      recorded: ['柱子是大家的，也是我的', '你的手很擋耶'],
      taunt: ['你手不會自己拿開喔', '先靠先贏，懂嗎'],
      brace: ['我指甲剛做的，你試試看', '別碰我的柱子'],
      flee: ['柱子給你！給你！', '離我遠一點！'],
      cower: ['我站直了！我站直了！', '我扶吊環就好'],
      beg: ['整根都讓給你', '我幫你擦柱子好不好'],
      hurt: ['欸！', '我的指甲！', '頭髮勾到了！', '好了啦！'],
      revive: ['我⋯扶一下就好', '沒靠到柱子我不甘心'],
      sendoff: ['柱子！我的柱子！', '外面有柱子嗎？'],
    },
  },
  spreader: {
    name: '開腿大叔', crime: '雙腿大開，一人坐兩個位子', alert: '有人擠你', nag: 'sigh',
    idle: { pose: 'sit', face: 'idle' }, acting: { pose: 'spread', face: 'smug' },
    lines: {
      act: ['啊～這樣坐才舒服', '位子怎麼那麼窄', '腿長，沒辦法'],
      idle: ['我坐好好的', '腳收著呢，你看', '有什麼問題嗎'],
      recorded: ['男生就是這樣坐', '你可以坐過去一點啊'],
      taunt: ['我膝蓋不好，體諒一下', '位子又沒寫你名字'],
      brace: ['我年輕當過兵的', '來，讓你三招'],
      flee: ['我要去博愛座！', '有話坐下來說！'],
      cower: ['併攏了！併攏了！', '我坐一半就好！'],
      beg: ['以後我站著搭', '位子都給你躺'],
      hurt: ['唔！', '我的膝蓋！', '皮帶、皮帶斷了！', '哎呀我的腰！'],
      revive: ['休息夠了', '再開⋯一次腿'],
      sendoff: ['外面比較寬啦！', '我腳合起來了啦！'],
    },
  },
  shaker: {
    name: '抖腳青年', crime: '翹腳狂抖，鞋底蹭到你的褲子', alert: '有人抖腳', prop: 'phone', nag: 'rub',
    idle: { pose: 'phone', face: 'idle', hold: 'face' }, acting: { pose: 'crossed', face: 'smug', hold: 'face' },
    lines: {
      act: ['這關好難打', '再一場就好', '節奏來了'],
      idle: ['我沒抖啊', '你褲子本來就髒吧', '怎樣'],
      recorded: ['我這是在運動', '抖一下會怎樣'],
      taunt: ['你很閒喔', '我抖我的，你坐你的'],
      brace: ['我遊戲裡很強的', '來 PK 啊'],
      flee: ['斷線了斷線了！', '我先退隊！'],
      cower: ['不抖了！腳麻了！', '我把腳放下來！'],
      beg: ['褲子我幫你洗', '帳號送你好不好'],
      hurt: ['哇！', '扣血了扣血了', 'Lag 了啦！', '我的腳！'],
      revive: ['復活幣用掉了', '再開一場！'],
      sendoff: ['斷線了啦啊啊！', '腳不抖了啦！'],
    },
  },
}

export const COMMON: OffenderId[] = ['uncle', 'loud', 'caller', 'snacker']
const BY_SEAT: Record<Seat, OffenderId[]> = { stand: ['backpack', 'pole'], sit: ['spreader', 'shaker'] }

/** Everyone who misbehaves this ride, in the order they start. The first is always someone in plain view. */
export function castFor(seat: Seat, rng: () => number): OffenderId[] {
  const shuffled = <T>(list: readonly T[]) => {
    const out = [...list]
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1))
      ;[out[i], out[j]] = [out[j], out[i]]
    }
    return out
  }
  const [first, ...rest] = shuffled(COMMON)
  return [first, ...shuffled([...rest, ...BY_SEAT[seat]])]
}

const facingIn = -Math.PI / 2

/** Where each of them is this ride. A few trade places from one ride to the next. */
export function placesFor(rng: () => number): Record<OffenderId, Place> {
  const near = { x: SEAT_X, z: seatZ(2, 5), yaw: facingIn }
  const far = { x: SEAT_X, z: seatZ(1, 6), yaw: facingIn }
  const swap = rng() < 0.5
  const left = { x: -SEAT_X, z: seatZ(2, 2), yaw: -facingIn }
  const right = { x: -SEAT_X, z: seatZ(2, 4), yaw: -facingIn }
  const flip = rng() < 0.5
  return {
    uncle: { x: SEAT_X, z: seatZ(2, 2), yaw: facingIn },
    loud: swap ? near : far,
    snacker: swap ? far : near,
    caller: rng() < 0.5 ? { x: 0.5, z: 4.9, yaw: -2.2 } : { x: -0.28, z: 0, yaw: 0.35 },
    backpack: { x: -0.64, z: 3.18, yaw: Math.PI / 2 },
    pole: { x: 0.25, z: 2.04, yaw: -0.35, mirrored: true },
    // Each turns the bad side to the player.
    spreader: flip ? left : right,
    shaker: flip ? right : { ...left, mirrored: true },
  }
}

const WASHES = [[1, 1, 1], [0.86, 0.95, 1.06], [1.05, 0.93, 0.84], [0.88, 1.03, 0.9]] as const
const pick = <T>(list: readonly T[], rng = Math.random) => list[Math.floor(rng() * list.length)]

const palm = new THREE.Vector3()
const head = new THREE.Vector3()
const x = new THREE.Vector3()
const y = new THREE.Vector3()
const z = new THREE.Vector3()
const basis = new THREE.Matrix4()
const flat = new THREE.Quaternion()

/** One rude passenger: what they do in their seat, what they hold, and what they say about it. */
export class Offender {
  acting = false
  onTouch: (kind: Touch) => void = () => {}
  protected place: Place = { x: 0, z: 0, yaw: 0 }
  protected clock = 0
  private innocent = 0
  private prop: THREE.Object3D | null = null
  private pick: THREE.Object3D | null = null
  private falling: { speed: THREE.Vector3; spin: number } | null = null
  readonly spec: Spec

  constructor(readonly id: OffenderId, readonly person: Person, protected readonly scene: THREE.Object3D) {
    this.spec = OFFENDERS[id]
    if (this.spec.prop === 'phone') this.prop = phone()
    if (this.spec.prop === 'bag') {
      this.prop = snackBag()
      this.pick = skewer()
      scene.add(this.pick)
    }
    if (this.prop) scene.add(this.prop)
  }

  get name() {
    return this.spec.name
  }

  say(kind: LineKind) {
    return pick(this.spec.lines[kind])
  }

  show(on: boolean) {
    this.person.group.visible = on
    if (this.prop) this.prop.visible = on
    if (this.pick) this.pick.visible = false
  }

  sitDown(place: Place, rng: () => number) {
    const p = this.person
    this.place = place
    this.clock = 0
    this.falling = null
    Object.assign(p, { x: place.x, y: 0, z: place.z, yaw: place.yaw, mirrored: place.mirrored ?? false, lookYaw: 0, lookPitch: 0 })
    const [r, g, b] = pick(WASHES, rng)
    p.dye(r, g, b)
    this.act(false)
    this.show(true)
    p.settle()
    this.carry()
  }

  act(on: boolean) {
    this.acting = on
    this.innocent = 0
    this.clock = 0
    const look = on ? this.spec.acting : this.spec.idle
    this.person.pose = look.pose
    this.person.setFace(look.face)
    this.person.face.talk = 0
  }

  /** Caught looking harmless: whistles at the ceiling for a moment. */
  playInnocent() {
    this.innocent = 1.7
  }

  /** The fight is on: up on their feet, whatever they held goes on the floor. */
  rise() {
    this.act(false)
    this.person.mirrored = false
    this.person.lookYaw = this.person.lookPitch = 0
    if (this.pick) this.pick.visible = false
    if (this.prop?.visible) this.falling = { speed: new THREE.Vector3(-Math.sign(this.person.x) * 0.5, 1.1, 0.3), spin: 5 + Math.random() * 4 }
  }

  /** Only one of them has a slipper to lose. */
  loseSlipper() {}

  /** watched is where to look back at whoever is staring, or null. */
  update(dt: number, watched: THREE.Vector3 | null) {
    const p = this.person
    this.clock += dt
    let yaw = 0
    let pitch = 0
    if (this.innocent > 0) {
      this.innocent -= dt
      yaw = 0.55
      pitch = -0.42
    } else if (watched) yaw = THREE.MathUtils.clamp(turnTo(p, watched) - p.yaw, -0.7, 0.7) * (this.acting ? 0.6 : 1)
    p.lookYaw += (yaw - p.lookYaw) * Math.min(1, dt * 5)
    p.lookPitch += (pitch - p.lookPitch) * Math.min(1, dt * 5)
    p.face.talk = this.acting && this.spec.mouth ? this.spec.mouth(this.clock) : 0
    p.update(dt)
  }

  /** Puts what they hold where the hand has gone, or lets it fall. Call after the body has moved. */
  carry(dt = 0) {
    const { prop } = this
    if (!prop?.visible) return
    if (this.falling) {
      const { speed } = this.falling
      if (prop.position.y <= 0.02 && speed.y < 0) return
      speed.y -= 9 * dt
      prop.position.addScaledVector(speed, dt)
      if (prop.position.y > 0.35) prop.rotateX(this.falling.spin * dt)
      else prop.quaternion.slerp(flat.setFromAxisAngle(x.set(1, 0, 0), -Math.PI / 2), Math.min(1, dt * 14))
      prop.position.y = Math.max(this.spec.prop === 'bag' ? 0.045 : 0.008, prop.position.y)
      if (prop.position.y <= 0.05) speed.set(0, -1, 0)
      return
    }
    const p = this.person
    const hold = (this.acting ? this.spec.acting : this.spec.idle).hold
    p.jointAt(J.head, head)
    if (hold === 'upright') {
      p.bones.palmAt('l', prop.position)
      p.bones.palmAt('r', palm)
      // Between the hands while it rests in the lap.
      if (!this.acting) prop.position.lerp(palm, 0.5)
      prop.position.y += 0.03
      prop.rotation.set(0, p.yaw, 0)
      this.poke(palm)
      return
    }
    p.bones.palmAt(p.mirrored ? 'l' : 'r', palm)
    z.subVectors(head, palm).normalize()
    if (hold === 'ear') {
      // Flat against the cheek, mouthpiece forward.
      y.set(-Math.sin(p.yaw) * 0.45, 0.9, -Math.cos(p.yaw) * 0.45)
      z.y = 0
    } else y.set(0, 1, 0)
    x.crossVectors(y, z).normalize()
    if (hold === 'ear') z.crossVectors(x, y.normalize())
    else y.crossVectors(z, x)
    prop.quaternion.setFromRotationMatrix(basis.makeBasis(x, y, z))
    prop.position.copy(palm).addScaledVector(z, 0.012).addScaledVector(y, hold === 'ear' ? 0 : 0.03)
  }

  /** The bamboo pick: down in the bag, then up to the mouth with something on it. */
  private poke(hand: THREE.Vector3) {
    const { pick } = this
    if (!pick) return
    pick.visible = this.acting
    if (!this.acting) return
    const k = biteAt(this.clockOfPose())
    y.copy(head).setY(head.y - 0.03).sub(hand).normalize()
    x.copy(this.prop!.position).sub(hand).normalize()
    y.lerp(x, 1 - k).normalize()
    pick.quaternion.setFromUnitVectors(x.set(0, 1, 0), y)
    pick.position.copy(hand)
    pick.children[1].visible = k > 0.02 && this.rising()
  }

  private last = 0
  private up = true

  /** Loaded on the way up, bare on the way down. */
  private rising() {
    const k = biteAt(this.clockOfPose())
    if (k > this.last + 1e-4) this.up = true
    else if (k < this.last - 1e-4) this.up = false
    this.last = k
    return this.up
  }

  private clockOfPose() {
    return this.person.time
  }
}

/** Takes his slippers off and leaves them in the aisle. */
class Uncle extends Offender {
  private readonly worn: THREE.Object3D[]
  private readonly floor = new THREE.Group()

  constructor(id: OffenderId, person: Person, scene: THREE.Object3D) {
    super(id, person, scene)
    const names = ['slipper-l', 'slipper-r']
    this.worn = names.map((n) => person.group.getObjectByName(n)!)
    this.floor.add(...names.map((n) => looseSlipper(person.group, n)))
    scene.add(this.floor)
  }

  override show(on: boolean) {
    super.show(on)
    this.floor.visible = on
  }

  override act(on: boolean) {
    super.act(on)
    this.barefoot(on)
  }

  override rise() {
    super.rise()
    this.barefoot(true)
  }

  private barefoot(on: boolean) {
    for (const w of this.worn) w.visible = !on
    this.floor.children.forEach((s, i) => {
      s.visible = on
      s.position.set(0.66 + i * 0.07, 0.002, this.place.z - 0.12 + i * 0.2)
      s.rotation.y = -Math.PI / 2 + (i ? 0.5 : -0.25)
    })
  }

  override loseSlipper() {
    this.floor.children[1].visible = false
  }
}

/** Keeps turning round to look for the station, bag and all. */
class Backpacker extends Offender {
  private side = 1

  override act(on: boolean) {
    super.act(on)
    this.side = 1
  }

  override update(dt: number, watched: THREE.Vector3 | null) {
    if (this.acting) {
      // Swings between one door and the other; the bag passes the player's face on the way.
      const swing = Math.tanh(3.2 * Math.cos(this.clock * 2.5))
      this.person.yaw = this.place.yaw * swing
      const side = Math.sign(swing)
      if (side !== this.side) {
        this.side = side
        this.onTouch('pack')
      }
    } else this.person.yaw += (this.place.yaw - this.person.yaw) * Math.min(1, dt * 5)
    super.update(dt, watched)
  }
}

/** Settles her whole weight on the pole, and on the hand that was there first. */
class PoleHog extends Offender {
  private pressed = 0

  override act(on: boolean) {
    super.act(on)
    this.pressed = 0
  }

  override update(dt: number, watched: THREE.Vector3 | null) {
    if (this.acting && this.pressed < 3 && this.clock > 0.3 + this.pressed * 1.7) {
      this.pressed++
      this.onTouch('hand')
    }
    super.update(dt, watched)
  }
}

export function createOffender(id: OffenderId, person: Person, scene: THREE.Object3D): Offender {
  const Kind = { uncle: Uncle, backpack: Backpacker, pole: PoleHog }[id as string] ?? Offender
  return new Kind(id, person, scene)
}
