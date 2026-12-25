import * as THREE from 'three'
import { FONT, canvasTexture, radialTexture } from './textures'

interface Mote {
  sprite: THREE.Sprite
  velocity: THREE.Vector3
  gravity: number
  life: number
  span: number
  size: number
  grow: number
  spin: number
  alpha: number
}

type Kind = 'drop' | 'puff' | 'stink' | 'steam' | 'flash'
export type Word = '啪' | '碰' | '咚' | '轟' | '匡' | '磅'

/** A camera-flash pop with a few thin rays: gone before it can hide the face. */
function flash() {
  return canvasTexture(128, 128, (g) => {
    g.translate(64, 64)
    const glow = g.createRadialGradient(0, 0, 0, 0, 0, 40)
    glow.addColorStop(0, 'rgba(255,250,235,0.95)')
    glow.addColorStop(0.3, 'rgba(255,240,205,0.4)')
    glow.addColorStop(1, 'rgba(255,230,180,0)')
    g.fillStyle = glow
    g.fillRect(-64, -64, 128, 128)
    g.fillStyle = 'rgba(255,248,230,0.75)'
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + (i % 3) * 0.2
      const r = 34 + ((i * 17) % 28)
      g.beginPath()
      g.moveTo(Math.cos(a + 0.05) * 12, Math.sin(a + 0.05) * 12)
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r)
      g.lineTo(Math.cos(a - 0.05) * 12, Math.sin(a - 0.05) * 12)
      g.fill()
    }
  })
}

/** A few wavering lines, like heat off a road. */
function vapour(colour: string) {
  return canvasTexture(128, 128, (g) => {
    g.filter = 'blur(3px)'
    g.lineCap = 'round'
    for (let i = 0; i < 3; i++) {
      const x = 40 + i * 24
      g.beginPath()
      for (let y = 112 - i * 6; y >= 18 + i * 8; y -= 4) g.lineTo(x + Math.sin(y * 0.09 + i * 1.7) * 9, y)
      g.lineWidth = 7 - i
      g.strokeStyle = colour
      g.stroke()
    }
  })
}

const WORDS: Record<Word, string> = { 啪: '#ffffff', 碰: '#ffffff', 咚: '#ffffff', 轟: '#ffd83d', 匡: '#dfeefb', 磅: '#ffffff' }

function word(text: Word) {
  return canvasTexture(256, 256, (g) => {
    g.translate(128, 128)
    g.transform(1, -0.1, -0.16, 1, 0, 0)
    g.font = `900 176px ${FONT}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.lineJoin = 'round'
    g.lineWidth = 20
    g.strokeStyle = '#17110f'
    g.strokeText(text, 0, 8)
    g.fillStyle = WORDS[text]
    g.fillText(text, 0, 8)
  })
}

const POOL = 80

/** Sprites for the pop of a blow, sweat, dust, smell and the odd sound word. */
export class Fx {
  readonly group = new THREE.Group()
  private readonly motes: Mote[] = []
  private readonly textures: Record<Kind, THREE.Texture>
  private readonly words = new Map<Word, THREE.Texture>()
  private next = 0

  constructor(renderer: THREE.WebGLRenderer) {
    this.textures = {
      flash: flash(),
      drop: radialTexture('rgba(240,248,255,0.95)', 'rgba(200,220,235,0)'),
      puff: radialTexture('rgba(222,216,204,0.7)', 'rgba(222,216,204,0)'),
      stink: vapour('rgba(196, 204, 120, 0.8)'),
      steam: vapour('rgba(255, 236, 205, 0.85)'),
    }
    for (const w of Object.keys(WORDS) as Word[]) this.words.set(w, word(w))
    for (const t of [...Object.values(this.textures), ...this.words.values()]) renderer.initTexture(t)
    for (let i = 0; i < POOL; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, toneMapped: false }))
      sprite.visible = false
      this.group.add(sprite)
      this.motes.push({ sprite, velocity: new THREE.Vector3(), gravity: 0, life: 0, span: 1, size: 1, grow: 0, spin: 0, alpha: 1 })
    }
  }

  private spawn(map: THREE.Texture, at: THREE.Vector3, o: Partial<Omit<Mote, 'sprite' | 'velocity'>> & { v?: [number, number, number]; front?: boolean; turn?: number }) {
    const m = this.motes[this.next]
    this.next = (this.next + 1) % POOL
    const { sprite } = m
    sprite.material.map = map
    sprite.material.rotation = o.turn ?? Math.random() * 6
    sprite.material.depthTest = !o.front
    sprite.renderOrder = o.front ? 20 : 5
    sprite.material.needsUpdate = true
    sprite.position.copy(at)
    sprite.visible = true
    m.velocity.set(...(o.v ?? [0, 0, 0]))
    m.gravity = o.gravity ?? 0
    m.span = m.life = o.span ?? 0.4
    m.size = o.size ?? 0.1
    m.grow = o.grow ?? 0
    m.spin = o.spin ?? 0
    m.alpha = o.alpha ?? 1
  }

  /** power runs from 0 to about 1.4. Sweat flies off along the way the blow was going. */
  impact(at: THREE.Vector3, power: number, along?: THREE.Vector3) {
    this.spawn(this.textures.flash, at, { span: 0.075, size: 0.16 + power * 0.16, grow: 0.8, alpha: 0.8, front: true })
    this.spawn(this.textures.puff, at, { span: 0.28, size: 0.12 + power * 0.1, grow: 1.6, alpha: 0.22 })
    const n = Math.round(4 + power * 8)
    for (let i = 0; i < n; i++) {
      const s = 0.6 + Math.random() * 1.7 * (0.6 + power)
      const a = Math.random() * Math.PI * 2
      this.spawn(this.textures.drop, at, {
        v: [Math.cos(a) * s * 0.7 + (along?.x ?? 0) * s, 0.4 + Math.random() * 1.7, Math.sin(a) * s * 0.7 + (along?.z ?? 0) * s],
        gravity: 9, span: 0.3 + Math.random() * 0.25, size: 0.012 + Math.random() * 0.014, alpha: 0.9,
      })
    }
  }

  dust(at: THREE.Vector3) {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2
      this.spawn(this.textures.puff, at, { v: [Math.cos(a) * 0.9, 0.35, Math.sin(a) * 0.9], span: 0.45, size: 0.2, grow: 1.2, alpha: 0.32 })
    }
  }

  /** Bad feet, or with food set, hot oil and garlic. */
  stink(at: THREE.Vector3, food = false) {
    this.spawn(food ? this.textures.steam : this.textures.stink, at, {
      v: [(Math.random() - 0.5) * 0.12, 0.2 + Math.random() * 0.08, (Math.random() - 0.5) * 0.12],
      span: 1.7, size: 0.17, grow: 0.5, alpha: 0.32, turn: (Math.random() - 0.5) * 0.4, spin: 0,
    })
  }

  say(text: Word, at: THREE.Vector3, size: number) {
    this.spawn(this.words.get(text)!, at, {
      v: [(Math.random() - 0.5) * 0.5, 0.75, (Math.random() - 0.5) * 0.5],
      span: 0.5, size, front: true, turn: (Math.random() - 0.5) * 0.5, spin: 0,
    })
  }

  update(dt: number) {
    for (const m of this.motes) {
      if (m.life <= 0) continue
      m.life -= dt
      if (m.life <= 0) {
        m.sprite.visible = false
        continue
      }
      const age = 1 - m.life / m.span
      m.velocity.y -= m.gravity * dt
      m.sprite.position.addScaledVector(m.velocity, dt)
      m.sprite.material.rotation += m.spin * dt
      const pop = m.grow ? 1 + m.grow * age : age < 0.18 ? 0.4 + (age / 0.18) * 0.85 : 1.25 - Math.min(1, (age - 0.18) * 4) * 0.25
      m.sprite.scale.setScalar(m.size * pop)
      m.sprite.material.opacity = m.alpha * (age > 0.6 ? 1 - (age - 0.6) / 0.4 : m.span > 1 ? Math.min(1, age * 5) : 1)
    }
  }
}
