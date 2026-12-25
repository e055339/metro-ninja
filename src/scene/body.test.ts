import { describe, expect, it } from 'vitest'
import { SURGE, bootOut, jam } from '../rules/arrival'
import { Body, type BodyEvent } from './body'
import { J, JOINTS, averageBuild } from './joints'
import { CAR, PLATFORM } from './layout'

function standing(x = 0, z = 0) {
  const target = averageBuild()
  for (let i = 0; i < JOINTS; i++) {
    target[i * 3] += x
    target[i * 3 + 2] += z
  }
  return { body: new Body(target), target }
}

function simulate(body: Body, target: Float32Array, seconds: number) {
  const events: BodyEvent[] = []
  for (let t = 0; t < seconds; t += 1 / 60) {
    events.push(...body.step(1 / 60, target))
    for (let i = 0; i < JOINTS; i++) {
      const [x, y, z] = [0, 1, 2].map((k) => body.p[i * 3 + k])
      expect(Math.abs(x)).toBeLessThanOrEqual(CAR.halfWidth)
      expect(Math.abs(z)).toBeLessThanOrEqual(CAR.halfLength)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(CAR.height)
    }
  }
  return events
}

const boneLength = (b: Body, a: number, c: number) =>
  Math.hypot(...[0, 1, 2].map((k) => b.p[a * 3 + k] - b.p[c * 3 + k]))

describe('body', () => {
  it('holds a pose while muscles are on', () => {
    const { body, target } = standing()
    simulate(body, target, 1)
    for (let i = 0; i < target.length; i++) expect(body.p[i]).toBeCloseTo(target[i], 1)
  })

  it('snaps back after a punch', () => {
    const { body, target } = standing()
    body.hit(J.head, 6, 0, 0)
    body.step(0.05, target)
    expect(body.p[J.head * 3]).toBeGreaterThan(0.05)
    simulate(body, target, 1.5)
    expect(body.p[J.head * 3]).toBeCloseTo(0, 1)
  })

  it('stays inside the car with bones intact however hard he is kicked', () => {
    const rest = standing().body
    for (let a = 0; a < 16; a++) {
      const { body, target } = standing(0.2, -0.6)
      const angle = (a / 16) * Math.PI * 2
      body.launch(Math.sin(angle) * 25, 6, Math.cos(angle) * 25)
      simulate(body, target, 3)
      for (const [p, q] of [[J.shL, J.elL], [J.knR, J.foR], [J.chest, J.head]] as const) {
        const ratio = boneLength(body, p, q) / boneLength(rest, p, q)
        expect(ratio).toBeGreaterThan(0.85)
        expect(ratio).toBeLessThan(1.15)
      }
    }
  })

  it('never comes to rest with a leg bent backwards at the hip', () => {
    const at = (b: Body, j: number) => [0, 1, 2].map((k) => b.p[j * 3 + k])
    const sub = (a: number[], b: number[]) => a.map((v, i) => v - b[i])
    const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
    for (let a = 0; a < 16; a++) {
      const { body, target } = standing(0.2, -0.6)
      const angle = (a / 16) * Math.PI * 2
      body.launch(Math.sin(angle) * 9, 3, Math.cos(angle) * 9)
      simulate(body, target, 2.5)
      const front = cross(sub(at(body, J.hipL), at(body, J.hipR)), sub(at(body, J.belly), at(body, J.pelvis)))
      for (const [hip, knee] of [[J.hipL, J.knL], [J.hipR, J.knR]]) {
        const thigh = sub(at(body, knee), at(body, hip))
        const forward = (thigh[0] * front[0] + thigh[1] * front[1] + thigh[2] * front[2]) / (Math.hypot(...thigh) * Math.hypot(...front))
        expect(forward).toBeGreaterThan(-0.6)
      }
    }
  })

  it('folds round a pole he is kicked into', () => {
    const { body, target } = standing(0, 0.6)
    body.launch(0, 1.5, 9)
    expect(simulate(body, target, 0.6).map((e) => e.type)).toContain('pole')
    const midZ = body.p[J.belly * 3 + 2]
    expect(body.p[J.chest * 3 + 2] + body.p[J.pelvis * 3 + 2]).toBeGreaterThan(midZ * 2)
  })

  it('sticks to a window and slides down it', () => {
    const { body, target } = standing(0, 2.8)
    body.launch(9, 2.5, 0)
    const events = simulate(body, target, 0.5)
    expect(events.map((e) => e.type)).toContain('window')
    const high = body.p[J.chest * 3 + 1]
    simulate(body, target, 0.5)
    expect(body.p[J.chest * 3]).toBeGreaterThan(1.1)
    expect(body.p[J.chest * 3 + 1]).toBeLessThan(high)
  })

  it('comes to rest on the floor or a seat', () => {
    const { body, target } = standing()
    body.launch(3, 2, 4)
    simulate(body, target, 4)
    expect(body.settled()).toBe(true)
  })

  it('sends all six out through the open door and onto the platform, whoever stands where', () => {
    let seed = 1
    const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let round = 0; round < 25; round++)
      for (const { x, z, front } of jam(6)) {
        const { body, target } = standing(x + SURGE, z)
        body.exit = true
        body.launch(...bootOut(x + SURGE, z, front, CAR.doorHalf - 0.26, rng))
        for (let t = 0; t < 1.5; t += 1 / 60) body.step(1 / 60, target)
        for (let i = 0; i < JOINTS; i++) {
          expect(body.p[i * 3]).toBeGreaterThan(CAR.halfWidth + CAR.wall)
          expect(body.p[i * 3]).toBeLessThan(PLATFORM.back)
          expect(body.p[i * 3 + 1]).toBeGreaterThanOrEqual(0)
        }
      }
  })

  it('keeps someone in when they fly at the wall beside the open door', () => {
    const { body, target } = standing(0.6, 1.8)
    body.exit = true
    body.launch(9, 2, 0)
    simulate(body, target, 2)
  })
})
