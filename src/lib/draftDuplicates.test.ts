import { describe, expect, it } from 'vitest'
import { draftDuplicateNotice } from './draftDuplicates'
import type { ActiveRecurringPayment, Transaction } from '../types'

const row = (id: string, extra: Partial<Transaction> = {}): Transaction => ({
  id, description: 'Grab', amount: -12, date: '2026-12-30', category: 'Transport', ledgerCategory: 'Essentials', ...extra,
})

describe('draftDuplicateNotice', () => {
  it('names an entry of the same amount already recorded that day', () => {
    expect(draftDuplicateNotice(row('d'), [row('d')], [row('tx', { description: 'GRAB*RIDES' })], []))
      .toBe('GRAB*RIDES is already in the Ledger for the same amount on this day.')
  })

  it('stays quiet for another day, another amount, money in, a transfer and a row being deleted', () => {
    const quiet = (recorded: Transaction, draft = row('d')) => draftDuplicateNotice(draft, [draft], [recorded], [])
    expect(quiet(row('tx', { date: '2026-12-29' }))).toBeNull()
    expect(quiet(row('tx', { amount: -12.5 }))).toBeNull()
    expect(quiet(row('tx', { isPendingDelete: true }))).toBeNull()
    expect(quiet(row('tx'), row('d', { amount: 12 }))).toBeNull()
    expect(quiet(row('tx'), row('d', { amount: -12, ledgerCategory: 'Transfer:Rewards->Growth' }))).toBeNull()
  })

  it('points at the first of two equal drafts from the second only', () => {
    const queue = [row('a'), row('b', { description: ' grab ' }), row('c', { description: 'Coffee' })]
    expect(queue.map(draft => draftDuplicateNotice(draft, queue, [], []))).toEqual([null, 'Looks the same as draft 1.', null])
  })

  it('points at a bill that records itself', () => {
    const bill = { name: 'Internet', amount: 100, remainingAmount: 12, dueDate: '2026-12-28', status: 'PartiallyPaid' } as ActiveRecurringPayment
    expect(draftDuplicateNotice(row('d'), [row('d')], [], [bill])).toMatch(/^Matches your Internet bill due .*confirm it in Bills instead\.$/)
    expect(draftDuplicateNotice(row('d'), [row('d')], [], [{ ...bill, status: 'Paid' }])).toBeNull()
  })
})
