import * as THREE from 'three'
import type { Seat } from './offenders'
import type { Standing } from './rules/rank'

type Child = Node | string

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  e.append(...children)
  return e
}

function button(cls: string, label: string, on: () => void) {
  const b = el('button', cls, label)
  b.type = 'button'
  b.addEventListener('click', on)
  return b
}

export interface LedgerRow {
  name: string
  crime: string
  recorded: boolean
  handled: boolean
}

export interface Result {
  standing: Standing
  score: number
  best: number
  isBest: boolean
  combo: number
  seat: Seat
  rows: LedgerRow[]
}

interface Bubble {
  node: HTMLElement
  owner: string
  left: number
}

const v = new THREE.Vector3()

/** All on-screen text and controls, drawn as HTML over the canvas. */
export class Hud {
  readonly stick = el('div', 'stick')
  readonly knob = el('i')
  readonly kick = button('kick', '踢', () => {})
  private readonly veil = el('div', 'veil')
  private readonly lines = el('div', 'lines')
  private readonly flash = el('div', 'flash')
  private readonly station = el('b')
  private readonly ledger = el('span', 'ledger')
  private readonly soundButton: HTMLButtonElement
  private readonly rageBar = el('i')
  private readonly rage = el('div', 'rage', el('b', '', '怒氣'), el('div', 'track', this.rageBar))
  private readonly reticle = el('div', 'reticle', el('i'))
  private readonly pointers = { left: el('div', 'pointer left'), right: el('div', 'pointer right') }
  private readonly hint = el('div', 'hint')
  private readonly fight = el('div', 'fight')
  private readonly clock = el('b', 'clock')
  private readonly hpBar = el('i')
  private readonly hpName = el('span')
  private readonly score = el('span', 'score')
  private readonly combo = el('div', 'combo')
  private readonly comboCount = el('b')
  private readonly banner = el('div', 'banner')
  private readonly shout = el('div', 'shout')
  private readonly bubbles = el('div', 'bubbles')
  private readonly marks = new Map<string, HTMLElement>()
  private readonly markLayer = el('div', 'marks')
  private readonly pips = el('div', 'pips')
  private readonly panel = el('div', 'panel')
  private readonly live: Bubble[] = []
  private hintTimer = 0
  private bannerTimer = 0

  constructor(root: HTMLElement, onMute: () => void) {
    this.soundButton = button('sound', '', onMute)
    this.stick.append(this.knob)
    this.combo.append(this.comboCount, el('span', '', '連擊'))
    this.fight.append(
      el('div', 'top', this.clock, el('div', 'hp', this.hpName, el('div', 'track', this.hpBar)), this.pips, this.score),
      this.combo, this.stick, this.kick,
    )
    root.append(
      this.veil, this.lines, this.bubbles, this.markLayer, this.reticle, this.pointers.left, this.pointers.right,
      el('header', 'sign', el('span', '', '下一站'), this.station, this.ledger),
      this.rage, this.fight, this.hint, this.banner, this.shout, this.flash, this.panel, this.soundButton,
    )
    this.setSound(false)
  }

  private mode(name: string) {
    document.body.dataset.mode = name
  }

  setTouch(touch: boolean) {
    document.body.classList.toggle('touch', touch)
  }

  setSound(muted: boolean) {
    this.soundButton.textContent = muted ? '靜音中' : '聲音開'
    this.soundButton.setAttribute('aria-label', muted ? '開啟聲音' : '關閉聲音')
    this.soundButton.classList.toggle('off', muted)
  }

  private show(...children: Child[]) {
    this.panel.replaceChildren(el('div', 'card', ...children))
    this.panel.classList.add('open')
  }

  hidePanel() {
    this.panel.classList.remove('open')
    this.panel.replaceChildren()
  }

  loading(done: number) {
    this.mode('loading')
    const bar = el('i')
    bar.style.transform = `scaleX(${done})`
    this.show(el('p', 'over', '列車進站中'), el('h2', '', '請在黃線後等候'), el('div', 'track arriving', bar))
  }

  failed() {
    this.show(el('h2', '', '列車沒來'), el('p', 'lead', '人物或車廂沒有載完。檢查網路後重新整理。'),
      el('div', 'choices', button('go', '重新整理', () => location.reload())))
  }

  title(onStart: (seat: Seat) => void) {
    this.mode('title')
    this.banner.classList.remove('on')
    this.setLastKick(false)
    this.show(
      el('p', 'over', '忍一時　越想越氣'),
      el('h1', '', '捷運忍者'),
      el('p', 'lead', '乖乖搭車。誰沒禮貌就瞪誰，記在帳上。忍到爆發，一次算清。'),
      el('div', 'choices',
        button('go', '站著搭', () => onStart('stand')),
        button('go', '坐著搭', () => onStart('sit')),
      ),
    )
  }

  askSound(onAnswer: (sound: boolean) => void) {
    this.show(
      el('h2', '', '有戴耳機嗎？'),
      el('div', 'choices',
        button('go', '有，開聲音', () => onAnswer(true)),
        button('go quiet', '沒有，靜音', () => onAnswer(false)),
      ),
      el('p', 'small', '外放的話，你就是下一個白目。'),
    )
  }

  pause(onResume: () => void, onQuit: () => void) {
    this.show(
      el('h2', '', '暫停'),
      el('div', 'choices', button('go', '繼續搭車', onResume), button('go quiet', '回標題', onQuit)),
    )
  }

  ride(station: string) {
    this.mode('ride')
    this.hidePanel()
    this.station.textContent = station
  }

  setLedger(count: number, total: number) {
    this.ledger.textContent = `帳本 ${count}/${total}`
  }

  popLedger() {
    this.ledger.classList.remove('pop')
    void this.ledger.offsetWidth
    this.ledger.classList.add('pop')
  }

  setRage(value: number) {
    this.rageBar.style.transform = `scaleX(${value})`
    this.rage.classList.toggle('hot', value > 0.7)
    this.veil.style.opacity = String(Math.max(0, (value - 0.6) / 0.4) * 0.85)
  }

  setStare(progress: number, on: boolean) {
    this.reticle.style.setProperty('--p', String(progress))
    this.reticle.classList.toggle('on', on)
  }

  /** What to turn toward on either side, or null for nothing there. */
  point(texts: Record<'left' | 'right', string | null>) {
    for (const s of ['left', 'right'] as const) {
      const text = texts[s]
      this.pointers[s].classList.toggle('on', text !== null)
      if (text !== null && this.pointers[s].textContent !== text) this.pointers[s].textContent = text
    }
  }

  tip(text: string, seconds: number) {
    this.hint.textContent = text
    this.hint.classList.add('on')
    this.hintTimer = seconds
  }

  burst() {
    this.mode('burst')
    this.hint.classList.remove('on')
    this.point({ left: null, right: null })
  }

  shoutOut(char: string) {
    const b = el('b', '', char)
    this.shout.append(b)
  }

  clearShout() {
    this.shout.replaceChildren()
  }

  brawl() {
    this.mode('brawl')
    this.setCombo(0)
    this.veil.style.opacity = '0.22'
  }

  /** Pulling in: only the banner, the hint and a way to kick stay up. */
  arrive() {
    this.mode('arrive')
    this.setCombo(0)
    this.setKickReady(true)
    this.hint.classList.remove('on')
    this.veil.style.opacity = '0'
  }

  /** Time for the last kick, or it has been given. */
  setLastKick(on: boolean, how = '') {
    this.kick.classList.toggle('last', on)
    if (on) this.tip(how, 9)
    else this.hint.classList.remove('on')
  }

  setClock(seconds: number) {
    this.clock.textContent = String(Math.ceil(seconds))
    this.clock.classList.toggle('low', seconds <= 5)
  }

  setHp(name: string, ratio: number) {
    this.hpName.textContent = name
    this.hpBar.style.transform = `scaleX(${ratio})`
  }

  /** One dot per offender, struck out once dealt with. */
  setPips(states: ('up' | 'down')[]) {
    while (this.pips.children.length < states.length) this.pips.append(el('i'))
    while (this.pips.children.length > states.length) this.pips.lastChild!.remove()
    states.forEach((s, i) => this.pips.children[i].classList.toggle('down', s === 'down'))
  }

  setScore(score: number) {
    this.score.textContent = Math.round(score).toLocaleString('en-US')
  }

  setKickReady(ready: boolean) {
    this.kick.classList.toggle('wait', !ready)
  }

  setCombo(n: number) {
    this.combo.classList.toggle('on', n >= 2)
    if (n < 2) return
    this.comboCount.textContent = String(n)
    this.combo.style.setProperty('--heat', String(Math.min(1, n / 40)))
    this.comboCount.classList.remove('pop')
    void this.comboCount.offsetWidth
    this.comboCount.classList.add('pop')
  }

  announce(text: string, seconds = 1.3) {
    this.banner.textContent = text
    this.banner.classList.remove('on')
    void this.banner.offsetWidth
    this.banner.classList.add('on')
    this.bannerTimer = seconds
  }

  hitFlash(strength: number) {
    this.flash.animate([{ opacity: strength }, { opacity: 0 }], { duration: 110 })
    this.lines.animate([{ opacity: strength * 1.4 }, { opacity: 0 }], { duration: 170 })
  }

  /** Waking up: the whole view clears from white. */
  whiteOut() {
    this.flash.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 700, easing: 'ease-out' })
  }

  /** most limits how many may talk at once; the oldest gives way. */
  say(owner: string, text: string, seconds: number, most = 4) {
    this.hush(owner)
    while (this.live.length >= most) this.hush(this.live[0].owner)
    const node = el('div', 'bubble', text)
    this.bubbles.append(node)
    this.live.push({ node, owner, left: seconds })
  }

  hush(owner: string) {
    for (const b of this.live.filter((x) => x.owner === owner)) {
      b.node.remove()
      this.live.splice(this.live.indexOf(b), 1)
    }
  }

  /** Keeps bubbles over their speakers and the red mark over everyone on the ledger. headOf returns null when someone has left. */
  place(camera: THREE.Camera, headOf: (owner: string, out: THREE.Vector3) => THREE.Vector3 | null, marked: string[], dt: number) {
    const w = innerWidth
    const h = innerHeight
    const project = (owner: string, lift: number) => {
      const at = headOf(owner, v)
      if (!at) return null
      at.y += lift
      at.project(camera)
      return at.z < 1 ? { x: (at.x * 0.5 + 0.5) * w, y: (-at.y * 0.5 + 0.5) * h } : null
    }
    const roof = ['brawl', 'arrive'].includes(document.body.dataset.mode!) ? 150 : 74
    const taken: { x: number; y: number; half: number; tall: number }[] = []
    for (const b of [...this.live]) {
      b.left -= dt
      if (b.left <= 0) {
        this.hush(b.owner)
        continue
      }
      const at = project(b.owner, 0.34)
      const seen = at !== null && at.x > -60 && at.x < w + 60
      b.node.style.visibility = seen ? 'visible' : 'hidden'
      if (!seen) continue
      const half = b.node.offsetWidth / 2 + 10
      const x = Math.min(w - half, Math.max(half, at.x))
      const tall = b.node.offsetHeight
      const top = tall + Math.min(roof, h * 0.3)
      let y = Math.min(h * 0.7, Math.max(top, at.y))
      // Two people close together: the later one speaks from above, or from below where there is no room.
      for (const o of taken) {
        if (Math.abs(o.x - x) > o.half + half - 14 || y - tall > o.y + 8 || y < o.y - o.tall - 8) continue
        y = o.y - o.tall - 12 >= top ? o.y - o.tall - 12 : o.y + tall + 12
      }
      taken.push({ x, y, half, tall })
      b.node.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`
      b.node.style.setProperty('--tail', `${Math.max(-half + 26, Math.min(half - 26, at.x - x))}px`)
    }
    for (const [owner, node] of this.marks) if (!marked.includes(owner)) node.classList.remove('on')
    for (const owner of marked) {
      let node = this.marks.get(owner)
      if (!node) {
        node = el('div', 'mark', '帳')
        this.marks.set(owner, node)
        this.markLayer.append(node)
      }
      const at = project(owner, 0.24)
      const seen = at !== null && at.x > -40 && at.x < w + 40
      node.classList.toggle('on', seen)
      if (at && seen) node.style.transform = `translate(${at.x}px, ${Math.max(70, at.y)}px) translate(-50%, -100%)`
    }
    this.tick(dt)
  }

  private tick(dt: number) {
    if (this.hintTimer > 0 && (this.hintTimer -= dt) <= 0) this.hint.classList.remove('on')
    if (this.bannerTimer > 0 && (this.bannerTimer -= dt) <= 0) this.banner.classList.remove('on')
  }

  clearBubbles() {
    for (const b of this.live) b.node.remove()
    this.live.length = 0
    for (const node of this.marks.values()) node.classList.remove('on')
  }

  result(r: Result, onAgain: () => void, onSwitch: () => void) {
    this.mode('result')
    this.clearBubbles()
    this.banner.classList.remove('on')
    this.hint.classList.remove('on')
    this.veil.style.opacity = '0'
    const list = el('ul', 'book', ...r.rows.map((row) =>
      el('li', '',
        el('div', '', el('b', '', row.name), ...(row.recorded ? [el('u', '', '帳')] : []), el('span', '', row.crime)),
        el('em', row.handled ? 'done' : 'missed', row.handled ? '已處理' : '漏網'),
      ),
    ))
    const other = r.seat === 'stand' ? '換坐著' : '換站著'
    const { name, remark, next } = r.standing
    this.show(
      el('div', 'rank',
        el('div', '', el('p', 'over', '這一班的你'), el('h2', next ? '' : 'top', name)),
        el('p', 'small', remark, el('br'), next ? `再 ${next.short.toLocaleString('en-US')} 分就是「${next.name}」` : '沒有更高的稱號了'),
      ),
      el('div', 'sums',
        el('div', '', el('span', '', '分數'), el('b', '', r.score.toLocaleString('en-US'))),
        el('div', '', el('span', '', '最高連擊'), el('b', '', String(r.combo))),
        el('div', '', el('span', '', r.isBest ? '新紀錄' : '最佳分數'), el('b', '', r.best.toLocaleString('en-US'))),
      ),
      list,
      el('p', 'lead', `叮咚。你睜開眼，還是乖乖${r.seat === 'stand' ? '站著' : '坐著'}，什麼也沒發生。`),
      el('div', 'choices', button('go', '再搭一班', onAgain), button('go quiet', other, onSwitch)),
    )
  }
}
