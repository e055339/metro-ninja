import type * as THREE from 'three'

export type Expression = 'idle' | 'smug' | 'shout' | 'angry' | 'pain' | 'scared' | 'dazed' | 'sleep' | 'laugh'
type Part = 'open' | 'blink' | 'browDown' | 'browUp' | 'grin' | 'grimace'
const PARTS: Part[] = ['open', 'blink', 'browDown', 'browUp', 'grin', 'grimace']

const MIX: Record<Expression, Partial<Record<Part, number>>> = {
  idle: {},
  smug: { grin: 0.8, browUp: 0.35, blink: 0.2 },
  shout: { open: 0.95, browDown: 1, grimace: 0.25 },
  angry: { browDown: 1, grimace: 0.35 },
  pain: { blink: 0.95, browDown: 0.7, grimace: 1, open: 0.45 },
  scared: { browUp: 1, open: 0.35, grimace: 0.45 },
  dazed: { blink: 0.55, open: 0.45, browUp: 0.6 },
  sleep: { blink: 1, open: 0.12 },
  laugh: { grin: 1, blink: 0.5, browUp: 0.35, open: 0.25 },
}

interface Target {
  influence: number[]
  slot: Partial<Record<Part, number>>
}

/** Eases a model's face shapes toward an expression, and blinks. */
export class Face {
  private readonly targets: Target[] = []
  private readonly now: Record<Part, number> = { open: 0, blink: 0, browDown: 0, browUp: 0, grin: 0, grimace: 0 }
  private want: Expression = 'idle'
  private untilBlink = 1 + Math.random() * 3
  /** 0..1, opens the mouth in time with a voice. */
  talk = 0

  constructor(root: THREE.Object3D) {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.morphTargetDictionary || !mesh.morphTargetInfluences) return
      this.targets.push({ influence: mesh.morphTargetInfluences, slot: mesh.morphTargetDictionary })
    })
  }

  set(e: Expression) {
    this.want = e
  }

  update(dt: number) {
    this.untilBlink -= dt
    if (this.untilBlink < -0.12) this.untilBlink = 1.5 + Math.random() * 4
    const mix = MIX[this.want]
    const ease = 1 - Math.exp(-dt * 22)
    for (const part of PARTS) {
      let goal = mix[part] ?? 0
      if (part === 'blink' && this.untilBlink < 0) goal = 1
      if (part === 'open') goal = Math.max(goal, this.talk)
      this.now[part] += (goal - this.now[part]) * ease
    }
    for (const { influence, slot } of this.targets)
      for (const part of PARTS) {
        const i = slot[part]
        if (i !== undefined) influence[i] = this.now[part]
      }
  }
}
