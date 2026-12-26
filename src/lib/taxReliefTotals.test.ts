import { describe, expect, it } from 'vitest'
import type { TaxReliefSharedCap } from '../types'
import { sharedCapOf, totalTaxRelief } from './taxReliefTotals'

const relief = (id: string, limit: number, confirmedAmount: number, sharedCapId?: string) => ({
  id, name: id, limit, confirmedAmount, pendingReviewAmount: 0, documentCount: 0, pendingReviewCount: 0, sharedCapId,
})
const cap = (id: string, limit: number, categoryIds: string[], patch: Partial<TaxReliefSharedCap> = {}): TaxReliefSharedCap =>
  ({ id, name: id, limit, categoryIds, ...patch })

describe('totalTaxRelief', () => {
  it('stops each relief at its own limit when nothing is shared', () => {
    const totals = totalTaxRelief([relief('a', 100, 150), relief('b', 50, 20)], [])
    expect(totals).toMatchObject({ claimed: 120, limit: 150, groups: [] })
    expect(totals.ungrouped.map(item => item.id)).toEqual(['a', 'b'])
  })

  it('stops reliefs at their own limits first, and then together at the cap', () => {
    const reliefs = [relief('a', 100, 150), relief('b', 80, 60), relief('c', 50, 10)]
    const totals = totalTaxRelief(reliefs, [cap('shared', 120, ['a', 'b'])])
    // a counts 100 of its 150 and b its 60, which together pass the cap.
    expect(totals.groups).toHaveLength(1)
    expect(totals.groups[0]).toMatchObject({ claimed: 120, reliefs: [{ id: 'a' }, { id: 'b' }] })
    expect(totals.ungrouped.map(item => item.id)).toEqual(['c'])
    expect(totals).toMatchObject({ claimed: 130, limit: 170 })
  })

  it('claims no more than the reliefs hold when the cap leaves room', () => {
    const totals = totalTaxRelief([relief('a', 100, 30), relief('b', 80, 200)], [cap('shared', 500, ['a', 'b'])])
    expect(totals).toMatchObject({ claimed: 110, limit: 180 })
  })

  it('counts nothing for a cap whose reliefs are gone, or one that is being removed', () => {
    const reliefs = [relief('a', 100, 100), relief('b', 100, 100)]
    const totals = totalTaxRelief(reliefs, [cap('empty', 10, ['gone']), cap('removed', 10, ['a', 'b'], { isPendingDelete: true })])
    expect(totals).toMatchObject({ claimed: 200, limit: 200, groups: [] })
  })

  it('puts a relief in one cap only, and a restored one back under the cap it names', () => {
    const caps = [cap('one', 100, ['a']), cap('two', 100, ['a', 'b'])]
    expect(sharedCapOf(relief('a', 1, 0), caps)?.id).toBe('one')
    expect(sharedCapOf(relief('local', 1, 0, 'two'), caps)?.id).toBe('two')
    expect(sharedCapOf(relief('c', 1, 0), caps)).toBeUndefined()
    expect(totalTaxRelief([relief('a', 80, 80), relief('b', 80, 80)], caps).claimed).toBe(160)
  })
})
