import { describe, expect, it } from 'vitest'
import type { CategoryLimitProgress, Transaction } from '../types'
import type { QueuedOp } from './outbox'
import { projectCategoryLimitProgress } from './optimisticCategoryLimits'

const op = (partial: Partial<QueuedOp>): QueuedOp => ({
  id: 'op-1', entity: 'category', type: 'update', targetId: 'cat', createdAt: 1, retryCount: 0,
  ...partial,
})

const spend = (id: string, category: string, amount: number, date = '2026-09-03'): Transaction => ({
  id, date, amount, category, description: id, ledgerCategory: 'Essentials',
} as Transaction)

const dining: CategoryLimitProgress = {
  category: 'Dining', limit: 500, spent: 0, remaining: 500, pendingCommitted: 0,
  projectedSpend: 0, percentUsed: 0, status: 'OnTrack',
}

const project = (activeOps: QueuedOp[], selectedEnd = '2026-09-30') => projectCategoryLimitProgress({
  progress: [dining],
  activeOps,
  cycleTransactions: [spend('a', 'Coffee', -40), spend('b', 'dining', -120)],
  pendingBills: [],
  selectedStart: '2026-09-01',
  selectedEnd,
  today: '2026-09-10',
})

describe('queued category edits in dashboard limit progress', () => {
  it('starts tracking a category whose limit is queued, from its own spending', () => {
    const rows = project([op({ payload: { name: 'Coffee', type: 'outflow', cycleLimit: 30 } })])

    const coffee = rows.find(row => row.category === 'Coffee')!
    expect(coffee).toMatchObject({ limit: 30, spent: 40, status: 'Exceeded' })
  })

  it('re-sizes, removes and matches names regardless of case', () => {
    expect(project([op({ payload: { name: 'Dining', cycleLimit: 120 } })])[0]).toMatchObject({ limit: 120, spent: 120, status: 'LimitReached' })
    expect(project([op({ payload: { name: 'Dining', cycleLimit: null } })])).toEqual([])
    expect(project([op({ type: 'delete', payload: { name: 'Dining' } })])).toEqual([])
    expect(project([op({ payload: { name: 'Dining', type: 'inflow' } })])).toEqual([])
  })

  it('leaves a past cycle on the guides it was sent with', () => {
    const rows = project([op({ payload: { name: 'Dining', cycleLimit: null } })], '2026-08-31')

    expect(rows.map(row => row.category)).toEqual(['Dining'])
  })
})
