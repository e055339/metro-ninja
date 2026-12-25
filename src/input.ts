export type InputMode = 'off' | 'look' | 'fight'

/** Turns mouse, keyboard and touch into look, move, punch and kick. */
export class Input {
  mode: InputMode = 'off'
  /** Set by the last pointer used, so hints and buttons match the device. */
  touch = matchMedia('(pointer: coarse)').matches
  holding = false
  onTouchChange: (touch: boolean) => void = () => {}
  onUnlock: () => void = () => {}
  onMute: () => void = () => {}

  private lookX = 0
  private lookY = 0
  private punches = 0
  private kicks = 0
  private readonly keys = new Set<string>()
  private readonly stick = { x: 0, y: 0 }
  private readonly drags = new Map<number, { x: number; y: number }>()
  private lockFailed = false

  constructor(private readonly surface: HTMLElement) {
    surface.addEventListener('pointerdown', this.down)
    surface.addEventListener('contextmenu', (e) => e.preventDefault())
    addEventListener('pointermove', this.moved)
    addEventListener('pointerup', this.up)
    addEventListener('pointercancel', this.up)
    addEventListener('keydown', this.keyDown)
    addEventListener('keyup', (e) => this.keys.delete(e.code))
    addEventListener('blur', () => this.release())
    document.addEventListener('pointerlockerror', () => { this.lockFailed = true })
    document.addEventListener('pointerlockchange', () => {
      if (!this.locked && this.mode !== 'off') this.onUnlock()
    })
  }

  get locked() {
    return document.pointerLockElement === this.surface
  }

  setMode(mode: InputMode) {
    this.mode = mode
    this.release()
    if (mode === 'off' && this.locked) document.exitPointerLock()
  }

  /** Asks for the mouse. Browsers may refuse, and then dragging turns the view instead. */
  lock() {
    if (this.touch || this.locked || this.lockFailed || !this.surface.requestPointerLock) return
    try {
      Promise.resolve(this.surface.requestPointerLock()).catch(() => { this.lockFailed = true })
    } catch {
      this.lockFailed = true
    }
  }

  takeLook(dt: number): [number, number] {
    const key = (a: string, b: string) => (this.keys.has(a) ? 1 : 0) - (this.keys.has(b) ? 1 : 0)
    const out: [number, number] = [
      this.lookX + key('ArrowRight', 'ArrowLeft') * dt * 2.2,
      this.lookY + key('ArrowDown', 'ArrowUp') * dt * 1.5,
    ]
    this.lookX = this.lookY = 0
    return out
  }

  /** Strafe and forward, each -1 to 1. */
  move(): [number, number] {
    const x = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0) + this.stick.x
    const y = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0) + this.stick.y
    const l = Math.max(1, Math.hypot(x, y))
    return [x / l, y / l]
  }

  takePunches() {
    const n = this.punches
    this.punches = 0
    return n
  }

  takeKicks() {
    const n = this.kicks
    this.kicks = 0
    return n
  }

  kick() {
    this.kicks++
  }

  bindStick(pad: HTMLElement, knob: HTMLElement) {
    let id: number | null = null
    const set = (e: PointerEvent) => {
      const r = pad.getBoundingClientRect()
      const half = r.width / 2
      let x = (e.clientX - r.left - half) / half
      let y = (e.clientY - r.top - half) / half
      const l = Math.max(1, Math.hypot(x, y))
      x /= l
      y /= l
      this.stick.x = x
      this.stick.y = -y
      knob.style.transform = `translate(${x * half * 0.55}px, ${y * half * 0.55}px)`
    }
    pad.addEventListener('pointerdown', (e) => {
      id = e.pointerId
      pad.setPointerCapture(id)
      set(e)
      e.stopPropagation()
    })
    pad.addEventListener('pointermove', (e) => { if (e.pointerId === id) set(e) })
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return
      id = null
      this.stick.x = this.stick.y = 0
      knob.style.transform = ''
    }
    pad.addEventListener('pointerup', end)
    pad.addEventListener('pointercancel', end)
  }

  private release() {
    this.holding = false
    this.punches = this.kicks = 0
    this.lookX = this.lookY = 0
    this.keys.clear()
    this.drags.clear()
  }

  private readonly down = (e: PointerEvent) => {
    const touch = e.pointerType !== 'mouse'
    if (touch !== this.touch) {
      this.touch = touch
      this.onTouchChange(touch)
    }
    if (this.mode === 'off') return
    e.preventDefault()
    if (!touch) this.lock()
    this.drags.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (this.mode !== 'fight') return
    if (e.button === 2) this.kicks++
    else {
      this.punches++
      this.holding = true
    }
  }

  private readonly moved = (e: PointerEvent) => {
    if (this.mode === 'off') return
    if (this.locked) {
      this.lookX += e.movementX * 0.0023
      this.lookY += e.movementY * 0.0023
      return
    }
    const d = this.drags.get(e.pointerId)
    if (!d) return
    const scale = this.touch ? 2.3 / Math.min(innerWidth, 560) : 0.0042
    this.lookX += (e.clientX - d.x) * scale
    this.lookY += (e.clientY - d.y) * scale
    d.x = e.clientX
    d.y = e.clientY
  }

  private readonly up = (e: PointerEvent) => {
    this.drags.delete(e.pointerId)
    if (this.drags.size === 0) this.holding = false
  }

  private readonly keyDown = (e: KeyboardEvent) => {
    if (e.code === 'KeyM' && !e.repeat) this.onMute()
    if (this.mode === 'off') return
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault()
    if (e.code === 'Space' && !e.repeat && this.mode === 'fight') this.kicks++
    this.keys.add(e.code)
  }
}
