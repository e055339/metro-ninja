import { describe, expect, it } from 'vitest'
import { type Arrival, type ArrivalEvent, createArrival, doorsOpen, jam, platformAt, stepArrival, trainSpeed } from './arrival'
import { ARRIVAL } from './config'

const DT = 1 / 60
const CRUISE = 17

function run(a: Arrival, seconds: number, press = false) {
  const events: ArrivalEvent[] = []
  for (let t = 0; t < seconds - 1e-9; t += DT) events.push(...stepArrival(a, DT, press))
  return events
}

describe('arrival', () => {
  it('runs from braking to gone with one kick, pressed or not', () => {
    const a = createArrival(true, ARRIVAL)
    expect(run(a, 15)).toEqual(['stopped', 'ready', 'kick', 'closing', 'leaving', 'gone'])
  })

  it('kicks by itself three seconds after the player may', () => {
    const a = createArrival(true, ARRIVAL)
    run(a, ARRIVAL.brakeSeconds + ARRIVAL.readyAt + 0.05)
    expect(a.ready).toBe(true)
    expect(run(a, 2.9)).toEqual([])
    expect(run(a, 0.2)).toEqual(['kick'])
  })

  it('ignores presses until the doors are open enough, then takes the first', () => {
    const a = createArrival(true, ARRIVAL)
    expect(run(a, ARRIVAL.brakeSeconds + ARRIVAL.readyAt - 0.1, true)).toEqual(['stopped'])
    expect(run(a, 0.2, true)).toEqual(['ready', 'kick'])
  })

  it('gives nobody a kick when nobody is stuck, and still moves on', () => {
    const a = createArrival(false, ARRIVAL)
    expect(run(a, 15, true)).toEqual(['stopped', 'closing', 'leaving', 'gone'])
  })

  it('never has the doors open while the train moves, and never makes the platform jump', () => {
    const a = createArrival(true, ARRIVAL)
    let last = platformAt(a, CRUISE)
    expect(trainSpeed(a, CRUISE)).toBe(1)
    while (a.stage !== 'gone') {
      stepArrival(a, DT, false)
      if (trainSpeed(a, CRUISE) > 0) expect(doorsOpen(a)).toBe(0)
      const at = platformAt(a, CRUISE)
      expect(at).toBeLessThanOrEqual(last)
      expect(last - at).toBeLessThan(CRUISE * DT * 1.05)
      last = at
    }
  })

  it('finds everyone from one to six a place of their own', () => {
    for (let n = 1; n <= 6; n++) {
      const slots = jam(n)
      expect(slots).toHaveLength(n)
      expect(new Set(slots.map((s) => `${s.x} ${s.z.toFixed(3)}`)).size).toBe(n)
      expect(slots.some((s) => s.front)).toBe(true)
    }
    expect(jam(0)).toEqual([])
  })
})
