import type { SurfaceHit } from './scene/body'

/** The noise each kind of rudeness makes for as long as it goes on. */
export type Nag = 'tune' | 'shout' | 'munch' | 'sigh' | 'rub'

interface Voice {
  gain: GainNode
  pan: StereoPannerNode
  next: number
  step: number
}

/** A cheerful eight-bar loop nobody asked for. */
const JINGLE = [76, 0, 79, 76, 81, 0, 79, 0, 74, 74, 76, 0, 72, 0, 74, 76, 79, 0, 81, 79, 84, 0, 81, 0, 79, 76, 74, 76, 72, 0, 0, 0]

const midi = (n: number) => 440 * 2 ** ((n - 69) / 12)

/** Every sound is synthesised here; the game ships no audio files. */
export class Sound {
  private ctx: AudioContext | null = null
  private master!: GainNode
  private ambience!: GainNode
  private ambienceFilter!: BiquadFilterNode
  private music!: GainNode
  private noise!: AudioBuffer
  private _muted = false
  private clackIn = 1
  private beatIn = 0
  private musicOn = false
  private musicStep = 0
  private musicAt = 0
  private readonly voices = new Map<Nag, Voice>()

  /** Must be called from a tap or click, or phones keep the audio locked. */
  unlock() {
    if (this.ctx) {
      void this.ctx.resume()
      return
    }
    const ctx = new AudioContext()
    this.ctx = ctx
    const squash = ctx.createDynamicsCompressor()
    squash.threshold.value = -14
    squash.ratio.value = 5
    this.master = ctx.createGain()
    this.master.gain.value = this._muted ? 0 : 0.85
    this.master.connect(squash).connect(ctx.destination)

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const data = this.noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1

    this.ambience = ctx.createGain()
    this.ambience.gain.value = 0
    this.ambienceFilter = ctx.createBiquadFilter()
    this.ambienceFilter.type = 'lowpass'
    this.ambienceFilter.frequency.value = 6000
    this.ambienceFilter.connect(this.ambience).connect(this.master)
    for (const [type, freq, q, gain] of [['lowpass', 130, 0.8, 1.5], ['bandpass', 420, 0.6, 0.12], ['bandpass', 2400, 0.5, 0.035]] as const) {
      const src = ctx.createBufferSource()
      src.buffer = this.noise
      src.loop = true
      src.loopStart = Math.random()
      const f = ctx.createBiquadFilter()
      f.type = type
      f.frequency.value = freq
      f.Q.value = q
      const g = ctx.createGain()
      g.gain.value = gain
      src.connect(f).connect(g).connect(this.ambienceFilter)
      src.start()
    }
    this.music = ctx.createGain()
    this.music.gain.value = 0.34
    this.music.connect(this.master)
  }

  get muted() {
    return this._muted
  }

  set muted(on: boolean) {
    this._muted = on
    if (on) speechSynthesis?.cancel?.()
    if (this.ctx) this.master.gain.setTargetAtTime(on ? 0 : 0.85, this.ctx.currentTime, 0.02)
  }

  suspend(on: boolean) {
    if (!this.ctx) return
    if (on) {
      speechSynthesis?.cancel?.()
      void this.ctx.suspend()
    } else void this.ctx.resume()
  }

  /** speed runs from 0 (standing) to 1, muffle from 0 (clear) to 1 (blood in the ears). */
  ride(speed: number, muffle = 0) {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    this.ambience.gain.setTargetAtTime(speed * 0.5, t, speed === 0 || speed === 1 ? 0.4 : 0.1)
    this.ambienceFilter.frequency.setTargetAtTime(6000 * (1 - muffle) ** 2 + 180, t, 0.12)
  }

  update(dt: number, speed: number, rage: number) {
    if (!this.ctx) return
    this.clackIn -= dt * speed
    if (this.clackIn <= 0) {
      this.clackIn = 1.15
      for (const d of [0, 0.13]) this.burst({ at: d, type: 'bandpass', freq: 210, q: 2, gain: 0.16, decay: 0.07 })
    }
    this.beatIn -= dt
    if (rage > 0.68 && this.beatIn <= 0) {
      this.beatIn = 0.95 - rage * 0.45
      for (const d of [0, 0.15]) this.tone({ at: d, from: 62, to: 40, gain: 0.55 * rage, decay: 0.13 })
    }
    if (this.musicOn) this.schedule()
  }

  /** Call every frame while it goes on. pan runs from -1 (left) to 1, near from 0 to 1. */
  nag(kind: Nag, pan: number, near: number) {
    const { ctx } = this
    if (!ctx) return
    let v = this.voices.get(kind)
    if (!v) {
      v = { gain: ctx.createGain(), pan: ctx.createStereoPanner(), next: 0, step: 0 }
      v.gain.gain.value = 0
      v.gain.connect(v.pan).connect(this.master)
      this.voices.set(kind, v)
    }
    const now = ctx.currentTime
    if (now - v.next > 0.4) {
      v.next = now + 0.03
      v.step = 0
    }
    v.gain.gain.setTargetAtTime(near, now, 0.05)
    v.pan.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, pan)), now, 0.05)
    while (v.next < now + 0.1) {
      v.next += this.nagNote(kind, v.next - now, v.step, v.gain)
      v.step++
    }
  }

  /** Lets every voice die away at once. */
  hushNags() {
    if (this.ctx) for (const v of this.voices.values()) v.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04)
  }

  hushNag(kind: Nag) {
    const v = this.voices.get(kind)
    if (this.ctx && v) v.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.06)
  }

  /** Plays one step and says how long until the next. */
  private nagNote(kind: Nag, at: number, step: number, to_: AudioNode): number {
    switch (kind) {
      case 'tune': {
        // Thin and shrill, the way a phone speaker is.
        const n = JINGLE[step % JINGLE.length]
        if (n) {
          this.tone({ at, from: midi(n), to: midi(n), gain: 0.16, decay: 0.16, wave: 'square', to_ })
          this.tone({ at, from: midi(n + 12), to: midi(n + 12), gain: 0.06, decay: 0.1, wave: 'sawtooth', to_ })
        }
        if (step % 4 === 2) this.burst({ at, type: 'highpass', freq: 5200, q: 0.7, gain: 0.16, decay: 0.05, to_ })
        if (step % 16 === 12) for (const d of [0, 0.13, 0.26, 0.39]) this.syllable(at + d, 330 - d * 160, 0.1, 0.3, [850, 1500], to_)
        return 0.135
      }
      case 'shout': {
        const rest = Math.sin(step * 1.9) > 0.75
        if (!rest) {
          const vowels = [[720, 1240], [480, 980], [560, 1850], [380, 2100]][Math.floor(Math.random() * 4)]
          this.syllable(at, 150 + Math.random() * 90 + (step % 7 === 0 ? 70 : 0), 0.13 + Math.random() * 0.06, 0.62, vowels, to_)
        }
        return rest ? 0.42 : 0.15 + Math.random() * 0.07
      }
      case 'munch':
        for (const d of [0, 0.035, 0.06]) this.burst({ at: at + d, type: 'bandpass', freq: 1900 + Math.random() * 2600, q: 1.1, gain: 0.42, decay: 0.03, to_ })
        this.burst({ at: at + 0.13, type: 'lowpass', freq: 520, q: 1.4, gain: 0.3, decay: 0.07, to_ })
        return step % 7 === 6 ? 0.8 : 0.3
      case 'sigh':
        this.burst({ at, type: 'bandpass', freq: 900, to: 380, q: 1.3, gain: 0.42, decay: 0.7, to_ })
        this.syllable(at, 118, 0.6, 0.16, [620, 1020], to_)
        return 2.4
      case 'rub':
        this.burst({ at, type: 'bandpass', freq: 640 + (step % 2) * 240, q: 1.2, gain: 0.34, decay: 0.05, to_ })
        this.tone({ at, from: 130, to: 80, gain: 0.16, decay: 0.05, to_ })
        return 0.0873
    }
  }

  /** One voiced sound: a buzz through two mouth shapes. */
  private syllable(at: number, pitch: number, length: number, gain: number, vowels: number[], to: AudioNode) {
    const { ctx } = this
    if (!ctx) return
    const t = ctx.currentTime + Math.max(0, at)
    const o = ctx.createOscillator()
    o.type = 'sawtooth'
    o.frequency.setValueAtTime(pitch * 1.12, t)
    o.frequency.exponentialRampToValueAtTime(pitch * 0.86, t + length)
    const out = ctx.createGain()
    out.gain.setValueAtTime(0, t)
    out.gain.linearRampToValueAtTime(gain, t + 0.02)
    out.gain.exponentialRampToValueAtTime(0.001, t + length)
    for (const v of vowels) {
      const f = ctx.createBiquadFilter()
      f.type = 'bandpass'
      f.frequency.value = v
      f.Q.value = 5
      o.connect(f).connect(out)
    }
    out.connect(to)
    o.start(t)
    o.stop(t + length + 0.03)
  }

  /** A full school bag in the face. */
  thud() {
    this.tone({ from: 120, to: 48, gain: 0.6, decay: 0.16 })
    this.burst({ type: 'lowpass', freq: 780, q: 0.7, gain: 0.7, decay: 0.1 })
    this.burst({ at: 0.02, type: 'bandpass', freq: 3100, q: 1, gain: 0.12, decay: 0.12 })
  }

  /** A hand squashed against steel. */
  squash() {
    this.burst({ type: 'bandpass', freq: 460, to: 220, q: 2, gain: 0.55, decay: 0.16 })
    this.tone({ at: 0.01, from: 310, to: 290, gain: 0.07, decay: 0.5, wave: 'triangle' })
  }

  punch(combo: number, power: number) {
    const lift = 1 + Math.min(combo, 60) * 0.009
    this.tone({ from: 190 * lift, to: 46, gain: 0.75 * power, decay: 0.13 })
    this.burst({ type: 'bandpass', freq: 1150 * lift, q: 0.8, gain: 0.75 * power, decay: 0.055 })
    this.burst({ type: 'highpass', freq: 3200, q: 0.5, gain: 0.28 * power, decay: 0.025 })
  }

  slap(combo: number) {
    const lift = 1 + Math.min(combo, 80) * 0.007
    this.burst({ type: 'bandpass', freq: 1900 * lift, q: 0.9, gain: 1.15, decay: 0.075 })
    this.burst({ type: 'highpass', freq: 4200, q: 0.5, gain: 0.5, decay: 0.03 })
    this.burst({ at: 0.045, type: 'bandpass', freq: 1300 * lift, q: 1.2, gain: 0.32, decay: 0.12 })
    this.tone({ from: 240, to: 80, gain: 0.35, decay: 0.07 })
  }

  kick() {
    this.tone({ from: 130, to: 32, gain: 1.05, decay: 0.28 })
    this.burst({ type: 'lowpass', freq: 900, q: 0.8, gain: 0.95, decay: 0.12 })
    this.burst({ type: 'bandpass', freq: 2400, q: 0.8, gain: 0.35, decay: 0.05 })
  }

  whoosh() {
    if (!this.ctx) return
    this.burst({ type: 'bandpass', freq: 500, to: 1900, q: 1.4, gain: 0.2, decay: 0.13 })
  }

  surface(kind: SurfaceHit, speed: number) {
    const g = Math.min(1, speed / 9)
    if (kind === 'pole') {
      for (const [f, d] of [[430, 1.1], [1130, 0.9], [1970, 0.6], [3210, 0.4]]) this.tone({ from: f, to: f * 0.996, gain: 0.26 * g, decay: d, wave: 'triangle' })
      this.burst({ type: 'bandpass', freq: 2600, q: 0.7, gain: 0.5 * g, decay: 0.04 })
      return
    }
    if (kind === 'window') {
      this.tone({ from: 165, to: 62, gain: 0.8 * g, decay: 0.2 })
      this.burst({ type: 'bandpass', freq: 850, q: 1.2, gain: 0.7 * g, decay: 0.1 })
      this.squeak()
      return
    }
    this.tone({ from: kind === 'seat' ? 210 : 110, to: 45, gain: 0.75 * g, decay: 0.16 })
    this.burst({ type: 'lowpass', freq: 620, q: 0.8, gain: 0.55 * g, decay: 0.09 })
  }

  private squeak() {
    const { ctx } = this
    if (!ctx) return
    const t = ctx.currentTime + 0.18
    const o = ctx.createOscillator()
    const wob = ctx.createOscillator()
    const depth = ctx.createGain()
    const g = ctx.createGain()
    o.frequency.setValueAtTime(1050, t)
    o.frequency.exponentialRampToValueAtTime(560, t + 0.85)
    wob.frequency.value = 23
    depth.gain.value = 60
    wob.connect(depth).connect(o.frequency)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(0.07, t + 0.05)
    g.gain.linearRampToValueAtTime(0, t + 0.9)
    o.connect(g).connect(this.master)
    o.start(t)
    wob.start(t)
    o.stop(t + 0.95)
    wob.stop(t + 0.95)
  }

  /** A cartoon yelp: a sliding buzz through two vowel filters. */
  yelp(hard: boolean, at = 0) {
    const { ctx } = this
    if (!ctx) return
    const t = ctx.currentTime + at
    const o = ctx.createOscillator()
    o.type = 'sawtooth'
    const base = 190 + Math.random() * 110
    const len = hard ? 0.55 : 0.2
    o.frequency.setValueAtTime(base * (hard ? 1.9 : 1.35), t)
    o.frequency.exponentialRampToValueAtTime(base * 0.72, t + len)
    const vowels = [[760, 1220], [520, 900], [640, 1700]][Math.floor(Math.random() * 3)]
    const out = ctx.createGain()
    out.gain.setValueAtTime(0, t)
    out.gain.linearRampToValueAtTime(hard ? 0.55 : 0.32, t + 0.02)
    out.gain.exponentialRampToValueAtTime(0.001, t + len)
    for (const v of vowels) {
      const f = ctx.createBiquadFilter()
      f.type = 'bandpass'
      f.frequency.value = v
      f.Q.value = 6
      o.connect(f).connect(out)
    }
    out.connect(this.master)
    o.start(t)
    o.stop(t + len + 0.05)
  }

  stamp(at = 0) {
    this.tone({ at, from: 150, to: 52, gain: 0.85, decay: 0.12 })
    this.burst({ at, type: 'lowpass', freq: 1300, q: 0.7, gain: 0.75, decay: 0.045 })
    this.tone({ at: at + 0.05, from: midi(88), to: midi(88), gain: 0.1, decay: 0.35, wave: 'triangle' })
  }

  drum(step: number) {
    this.tone({ from: 120 + step * 14, to: 40, gain: 1.15, decay: 0.5 })
    this.burst({ type: 'lowpass', freq: 700 + step * 260, q: 0.6, gain: 0.8, decay: 0.16 })
  }

  chime() {
    for (const [i, n] of [76, 72, 79, 84].entries()) {
      this.tone({ at: i * 0.21, from: midi(n), to: midi(n), gain: 0.2, decay: 0.75, wave: 'triangle' })
      this.tone({ at: i * 0.21, from: midi(n + 12), to: midi(n + 12), gain: 0.05, decay: 0.45 })
    }
  }

  /** Steel on steel, sliding down to a stop. */
  brake(seconds: number) {
    const { ctx } = this
    if (!ctx) return
    const t = ctx.currentTime
    for (const [freq, gain] of [[1480, 0.05], [2230, 0.028], [3390, 0.014]]) {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.type = 'triangle'
      o.frequency.setValueAtTime(freq, t)
      o.frequency.exponentialRampToValueAtTime(freq * 0.62, t + seconds)
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(gain, t + seconds * 0.45)
      g.gain.linearRampToValueAtTime(gain * 0.7, t + seconds * 0.9)
      g.gain.linearRampToValueAtTime(0, t + seconds)
      o.connect(g).connect(this.master)
      o.start(t)
      o.stop(t + seconds + 0.05)
    }
    this.burst({ at: seconds, type: 'bandpass', freq: 2600, to: 700, q: 0.6, gain: 0.3, decay: 0.55 })
  }

  /** Air, a rumble along the rail, and the thump at the end of it. */
  doors(seconds: number) {
    this.burst({ type: 'highpass', freq: 3400, q: 0.6, gain: 0.26, decay: 0.3 })
    this.burst({ at: 0.05, type: 'lowpass', freq: 380, q: 1, gain: 0.55, decay: seconds })
    this.tone({ at: seconds, from: 120, to: 55, gain: 0.55, decay: 0.12 })
    this.burst({ at: seconds, type: 'bandpass', freq: 900, q: 1, gain: 0.4, decay: 0.05 })
  }

  /** The doors are about to shut. */
  warning() {
    for (let i = 0; i < 6; i++) this.tone({ at: i * 0.15, from: midi(i % 2 ? 81 : 85), to: midi(i % 2 ? 81 : 85), gain: 0.13, decay: 0.13, wave: 'triangle' })
  }

  fanfare(at = 0) {
    for (const [i, n] of [69, 72, 76, 81].entries()) this.tone({ at: at + i * 0.055, from: midi(n), to: midi(n), gain: 0.22, decay: 0.28, wave: 'square' })
  }

  whistle() {
    for (const [i, n] of [88, 91, 88, 84].entries()) this.tone({ at: i * 0.17, from: midi(n) * 0.97, to: midi(n), gain: 0.07, decay: 0.2 })
  }

  setMusic(on: boolean) {
    this.musicOn = on
    if (!this.ctx) return
    this.musicStep = 0
    this.musicAt = this.ctx.currentTime + 0.05
    this.music.gain.setTargetAtTime(on ? 0.34 : 0, this.ctx.currentTime, 0.08)
  }

  private schedule() {
    const ctx = this.ctx!
    const step = 60 / 164 / 4
    if (this.musicAt < ctx.currentTime - 0.3) this.musicAt = ctx.currentTime
    const riff = [40, 40, 52, 40, 43, 40, 50, 47, 40, 40, 52, 40, 55, 52, 50, 43]
    while (this.musicAt < ctx.currentTime + 0.12) {
      const at = this.musicAt - ctx.currentTime
      const i = this.musicStep % 16
      const bar = Math.floor(this.musicStep / 16) % 4
      const to = this.music
      if (i % 4 === 0 || i === 14) this.tone({ at, from: 150, to: 42, gain: 1.1, decay: 0.14, to_: to })
      if (i === 4 || i === 12) this.burst({ at, type: 'bandpass', freq: 1700, q: 0.6, gain: 0.8, decay: 0.12, to_: to })
      if (i % 2 === 0) this.burst({ at, type: 'highpass', freq: 7500, q: 0.6, gain: 0.22, decay: 0.03, to_: to })
      const n = riff[i] + (bar === 2 ? 3 : bar === 3 ? 5 : 0)
      this.tone({ at, from: midi(n), to: midi(n), gain: 0.42, decay: 0.1, wave: 'sawtooth', to_: to })
      if (bar >= 1 && (i === 0 || i === 6 || i === 10)) {
        for (const k of [24, 31]) this.tone({ at, from: midi(riff[0] + k + (bar === 2 ? 3 : bar === 3 ? 5 : 0)), to: midi(riff[0] + k + (bar === 2 ? 3 : bar === 3 ? 5 : 0)), gain: 0.16, decay: 0.2, wave: 'square', to_: to })
      }
      this.musicStep++
      this.musicAt += step
    }
  }

  /** Reads a station name aloud, but only with a voice already on the device. */
  announce(text: string) {
    if (this._muted || !this.ctx || !('speechSynthesis' in window)) return
    const voice = speechSynthesis.getVoices().find((v) => v.localService && /^zh[-_]TW/i.test(v.lang))
    if (!voice) return
    const u = new SpeechSynthesisUtterance(text)
    u.voice = voice
    u.lang = voice.lang
    u.rate = 0.95
    u.volume = 0.8
    speechSynthesis.speak(u)
  }

  private tone(o: { at?: number; from: number; to: number; gain: number; decay: number; wave?: OscillatorType; to_?: AudioNode }) {
    const { ctx } = this
    if (!ctx) return
    const t = ctx.currentTime + Math.max(0, o.at ?? 0)
    const osc = ctx.createOscillator()
    osc.type = o.wave ?? 'sine'
    osc.frequency.setValueAtTime(o.from, t)
    if (o.to !== o.from) osc.frequency.exponentialRampToValueAtTime(o.to, t + o.decay)
    const g = ctx.createGain()
    g.gain.setValueAtTime(o.gain, t)
    g.gain.exponentialRampToValueAtTime(0.0008, t + o.decay)
    osc.connect(g).connect(o.to_ ?? this.master)
    osc.start(t)
    osc.stop(t + o.decay + 0.02)
  }

  private burst(o: { at?: number; type: BiquadFilterType; freq: number; to?: number; q: number; gain: number; decay: number; to_?: AudioNode }) {
    const { ctx } = this
    if (!ctx) return
    const t = ctx.currentTime + Math.max(0, o.at ?? 0)
    const src = ctx.createBufferSource()
    src.buffer = this.noise
    const f = ctx.createBiquadFilter()
    f.type = o.type
    f.frequency.setValueAtTime(o.freq, t)
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + o.decay)
    f.Q.value = o.q
    const g = ctx.createGain()
    g.gain.setValueAtTime(o.gain, t)
    g.gain.exponentialRampToValueAtTime(0.0008, t + o.decay)
    src.connect(f).connect(g).connect(o.to_ ?? this.master)
    src.start(t, Math.random() * 1.5, o.decay + 0.05)
  }
}
