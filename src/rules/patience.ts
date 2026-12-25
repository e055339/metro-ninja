import type { PatienceTuning } from './config'

export interface Offender {
  id: string
  acting: boolean
  nextSwitch: number
}

export interface Patience {
  readonly tuning: PatienceTuning
  readonly rng: () => number
  readonly offenders: Offender[]
  readonly ledger: Set<string>
  time: number
  rage: number
  /** Seconds the current offender has been stared at while acting. */
  stare: number
  gazed: string | null
  idleStare: number
  rushFrom: number | null
  burst: boolean
}

export type PatienceEvent =
  | { type: 'act-start'; id: string }
  | { type: 'act-end'; id: string }
  | { type: 'recorded'; id: string }
  | { type: 'caught-idle'; id: string }
  | { type: 'rush' }
  | { type: 'burst' }

const FULL = 100
const IDLE_STARE_SECONDS = 0.5

export function createPatience(ids: string[], tuning: PatienceTuning, rng: () => number): Patience {
  return {
    tuning,
    rng,
    offenders: ids.map((id, i) => ({
      id,
      acting: false,
      nextSwitch: tuning.firstActAt + i * tuning.debutGap,
    })),
    ledger: new Set(),
    time: 0,
    rage: 0,
    stare: 0,
    gazed: null,
    idleStare: 0,
    rushFrom: null,
    burst: false,
  }
}

export function stepPatience(p: Patience, dt: number, gazed: string | null): PatienceEvent[] {
  if (p.burst) return []
  const events: PatienceEvent[] = []
  p.time += dt
  if (p.rushFrom === null && p.time >= p.tuning.rushAt) startRush(p, events)
  if (p.rushFrom === null) switchActs(p, events)
  watch(p, dt, gazed, events)

  const acting = p.offenders.filter((o) => o.acting).length
  p.rage += acting * p.tuning.passivePerSecond * dt
  if (p.rushFrom !== null) {
    const progress = (p.time - p.tuning.rushAt) / p.tuning.rushSeconds
    p.rage = Math.max(p.rage, p.rushFrom + (FULL - p.rushFrom) * progress)
  }
  if (p.tuning.burstWhenAllRecorded && p.ledger.size === p.offenders.length) p.rage = FULL
  if (p.rage >= FULL) {
    p.rage = FULL
    p.burst = true
    events.push({ type: 'burst' })
  }
  return events
}

function startRush(p: Patience, events: PatienceEvent[]) {
  p.rushFrom = p.rage
  events.push({ type: 'rush' })
  for (const o of p.offenders) {
    if (o.acting) continue
    o.acting = true
    events.push({ type: 'act-start', id: o.id })
  }
}

function switchActs(p: Patience, events: PatienceEvent[]) {
  const [min, max] = p.tuning.restSeconds
  for (const o of p.offenders) {
    if (p.time < o.nextSwitch) continue
    o.acting = !o.acting
    o.nextSwitch += o.acting ? p.tuning.actSeconds : min + (max - min) * p.rng()
    events.push({ type: o.acting ? 'act-start' : 'act-end', id: o.id })
  }
}

function watch(p: Patience, dt: number, gazed: string | null, events: PatienceEvent[]) {
  if (gazed !== p.gazed) {
    p.gazed = gazed
    p.stare = 0
    p.idleStare = 0
  }
  const o = p.offenders.find((x) => x.id === gazed)
  if (!o || p.ledger.has(o.id)) {
    p.stare = 0
    return
  }
  if (!o.acting) {
    p.stare = 0
    const before = p.idleStare
    p.idleStare += dt
    if (before < IDLE_STARE_SECONDS && p.idleStare >= IDLE_STARE_SECONDS) {
      events.push({ type: 'caught-idle', id: o.id })
    }
    return
  }
  p.stare += dt
  if (p.stare < p.tuning.stareSeconds) return
  p.stare = 0
  p.ledger.add(o.id)
  p.rage += p.tuning.recordBonus
  events.push({ type: 'recorded', id: o.id })
}
