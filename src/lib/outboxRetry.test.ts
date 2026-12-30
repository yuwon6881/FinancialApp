import { describe, expect, it } from 'vitest'
import type { QueuedOp } from './outboxTypes'
import { canReturnToDrafts, isSupersededBy, requeueRefused } from './outboxRetry'

const op = (id: string, type: QueuedOp['type'], createdAt: number, payload?: QueuedOp['payload'], targetId = 'tx-1'): QueuedOp => ({
  id, entity: 'transaction', type, targetId, payload, createdAt, retryCount: 1, lastError: 'No',
})

describe('isSupersededBy', () => {
  const refused = op('old', 'update', 10, { amount: -5, undoSnapshot: { id: 'tx-1' } })

  it('drops an old refused edit once a later one set the same things, or the record is gone', () => {
    expect(isSupersededBy(refused, op('new', 'update', 20, { amount: -9, date: '2026-01-01' }))).toBe(true)
    expect(isSupersededBy(refused, op('new', 'delete', 20))).toBe(true)
  })

  it('keeps one that still says something, came later or belongs elsewhere', () => {
    expect(isSupersededBy(refused, op('new', 'update', 20, { date: '2026-01-01' }))).toBe(false)
    expect(isSupersededBy(refused, op('new', 'update', 5, { amount: -9 }))).toBe(false)
    expect(isSupersededBy(refused, op('new', 'update', 20, { amount: -9 }, 'tx-2'))).toBe(false)
    expect(isSupersededBy(
      { ...refused, entity: 'taxReliefCategory', payload: { limit: 1, taxYear: 2025 } },
      { ...op('new', 'update', 20, { limit: 2, taxYear: 2026 }), entity: 'taxReliefCategory' },
    )).toBe(false)
  })
})

describe('requeueRefused', () => {
  it('sends an old change ahead of the newer one waiting for the same record', () => {
    const queue = [op('other', 'add', 15, {}, 'tx-2'), op('newer', 'update', 20)]
    const next = requeueRefused(queue, [op('old', 'add', 10), op('last', 'add', 30, {}, 'tx-3')])
    expect(next.map(item => item.id)).toEqual(['other', 'old', 'newer', 'last'])
    expect(next[1]).toMatchObject({ retryCount: 0, lastError: undefined })
    expect(requeueRefused(next, [op('old', 'add', 10)])).toEqual(next)
  })
})

describe('canReturnToDrafts', () => {
  it('takes plain entries and leaves what a bill, a reward or a commitment recorded', () => {
    expect(canReturnToDrafts(op('a', 'add', 1, { amount: -5 }))).toBe(true)
    expect(canReturnToDrafts(op('a', 'update', 1, { amount: -5 }))).toBe(false)
    expect(canReturnToDrafts(op('a', 'add', 1, { recurringPaymentId: 'rp-1' }))).toBe(false)
    expect(canReturnToDrafts(op('a', 'add', 1, { wishlistItemId: 3 }))).toBe(false)
  })
})
