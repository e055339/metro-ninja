export interface PatienceTuning {
  firstActAt: number
  debutGap: number
  actSeconds: number
  restSeconds: readonly [number, number]
  stareSeconds: number
  passivePerSecond: number
  recordBonus: number
  /** Fill the meter the moment everyone is on the ledger. */
  burstWhenAllRecorded: boolean
  rushAt: number
  rushSeconds: number
}

export interface BrawlTuning {
  seconds: number
  hp: number
  punchDamage: number
  punchInterval: number
  kickDamage: number
  kickInterval: number
  recordedMultiplier: number
  slipperAtCombo: number
  slipperMultiplier: number
  comboWindow: number
  comboScoreDivisor: number
  firstKnockoutBonus: number
  clearBonus: number
  reviveAfter: number
  reviveHpRatio: number
}

export const PATIENCE: PatienceTuning = {
  firstActAt: 3,
  debutGap: 6,
  actSeconds: 5,
  restSeconds: [4, 7],
  stareSeconds: 1,
  passivePerSecond: 0.5,
  recordBonus: 8,
  burstWhenAllRecorded: true,
  rushAt: 60,
  rushSeconds: 3,
}

export const BRAWL: BrawlTuning = {
  seconds: 30,
  hp: 400,
  punchDamage: 10,
  punchInterval: 1 / 5,
  kickDamage: 25,
  kickInterval: 1.2,
  recordedMultiplier: 2,
  slipperAtCombo: 30,
  slipperMultiplier: 1.5,
  comboWindow: 2,
  comboScoreDivisor: 50,
  firstKnockoutBonus: 500,
  clearBonus: 2000,
  reviveAfter: 1.6,
  reviveHpRatio: 0.5,
}
