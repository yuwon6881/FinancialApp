import { describe, expect, it } from 'vitest'
import type { DashboardData, Transaction } from '../types'
import { computeOptimisticDashboard } from './optimisticDashboard'
import { applyOpsToList, type QueuedOp } from './outbox'
import { withUnloadedTransactions } from './unloadedTransactions'

const allocations = { essentialsAlloc: 0.5, growthAlloc: 0.2, stabilityAlloc: 0.1, rewardsAlloc: 0.2 }
const entry = (id: string, extra: Partial<Transaction> = {}): Transaction => ({
  id, date: '2026-03-10', postedAt: '2026-03-10T01:00:00Z', description: id, category: 'Food',
  ledgerCategory: 'Essentials', amount: -10, accountId: 'e1', ...extra,
})
const op = (type: QueuedOp['type'], targetId: string, payload: QueuedOp['payload'], createdAt = 1): QueuedOp =>
  ({ id: `${type}-${createdAt}`, entity: 'transaction', type, targetId, payload, createdAt, retryCount: 0 })
const loaded = [entry('june', { date: '2026-06-02' })]

describe('withUnloadedTransactions', () => {
  it('shows an unsent edit of an entry from another cycle, so the next edit starts from it', () => {
    const before = entry('march')
    const ops = [
      op('update', 'march', { ...entry('march', { amount: -12 }), undoSnapshot: before }, 1),
      op('update', 'march', { ...entry('march', { amount: -12, category: 'Fun' }), undoSnapshot: entry('march', { amount: -12 }) }, 2),
    ]
    const base = withUnloadedTransactions(loaded, ops, { allocations })
    expect(base).toEqual([...loaded, before])
    expect(applyOpsToList(base, ops, 'transaction').find(row => row.id === 'march')).toMatchObject({
      amount: -12, category: 'Fun', isPendingSync: true,
    })
  })

  it('marks an unsent delete of one, alone or in a selection', () => {
    for (const change of [
      op('delete', 'march', { undoSnapshot: entry('march') }),
      op('bulkDelete', 'bulk-1', { transactionIds: ['march'], transactions: [entry('march')] }),
    ]) {
      const base = withUnloadedTransactions(loaded, [change], { allocations })
      expect(applyOpsToList(base, [change], 'transaction').find(row => row.id === 'march')).toMatchObject({ isPendingDelete: true })
    }
  })

  it('brings a salary in with its bucket rows, or not at all', () => {
    const salary = entry('salary', { ledgerCategory: 'Income', amount: 1000, splitAccountIds: { Essentials: 'e2' } })
    const change = [op('delete', 'salary', { undoSnapshot: salary })]
    expect(withUnloadedTransactions([], change, { allocations }).map(row => [row.id, row.amount, row.accountId])).toEqual([
      ['salary', 1000, 'e1'],
      ['salary-split-Essentials', 500, 'e2'],
      ['salary-split-Growth', 200, undefined],
      ['salary-split-Stability', 100, undefined],
      ['salary-split-Rewards', 200, undefined],
    ])
    expect(withUnloadedTransactions([], change, {})).toEqual([])
  })

  it('adds nothing for what is loaded already or was never sent', () => {
    expect(withUnloadedTransactions(loaded, [op('update', 'june', { undoSnapshot: loaded[0] })], {})).toBe(loaded)
    const own = [op('add', 'new', { ...entry('new') }, 1), op('update', 'new', { undoSnapshot: entry('new') }, 2)]
    expect(withUnloadedTransactions(loaded, own, {})).toBe(loaded)
  })

  it('moves a balance by the difference an edit makes, not by the whole entry', () => {
    const dashboard = {
      setting: { ...allocations, cycleDay: 1, selectedMonth: 'Jun', selectedYear: 2026 },
      stats: { totalBalance: 100 },
      categories: [{ name: 'Essentials', remaining: 100, netChange: 0, spent: 0, incomeAllocated: 0, target: 0 }],
    } as unknown as DashboardData
    const change = [op('update', 'march', { ...entry('march', { amount: -12 }), undoSnapshot: entry('march') })]
    const base = withUnloadedTransactions(loaded, change, { allocations })
    const projected = computeOptimisticDashboard(dashboard, { activeOps: change, transactions: base })
    expect(projected?.categories[0].remaining).toBe(98)
  })
})
