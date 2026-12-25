import type { ArrivalTuning } from './config'

/**
 * The train pulls in, the doors open, one last kick, the doors shut and it leaves.
 * With nobody left to kick out, the doors simply stand open for a while.
 */
export type ArrivalStage = 'braking' | 'open' | 'kicked' | 'closing' | 'leaving' | 'gone'
export type ArrivalEvent = 'stopped' | 'ready' | 'kick' | 'closing' | 'leaving' | 'gone'

export interface Arrival {
  readonly tuning: ArrivalTuning
  /** Whether anyone is stuck in the doorway. */
  readonly crowd: boolean
  stage: ArrivalStage
  /** Seconds spent in this stage. */
  clock: number
  /** The doors are open far enough for a kick to count. */
  ready: boolean
}

export function createArrival(crowd: boolean, tuning: ArrivalTuning): Arrival {
  return { tuning, crowd, stage: 'braking', clock: 0, ready: false }
}

/** press is whether the player has just struck out. Early presses are lost. */
export function stepArrival(a: Arrival, dt: number, press: boolean): ArrivalEvent[] {
  const t = a.tuning
  const events: ArrivalEvent[] = []
  const go = (stage: ArrivalStage, event: ArrivalEvent) => {
    a.stage = stage
    a.clock = 0
    events.push(event)
  }
  a.clock += dt
  switch (a.stage) {
    case 'braking':
      if (a.clock >= t.brakeSeconds) go('open', 'stopped')
      break
    case 'open':
      if (!a.crowd) {
        if (a.clock >= t.idleSeconds) go('closing', 'closing')
        break
      }
      if (a.ready && (press || a.clock >= t.readyAt + t.waitSeconds)) go('kicked', 'kick')
      else if (!a.ready && a.clock >= t.readyAt) {
        a.ready = true
        events.push('ready')
      }
      break
    case 'kicked':
      if (a.clock >= t.flightSeconds) go('closing', 'closing')
      break
    case 'closing':
      if (a.clock >= t.doorSeconds + t.settleSeconds) go('leaving', 'leaving')
      break
    case 'leaving':
      if (a.clock >= t.leaveSeconds) {
        // The clock runs on, so the platform stays as far behind as it got.
        a.stage = 'gone'
        events.push('gone')
      }
      break
  }
  return events
}

const ease = (k: number) => k * k * (3 - 2 * k)
const share = (part: number, whole: number) => Math.min(1, Math.max(0, part / whole))

/** 0 shut to 1 open. */
export function doorsOpen({ stage, clock, tuning }: Arrival): number {
  if (stage === 'open') return ease(share(clock, tuning.doorSeconds))
  if (stage === 'kicked') return 1
  if (stage === 'closing') return 1 - ease(share(clock, tuning.doorSeconds))
  return 0
}

/** Metres along the car from where the platform is to where it is when the train stands still. */
export function platformAt({ stage, clock, tuning }: Arrival, cruise: number): number {
  const { brakeSeconds, pull, leaveSeconds } = tuning
  if (stage === 'braking') return (cruise * brakeSeconds / 2) * (1 - share(clock, brakeSeconds)) ** 2
  if (stage === 'leaving' || stage === 'gone') return -(pull / 2) * Math.min(clock, leaveSeconds) ** 2
  return 0
}

/** Of full speed, 0 to 1. */
export function trainSpeed({ stage, clock, tuning }: Arrival, cruise: number): number {
  if (stage === 'braking') return 1 - share(clock, tuning.brakeSeconds)
  if (stage === 'leaving' || stage === 'gone') return Math.min(1, (tuning.pull * clock) / cruise)
  return 0
}

export interface Slot {
  x: number
  z: number
  /** In the row right up against the door. */
  front: boolean
}

/** Where a crowd of up to six gets wedged, in two rows, as deep as they stand before the doors open. */
export function jam(count: number): Slot[] {
  const first = Math.min(3, Math.ceil(count / 2))
  const row = (n: number, x: number, front: boolean): Slot[] =>
    Array.from({ length: n }, (_, i) => ({ x, z: (i - (n - 1) / 2) * 0.4, front }))
  return [...row(first, 1.17, true), ...row(count - first, 0.78, false)]
}

/** How far the crowd surges once the doors give way: the front row sticks between them. */
export const SURGE = 0.24

/** The speed that carries someone at x, z out through the middle door. half is the room to either side of it. */
export function bootOut(x: number, z: number, front: boolean, half: number, rng: () => number): [number, number, number] {
  const speed = front ? 4.2 + rng() * 2.2 : 5.4 + rng() * 1.4
  const toGo = Math.max(0.12, 1.62 - x)
  const fan = z * 0.9 + (rng() - 0.5) * 0.5
  const slope = Math.min((half - z) / toGo, Math.max((-half - z) / toGo, fan))
  const l = Math.hypot(1, slope)
  return [speed / l, front ? 2.4 + rng() * 1.2 : 1.6 + rng() * 0.6, (speed * slope) / l]
}
