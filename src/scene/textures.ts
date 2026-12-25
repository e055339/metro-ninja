import * as THREE from 'three'

export const FONT = '"PingFang TC","Noto Sans TC","Noto Sans CJK TC","Microsoft JhengHei",sans-serif'

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void

export function canvasTexture(w: number, h: number, draw: Draw): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d')!, w, h)
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** Small deterministic generator, so the car looks the same on every load. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Flecked vinyl, or with tiled set, polished stone in 60 cm squares, two across. */
export function floorTexture(tiled = false) {
  const t = canvasTexture(512, 512, (g, w, h) => {
    const r = seeded(7)
    g.fillStyle = '#c3c6bf'
    g.fillRect(0, 0, w, h)
    const flecks = ['#b2b6af', '#d3d6cf', '#a5aaa4', '#cdd0c8', '#b9c2bf']
    for (let i = 0; i < 4200; i++) {
      g.fillStyle = flecks[Math.floor(r() * flecks.length)]
      g.globalAlpha = 0.35 + r() * 0.5
      const s = 0.8 + r() * 2.4
      g.fillRect(r() * w, r() * h, s, s * (0.5 + r()))
    }
    g.globalAlpha = 1
    if (!tiled) return
    for (const [x, y, shade] of [[0, 0, 0.05], [256, 256, 0.03], [256, 0, 0]] as const) {
      g.fillStyle = `rgba(20,24,26,${shade})`
      g.fillRect(x, y, 256, 256)
    }
    g.fillStyle = 'rgba(40,42,42,0.75)'
    for (const at of [0, 256]) {
      g.fillRect(at, 0, 2, h)
      g.fillRect(0, at, w, 2)
    }
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

/** One 30 cm warning tile: five by five studs. */
export function tactileTexture() {
  const t = canvasTexture(256, 256, (g, w) => {
    g.fillStyle = '#dfa51a'
    g.fillRect(0, 0, w, w)
    g.strokeStyle = 'rgba(70,45,0,0.5)'
    g.strokeRect(0, 0, w, w)
    const step = w / 5
    for (let i = 0; i < 25; i++) {
      const x = (i % 5 + 0.5) * step
      const y = (Math.floor(i / 5) + 0.5) * step
      const dome = g.createRadialGradient(x - 4, y - 4, 1, x, y, 15)
      dome.addColorStop(0, '#ffd968')
      dome.addColorStop(0.7, '#e0a413')
      dome.addColorStop(1, '#8a5f05')
      g.fillStyle = dome
      g.beginPath()
      g.arc(x, y, 14, 0, 7)
      g.fill()
    }
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

export function brushedTexture() {
  const t = canvasTexture(256, 256, (g, w, h) => {
    const r = seeded(3)
    g.fillStyle = '#c8c8c8'
    g.fillRect(0, 0, w, h)
    for (let i = 0; i < 900; i++) {
      const v = Math.floor(170 + r() * 80)
      g.fillStyle = `rgba(${v},${v},${v},0.25)`
      g.fillRect(r() * w - 60, r() * h, 60 + r() * 200, 0.7)
    }
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

function fitText(g: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, size: number, weight = 800) {
  let s = size
  do {
    g.font = `${weight} ${s}px ${FONT}`
    s -= 2
  } while (g.measureText(text).width > max && s > 8)
  g.fillText(text, x, y)
}

interface Poster {
  bg: string
  ink: string
  accent: string
  title: string
  line: string
  brand: string
}

const POSTERS: Poster[] = [
  { bg: '#b3261e', ink: '#fff6e6', accent: '#ffd34d', title: '忍一時　越想越氣', line: '氣到內傷也理賠', brand: '怒火人壽' },
  { bg: '#0f5c4c', ink: '#f4fff9', accent: '#ffd166', title: '耳機　真的不貴', line: '全車廂乘客集資贈送', brand: '拜託你了' },
  { bg: '#f4d35e', ink: '#1d2a44', accent: '#d7263d', title: '鞋子　請穿回去', line: '腳可以在家裡呼吸', brand: '腳臭防治會' },
  { bg: '#1e3f8a', ink: '#ffffff', accent: '#7fe0ff', title: '忍者補習班', line: '忍三年保證班　熱烈招生', brand: '忍孝新村站 3 號出口' },
  { bg: '#f7efe3', ink: '#3b2417', accent: '#e4572e', title: '氣到飽　吃到飽', line: '生氣的人打九折', brand: '怒火鍋物' },
  { bg: '#5a2a83', ink: '#fff', accent: '#ffb3f3', title: '背包　請放前面', line: '你後面有人　真的有', brand: '後腦勺關懷協會' },
]

/** All the adverts on one sheet, two across and three up, counted from the lower left. */
export function posterSheet() {
  const w = 768
  const h = 256
  return canvasTexture(w * 2, h * 3, (g) => {
    POSTERS.forEach((p, i) => {
      g.save()
      g.translate((i % 2) * w, (2 - Math.floor(i / 2)) * h)
      g.beginPath()
      g.rect(0, 0, w, h)
      g.clip()
      drawPoster(g, p, w, h)
      g.restore()
    })
  })
}

function drawPoster(g: CanvasRenderingContext2D, p: Poster, w: number, h: number) {
    g.fillStyle = p.bg
    g.fillRect(0, 0, w, h)
    g.fillStyle = p.accent
    g.globalAlpha = 0.22
    for (let i = -2; i < 12; i++) {
      g.beginPath()
      g.moveTo(w, h)
      g.arc(w * 0.92, h * 1.05, w, Math.PI + i * 0.2, Math.PI + i * 0.2 + 0.1)
      g.fill()
    }
    g.globalAlpha = 1
    g.textBaseline = 'alphabetic'
    g.fillStyle = p.ink
    fitText(g, p.title, 36, 118, w - 72, 88, 900)
    g.fillStyle = p.accent
    fitText(g, p.line, 38, 176, w - 90, 42, 700)
    g.fillStyle = p.ink
    fitText(g, p.brand, 38, 226, w - 90, 28, 600)
}

export const STATIONS = ['忍孝新村', '忠孝忍耐', '怒火車站', '善導不了寺', '市政忍', '南港斬覽館']

export function routeTexture() {
  return canvasTexture(1024, 160, (g, w, h) => {
    g.fillStyle = '#f5f7f8'
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#0a59ae'
    g.fillRect(0, 0, w, 10)
    g.fillRect(70, 64, w - 140, 14)
    STATIONS.forEach((name, i) => {
      const x = 70 + (i * (w - 140)) / (STATIONS.length - 1)
      g.beginPath()
      g.arc(x, 71, 15, 0, 7)
      g.fillStyle = '#fff'
      g.fill()
      g.lineWidth = 6
      g.strokeStyle = i === 2 ? '#d7263d' : '#0a59ae'
      g.stroke()
      g.fillStyle = '#17212b'
      g.textAlign = 'center'
      g.font = `700 26px ${FONT}`
      g.fillText(name, x, 124)
    })
  })
}

/** Two door warnings, one above the other. */
export function doorBandTexture() {
  return canvasTexture(1024, 344, (g, w, h) => {
    const lines: [string, string][] = [
      ['小心夾手', 'Watch your hands'],
      ['請勿倚靠車門', 'Do not lean on the door'],
    ]
    lines.forEach(([zh, en], i) => {
      const y = (i * h) / 2
      g.fillStyle = '#f2b90d'
      g.fillRect(0, y, w, h / 2)
      g.fillStyle = '#1a1a18'
      g.fillRect(0, y + 8, w, 4)
      g.fillRect(0, y + h / 2 - 12, w, 4)
      g.beginPath()
      g.moveTo(96, y + 34)
      g.lineTo(152, y + 134)
      g.lineTo(40, y + 134)
      g.closePath()
      g.fill()
      g.fillStyle = '#f2b90d'
      g.textAlign = 'center'
      g.font = `900 74px ${FONT}`
      g.fillText('!', 96, y + 124)
      g.fillStyle = '#1a1a18'
      g.textAlign = 'left'
      fitText(g, zh, 190, y + 100, 460, 76, 900)
      fitText(g, en, 660, y + 96, 340, 34, 600)
    })
  })
}

export function stickerTexture() {
  return canvasTexture(256, 256, (g, w) => {
    g.beginPath()
    g.arc(w / 2, w / 2, 118, 0, 7)
    g.fillStyle = '#fff'
    g.fill()
    g.lineWidth = 18
    g.strokeStyle = '#d7263d'
    g.stroke()
    g.fillStyle = '#17212b'
    g.textAlign = 'center'
    g.font = `800 50px ${FONT}`
    g.fillText('請勿', w / 2, 116)
    g.fillText('倚靠', w / 2, 174)
  })
}

export function priorityTexture() {
  return canvasTexture(512, 128, (g, w, h) => {
    g.fillStyle = '#12337a'
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#fff'
    g.textAlign = 'center'
    g.font = `800 54px ${FONT}`
    g.fillText('博愛座', w / 2, 66)
    g.font = `500 24px ${FONT}`
    g.fillText('請優先讓座給有需要的人', w / 2, 106)
  })
}

export function radialTexture(inner: string, outer: string) {
  return canvasTexture(128, 128, (g, w) => {
    const grad = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2)
    grad.addColorStop(0, inner)
    grad.addColorStop(1, outer)
    g.fillStyle = grad
    g.fillRect(0, 0, w, w)
  })
}

/** Scrolling dot-matrix sign: the text is drawn once and moved by the texture offset. */
export class LedSign {
  readonly texture: THREE.CanvasTexture
  private readonly g: CanvasRenderingContext2D
  private text = ''

  constructor() {
    this.texture = canvasTexture(1024, 64, () => {})
    this.g = (this.texture.image as HTMLCanvasElement).getContext('2d')!
    this.texture.wrapS = THREE.RepeatWrapping
    this.texture.repeat.set(0.42, 1)
  }

  set(text: string) {
    if (text === this.text) return
    this.text = text
    const { g } = this
    g.fillStyle = '#120a05'
    g.fillRect(0, 0, 1024, 64)
    g.fillStyle = '#ff9a2e'
    g.textBaseline = 'middle'
    fitText(g, text, 20, 35, 980, 46, 700)
    g.fillStyle = 'rgba(8,4,2,0.55)'
    for (let x = 0; x < 1024; x += 4) g.fillRect(x, 0, 1, 64)
    for (let y = 0; y < 64; y += 4) g.fillRect(0, y, 1024, 1)
    this.texture.needsUpdate = true
  }

  update(dt: number) {
    this.texture.offset.x = (this.texture.offset.x + dt * 0.12) % 1
  }
}

/** The big plate on the platform wall: this station, and the ones on either side of it. */
export class NamePlate {
  readonly texture = canvasTexture(1024, 320, () => {})

  set(station: string) {
    const canvas = this.texture.image as HTMLCanvasElement
    const g = canvas.getContext('2d')!
    const { width: w, height: h } = canvas
    const n = STATIONS.indexOf(station)
    g.fillStyle = '#f7f8f8'
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#0a59ae'
    g.fillRect(0, h - 84, w, 84)
    g.textAlign = 'center'
    g.textBaseline = 'alphabetic'
    g.fillStyle = '#141c24'
    fitText(g, station, w / 2, 176, 860, 148, 900)
    g.fillStyle = '#fff'
    g.textAlign = 'left'
    if (n > 0) fitText(g, `← ${STATIONS[n - 1]}`, 36, h - 26, 440, 44, 700)
    g.textAlign = 'right'
    if (n < STATIONS.length - 1) fitText(g, `${STATIONS[n + 1]} →`, w - 36, h - 26, 440, 44, 700)
    this.texture.needsUpdate = true
  }
}
