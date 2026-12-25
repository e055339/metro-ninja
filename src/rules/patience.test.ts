import { describe, expect, it } from 'vitest'
import { PATIENCE } from './config'
import { createPatience, stepPatience, type Patience, type PatienceEvent } from './patience'

const DT = 1 / 60
const middle = () => 0.5

function run(p: Patience, seconds: number, gaze: (p: Patience) => string | null = () => null) {
  const events: PatienceEvent[] = []
  for (let t = 0; t < seconds; t += DT) events.push(...stepPatience(p, DT, gaze(p)))
  return events
}
const types = (events: PatienceEvent[]) => events.map((e) => e.type)

describe('patience', () => {
  it('brings offenders on one at a time', () => {
    const p = createPatience(['a', 'b'], PATIENCE, middle)
    expect(run(p, 2.9)).toEqual([])
    expect(run(p, 0.2)).toEqual([{ type: 'act-start', id: 'a' }])
    const rest = run(p, 6)
    expect(rest).toContainEqual({ type: 'act-end', id: 'a' })
    expect(rest).toContainEqual({ type: 'act-start', id: 'b' })
  })

  it('records an offender stared at for a full second, once', () => {
    const p = createPatience(['a', 'b'], PATIENCE, middle)
    run(p, 3.1)
    expect(types(run(p, 0.9, () => 'a'))).not.toContain('recorded')
    const before = p.rage
    expect(types(run(p, 0.2, () => 'a'))).toContain('recorded')
    expect(p.rage - before).toBeGreaterThan(PATIENCE.recordBonus - 0.01)
    expect(types(run(p, 2, () => 'a'))).not.toContain('recorded')
    expect([...p.ledger]).toEqual(['a'])
  })

  it('drops stare progress when he stops acting', () => {
    const p = createPatience(['a', 'b'], PATIENCE, middle)
    run(p, 7.5)
    const events = run(p, 1.2, () => 'a')
    expect(types(events)).toContain('act-end')
    expect(types(events)).not.toContain('recorded')
    expect(p.stare).toBe(0)
  })

  it('reports staring at someone who is behaving', () => {
    const p = createPatience(['a', 'b'], PATIENCE, middle)
    expect(run(p, 1.5, () => 'b')).toEqual([{ type: 'caught-idle', id: 'b' }])
    expect(p.ledger.size).toBe(0)
  })

  it('ignores gaze at bystanders', () => {
    const p = createPatience(['a'], PATIENCE, middle)
    expect(run(p, 2, () => 'innocent')).toEqual([])
  })

  it('bursts at once when everyone is recorded', () => {
    const p = createPatience(['a', 'b'], PATIENCE, middle)
    const events = run(p, 14, (s) => s.offenders.find((o) => o.acting && !s.ledger.has(o.id))?.id ?? null)
    expect(types(events).filter((t) => t === 'burst')).toEqual(['burst'])
    expect(p.rage).toBe(100)
    expect(p.time).toBeLessThan(11)
  })

  it('fills the meter in three seconds once the rush begins', () => {
    const p = createPatience(['a'], PATIENCE, middle)
    expect(types(run(p, 59.9))).not.toContain('burst')
    const events = run(p, 3.2)
    expect(types(events)).toContain('rush')
    expect(types(events)).toContain('burst')
    expect(p.offenders[0].acting).toBe(true)
  })

  it('does nothing after the burst', () => {
    const p = createPatience(['a'], PATIENCE, middle)
    run(p, 64)
    expect(run(p, 5, () => 'a')).toEqual([])
  })

  it('has all six at it in turn within forty seconds', () => {
    const six = ['a', 'b', 'c', 'd', 'e', 'f']
    const p = createPatience(six, PATIENCE, middle)
    const events = run(p, 40)
    const debuts = [...new Set(events.filter((e) => e.type === 'act-start').map((e) => ('id' in e ? e.id : '')))]
    expect(debuts).toEqual(six)
    expect(types(events)).not.toContain('burst')
  })

  it('bursts well before the rush when all six are recorded', () => {
    const p = createPatience(['a', 'b', 'c', 'd', 'e', 'f'], PATIENCE, middle)
    const events = run(p, 45, (s) => s.offenders.find((o) => o.acting && !s.ledger.has(o.id))?.id ?? null)
    expect(p.ledger.size).toBe(6)
    expect(types(events).filter((t) => t === 'burst')).toHaveLength(1)
    expect(types(events)).not.toContain('rush')
  })
})
