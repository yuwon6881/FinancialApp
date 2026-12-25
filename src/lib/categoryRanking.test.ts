import { describe, expect, it } from 'vitest'
import { rankCategoryOutflow } from './categoryRanking'

describe('rankCategoryOutflow', () => {
  it('sorts by amount and measures each category against the largest and the total', () => {
    const { total, rows } = rankCategoryOutflow([
      { category: 'Transport', amount: 25 },
      { category: 'Household', amount: 100 },
      { category: 'Food', amount: 75 },
    ])
    expect(total).toBe(200)
    expect(rows).toEqual([
      { category: 'Household', amount: 100, share: '50%', barPercent: 100 },
      { category: 'Food', amount: 75, share: '38%', barPercent: 75 },
      { category: 'Transport', amount: 25, share: '13%', barPercent: 25 },
    ])
  })

  it('never rounds a category that was spent on down to nothing', () => {
    const { rows } = rankCategoryOutflow([{ category: 'Household', amount: 10_000 }, { category: 'Stamps', amount: 2 }])
    expect(rows.map(row => row.share)).toEqual(['>99%', '<1%'])
  })

  it('calls a single category the whole of it', () => {
    expect(rankCategoryOutflow([{ category: 'Food', amount: 12.4 }]).rows[0].share).toBe('100%')
  })

  it('adds the amounts to the cent', () => {
    expect(rankCategoryOutflow([{ category: 'A', amount: 0.1 }, { category: 'B', amount: 0.2 }]).total).toBe(0.3)
  })

  it('has nothing to rank when nothing was spent', () => {
    expect(rankCategoryOutflow([])).toEqual({ total: 0, rows: [] })
  })

  it('leaves the order of ties and the given list alone', () => {
    const items = [{ category: 'B', amount: 5 }, { category: 'A', amount: 5 }]
    expect(rankCategoryOutflow(items).rows.map(row => row.category)).toEqual(['B', 'A'])
    expect(items.map(item => item.category)).toEqual(['B', 'A'])
  })
})
