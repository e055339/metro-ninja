/**
 * What the player gets called for a score, lowest first.
 * Measured with simulated rounds: slow taps make 400 to 1,800, fast taps with nobody on the ledger 7,000 to 7,900.
 * Flooring all six takes about 12,000, and holding the button without ever kicking stays under 13,400.
 */
export const RANKS = [
  { from: 0, name: '普通乘客', remark: '你真的只是來搭車的。' },
  { from: 1500, name: '有點不爽', remark: '拳頭硬了一下，又軟了。' },
  { from: 5000, name: '忍無可忍', remark: '看得出來，你忍很久了。' },
  { from: 9000, name: '車廂清道夫', remark: '整節車廂清爽多了。' },
  { from: 14000, name: '捷運忍者', remark: '忍到最後，一次算清。' },
] as const

export interface Standing {
  name: string
  remark: string
  /** The rank above and how many points short of it, or null at the top. */
  next: { name: string; short: number } | null
}

export function rankFor(score: number): Standing {
  const reached = Math.max(1, RANKS.filter((r) => score >= r.from).length)
  const { name, remark } = RANKS[reached - 1]
  const above = RANKS.at(reached)
  return { name, remark, next: above ? { name: above.name, short: above.from - score } : null }
}
