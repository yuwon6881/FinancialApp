import { describe, expect, it } from 'vitest'
import type { StabilityReloadObligation, Transaction } from '@/types'
import { openingAfterEarlierChanges } from './stabilityCarriedChanges'

const withdrawal = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 'roof', date: '2026-05-12', description: 'Roof repair', category: 'Home', ledgerCategory: 'Stability',
  amount: -900, stabilityReloadIntent: 'Required', stabilityRepaymentCycles: 3, ...overrides,
} as Transaction)
const owed = (overrides: Partial<StabilityReloadObligation> = {}): StabilityReloadObligation => ({
  transactionId: 'roof', originalAmount: 900, remainingAmount: 600, date: '2026-05-12', repaymentCycles: 3, ...overrides,
})
const opening = { outstanding: 600, obligations: [owed()] }

describe('openingAfterEarlierChanges', () => {
  it('leaves the server\'s queue alone when no earlier withdrawal changed', () => {
    expect(openingAfterEarlierChanges(opening, [withdrawal()], [withdrawal({ description: 'Roof' })])).toBe(opening)
    expect(openingAfterEarlierChanges(opening, [], [])).toBe(opening)
  })

  it('stops asking for a withdrawal that was deleted or marked spent for good', () => {
    const nothing = { outstanding: 0, obligations: [] }
    expect(openingAfterEarlierChanges(opening, [withdrawal()], [])).toEqual(nothing)
    expect(openingAfterEarlierChanges(opening, [withdrawal()], [withdrawal({ stabilityReloadIntent: 'NotRequired' })])).toEqual(nothing)
  })

  it('keeps what already went back when the amount or term changes', () => {
    const edited = openingAfterEarlierChanges(opening, [withdrawal()], [withdrawal({ amount: -500, stabilityRepaymentCycles: 6 })])
    expect(edited.outstanding).toBe(200)
    expect(edited.obligations).toEqual([owed({ originalAmount: 500, remainingAmount: 200, repaymentCycles: 6 })])
    // 300 is already back, so a withdrawal corrected to 250 owes nothing more.
    expect(openingAfterEarlierChanges(opening, [withdrawal()], [withdrawal({ amount: -250 })])).toEqual({ outstanding: 0, obligations: [] })
  })

  it('adds a withdrawal newly marked to put back, oldest first', () => {
    const earlier = withdrawal({ id: 'dentist', date: '2026-04-02', amount: -100 })
    const next = openingAfterEarlierChanges(opening,
      [withdrawal(), { ...earlier, stabilityReloadIntent: 'NotRequired' }], [withdrawal(), earlier])
    expect(next.outstanding).toBe(700)
    expect(next.obligations?.map(item => item.transactionId)).toEqual(['dentist', 'roof'])
  })

  it('does not reopen a withdrawal that was already settled', () => {
    const settled = { outstanding: 0, obligations: [] }
    expect(openingAfterEarlierChanges(settled, [withdrawal()], [withdrawal({ amount: -950 })])).toBe(settled)
  })
})
