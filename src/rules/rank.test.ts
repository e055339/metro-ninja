import { describe, expect, it } from 'vitest'
import { RANKS, rankFor } from './rank'

describe('rank', () => {
  it('goes from 普通乘客 to 捷運忍者 as the score rises', () => {
    expect([0, 1499, 1500, 4999, 5000, 8999, 9000, 13999, 14000, 99999].map((s) => rankFor(s).name)).toEqual([
      '普通乘客', '普通乘客', '有點不爽', '有點不爽', '忍無可忍', '忍無可忍', '車廂清道夫', '車廂清道夫', '捷運忍者', '捷運忍者',
    ])
  })

  it('says how far off the next one is, and scoring that much gets it', () => {
    for (const score of [0, 1200, 1500, 8999, 13999]) {
      const { next } = rankFor(score)
      expect(rankFor(score + next!.short - 1).name).not.toBe(next!.name)
      expect(rankFor(score + next!.short).name).toBe(next!.name)
    }
  })

  it('has nothing above 捷運忍者', () => {
    expect(rankFor(14000).next).toBeNull()
  })

  it('lists the ranks from the lowest up, starting at nothing', () => {
    expect(RANKS[0].from).toBe(0)
    expect(RANKS.map((r) => r.from)).toEqual([...RANKS.map((r) => r.from)].sort((a, b) => a - b))
  })
})
