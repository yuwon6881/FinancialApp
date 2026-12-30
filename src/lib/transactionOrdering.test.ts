import { describe, expect, it } from 'vitest'
import type { Transaction } from '../types'
import { compareTransactions, compareTransactionsNewestFirst, mergeTransactionsNewestFirst } from './transactionOrdering'

function transaction(partial: Partial<Transaction> & Pick<Transaction, 'id' | 'postedAt'>): Transaction {
  return {
    date: '2026-07-16',
    description: partial.id,
    category: 'Other',
    ledgerCategory: 'Essentials',
    amount: -1,
    ...partial,
  }
}

describe('transaction ordering', () => {
  it('puts a newer manual transaction above an older optimistic AI transaction', () => {
    const aiTransaction = transaction({
      id: 'ai-transaction',
      postedAt: '2026-07-16T04:00:00.000Z',
      isPendingSync: true,
    })
    const manualTransaction = transaction({
      id: 'manual-transaction',
      postedAt: '2026-07-16T05:00:00.000Z',
    })

    expect(mergeTransactionsNewestFirst([manualTransaction], [aiTransaction]).map(item => item.id))
      .toEqual(['manual-transaction', 'ai-transaction'])
  })

  it('deduplicates a recently synced row and keeps its optimistic state', () => {
    const serverTransaction = transaction({
      id: 'same-id',
      postedAt: '2026-07-16T04:00:00.000Z',
    })
    const optimisticTransaction = { ...serverTransaction, isPendingSync: true }

    expect(mergeTransactionsNewestFirst([serverTransaction], [optimisticTransaction]))
      .toEqual([optimisticTransaction])
  })

  it('falls back to the calendar date when old records have no posting timestamp', () => {
    const older = transaction({ id: 'older', postedAt: undefined, date: '2026-07-15' })
    const newer = transaction({ id: 'newer', postedAt: undefined, date: '2026-07-16' })

    expect([older, newer].sort(compareTransactionsNewestFirst).map(item => item.id))
      .toEqual(['newer', 'older'])
  })

  it('keeps the selected calendar date primary over the creation timestamp', () => {
    const backdatedButNewlyCreated = transaction({
      id: 'backdated',
      date: '2026-07-15',
      postedAt: '2026-07-16T10:00:00.000Z',
    })
    const july16Transaction = transaction({
      id: 'july-16',
      date: '2026-07-16',
      postedAt: '2026-07-16T09:00:00.000Z',
    })

    expect([backdatedButNewlyCreated, july16Transaction]
      .sort(compareTransactionsNewestFirst)
      .map(item => item.id))
      .toEqual(['july-16', 'backdated'])
  })

  it('does not reorder legacy same-day rows while one is editing or deleting', () => {
    const first = transaction({ id: 'z-row', postedAt: undefined })
    const second = transaction({ id: 'a-row', postedAt: undefined })
    const originalOrder = [first, second].sort(compareTransactionsNewestFirst).map(item => item.id)

    const pendingOrder = [first, { ...second, isPendingSync: true, isPendingDelete: true }]
      .sort(compareTransactionsNewestFirst)
      .map(item => item.id)

    expect(originalOrder).toEqual(['z-row', 'a-row'])
    expect(pendingOrder).toEqual(originalOrder)
  })

  it('sorts amounts by magnitude for both outflows and inflows', () => {
    const rows = [
      transaction({ id: 'small', postedAt: undefined, amount: -10 }),
      transaction({ id: 'refund', postedAt: undefined, amount: 50 }),
      transaction({ id: 'large', postedAt: undefined, amount: -1000 }),
    ]

    expect([...rows].sort((a, b) => compareTransactions(a, b, 'amount-desc')).map(item => item.id))
      .toEqual(['large', 'refund', 'small'])
    expect([...rows].sort((a, b) => compareTransactions(a, b, 'amount-asc')).map(item => item.id))
      .toEqual(['small', 'refund', 'large'])
  })

  it('keeps two rows the server wrote in the same millisecond in the order the server sorts them', () => {
    const at = (id: string, postedAt: string) => ({ id, date: '2026-06-15', postedAt })
    const rows = [at('b', '2026-06-15T01:00:00.1230001Z'), at('a', '2026-06-15T01:00:00.1239Z'), at('c', '2026-06-15T01:00:00.123Z')]
    expect(rows.sort(compareTransactionsNewestFirst).map(row => row.id)).toEqual(['a', 'b', 'c'])
  })
})
