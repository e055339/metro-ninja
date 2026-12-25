import { describe, expect, it } from 'vitest'
import { createBrawl, stepBrawl, strike, type BrawlEvent } from './brawl'
import { BRAWL } from './config'

const two = () =>
  createBrawl([{ id: 'marked', recorded: true }, { id: 'plain', recorded: false }], BRAWL)

function wait(b: ReturnType<typeof two>, seconds: number) {
  const events: BrawlEvent[] = []
  for (let t = 0; t < seconds - 1e-9; t += 0.01) events.push(...stepBrawl(b, 0.01))
  return events
}
function punch(b: ReturnType<typeof two>, id: string, times: number) {
  let last = null
  for (let i = 0; i < times; i++) {
    wait(b, 0.21)
    last = strike(b, id, 'punch')
  }
  return last
}

describe('brawl', () => {
  it('doubles damage on recorded offenders', () => {
    const b = two()
    expect(strike(b, 'plain', 'punch')?.damage).toBe(10)
    expect(strike(b, 'plain', 'kick')?.damage).toBe(25)
    wait(b, 1.3)
    expect(strike(b, 'marked', 'punch')?.damage).toBe(20)
    expect(strike(b, 'marked', 'kick')?.damage).toBe(50)
  })

  it('ignores punches past five a second without breaking the combo', () => {
    const b = two()
    let landed = 0
    for (let i = 0; i < 100; i++) {
      stepBrawl(b, 0.01)
      if (strike(b, 'plain', 'punch')) landed++
    }
    expect(landed).toBeLessThanOrEqual(5)
    expect(b.combo).toBe(landed)
  })

  it('makes the kick wait for its cooldown', () => {
    const b = two()
    expect(strike(b, 'plain', 'kick')).not.toBeNull()
    wait(b, 1.1)
    expect(strike(b, 'plain', 'kick')).toBeNull()
    wait(b, 0.2)
    expect(strike(b, 'plain', 'kick')).not.toBeNull()
  })

  it('loses the combo after two seconds without a hit', () => {
    const b = two()
    punch(b, 'plain', 3)
    expect(b.combo).toBe(3)
    expect(wait(b, 2.1)).toContainEqual({ type: 'combo-lost', combo: 3 })
    expect(b.combo).toBe(0)
    expect(b.bestCombo).toBe(3)
  })

  it('scores damage scaled by the combo so far', () => {
    const b = two()
    strike(b, 'plain', 'punch')
    expect(b.score).toBeCloseTo(10 * (1 + 1 / 50))
  })

  it('hands over the slipper at thirty hits and keeps it after the combo drops', () => {
    const b = two()
    expect(punch(b, 'plain', 29)?.slipperUnlocked).toBe(false)
    expect(punch(b, 'plain', 1)?.slipperUnlocked).toBe(true)
    wait(b, 2.5)
    expect(b.combo).toBe(0)
    expect(strike(b, 'plain', 'punch')?.damage).toBe(15)
  })

  it('counts a knockout once and still lets him be hit on the floor', () => {
    const b = two()
    const last = punch(b, 'marked', BRAWL.hp / 20)
    expect(last?.knockedOut).toBe(true)
    const after = punch(b, 'marked', 1)
    expect(after?.knockedOut).toBe(false)
    expect(after?.damage).toBe(20)
    expect(b.fighters[0].handled).toBe(true)
  })

  it('pays the clear bonus, then stands everyone up at half health', () => {
    const b = two()
    punch(b, 'marked', BRAWL.hp / 20)
    const before = b.score
    // The slipper turns up on the way, so this takes fewer than forty.
    let last = punch(b, 'plain', 1)
    while (b.fighters[1].hp > 0) last = punch(b, 'plain', 1)
    expect(last?.cleared).toBe(true)
    expect(b.score - before).toBeGreaterThan(BRAWL.clearBonus + BRAWL.firstKnockoutBonus)
    const events = wait(b, BRAWL.reviveAfter + 0.05)
    expect(events).toContainEqual({ type: 'revive', ids: ['marked', 'plain'] })
    expect(b.fighters.map((f) => f.hp)).toEqual([200, 200])
    expect(b.fighters.every((f) => f.handled)).toBe(true)
  })

  it('always lasts thirty seconds and then refuses hits', () => {
    const b = two()
    expect(wait(b, 29.9).map((e) => e.type)).not.toContain('time-up')
    expect(wait(b, 0.2).filter((e) => e.type === 'time-up')).toHaveLength(1)
    expect(strike(b, 'plain', 'punch')).toBeNull()
  })

  it('keeps the fallen down until the last of six goes, then stands them all up', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f']
    const b = createBrawl(ids.map((id) => ({ id, recorded: true })), BRAWL)
    const down = () => b.fighters.filter((f) => f.hp === 0).length
    let cleared = 0
    for (const [i, id] of ids.entries()) {
      while (b.fighters[i].hp > 0) {
        if (strike(b, id, 'punch')?.cleared) cleared++
        const events = stepBrawl(b, 0.21)
        if (i < 5) expect(events.map((e) => e.type)).not.toContain('revive')
      }
      expect(down()).toBe(i + 1)
    }
    expect(cleared).toBe(1)
    expect(stepBrawl(b, BRAWL.reviveAfter).map((e) => e.type)).toContain('revive')
    expect(b.fighters.every((f) => f.hp === BRAWL.hp * BRAWL.reviveHpRatio)).toBe(true)
  })
})
