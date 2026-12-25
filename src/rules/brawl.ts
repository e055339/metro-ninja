import type { BrawlTuning } from './config'

export type Move = 'punch' | 'kick'

export interface Fighter {
  id: string
  recorded: boolean
  hp: number
  maxHp: number
  /** Knocked out at least once this ride. */
  handled: boolean
}

export interface Brawl {
  readonly tuning: BrawlTuning
  readonly fighters: Fighter[]
  time: number
  combo: number
  bestCombo: number
  score: number
  slipper: boolean
  lastHitAt: number
  nextAt: Record<Move, number>
  reviveAt: number | null
  over: boolean
}

export interface StrikeResult {
  damage: number
  combo: number
  slipperUnlocked: boolean
  knockedOut: boolean
  cleared: boolean
}

export type BrawlEvent =
  | { type: 'combo-lost'; combo: number }
  | { type: 'revive'; ids: string[] }
  | { type: 'time-up' }

export function createBrawl(
  fighters: { id: string; recorded: boolean }[],
  tuning: BrawlTuning,
): Brawl {
  return {
    tuning,
    fighters: fighters.map((f) => ({ ...f, hp: tuning.hp, maxHp: tuning.hp, handled: false })),
    time: 0,
    combo: 0,
    bestCombo: 0,
    score: 0,
    slipper: false,
    lastHitAt: 0,
    nextAt: { punch: 0, kick: 0 },
    reviveAt: null,
    over: false,
  }
}

export function stepBrawl(b: Brawl, dt: number): BrawlEvent[] {
  if (b.over) return []
  const events: BrawlEvent[] = []
  b.time += dt
  if (b.combo > 0 && b.time - b.lastHitAt > b.tuning.comboWindow) {
    events.push({ type: 'combo-lost', combo: b.combo })
    b.combo = 0
  }
  if (b.reviveAt !== null && b.time >= b.reviveAt) {
    b.reviveAt = null
    for (const f of b.fighters) f.hp = f.maxHp * b.tuning.reviveHpRatio
    events.push({ type: 'revive', ids: b.fighters.map((f) => f.id) })
  }
  if (b.time >= b.tuning.seconds) {
    b.over = true
    events.push({ type: 'time-up' })
  }
  return events
}

/** Lands a hit, or returns null when it comes too soon after the last one. */
export function strike(b: Brawl, id: string, move: Move): StrikeResult | null {
  const target = b.fighters.find((f) => f.id === id)
  if (!target || b.over || b.time < b.nextAt[move]) return null
  const t = b.tuning
  b.nextAt[move] = b.time + (move === 'punch' ? t.punchInterval : t.kickInterval)

  let damage = move === 'punch' ? t.punchDamage : t.kickDamage
  if (target.recorded) damage *= t.recordedMultiplier
  if (b.slipper) damage *= t.slipperMultiplier

  b.combo += 1
  b.bestCombo = Math.max(b.bestCombo, b.combo)
  b.lastHitAt = b.time
  b.score += damage * (1 + b.combo / t.comboScoreDivisor)

  const slipperUnlocked = !b.slipper && b.combo >= t.slipperAtCombo
  if (slipperUnlocked) b.slipper = true

  const wasUp = target.hp > 0
  target.hp = Math.max(0, target.hp - damage)
  const knockedOut = wasUp && target.hp === 0
  if (knockedOut && !target.handled) {
    target.handled = true
    b.score += t.firstKnockoutBonus
  }
  const cleared = knockedOut && b.fighters.every((f) => f.hp === 0)
  if (cleared) {
    b.score += t.clearBonus
    b.reviveAt = b.time + t.reviveAfter
  }
  return { damage, combo: b.combo, slipperUnlocked, knockedOut, cleared }
}
