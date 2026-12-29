import { describe, expect, it } from 'vitest'
import type { StabilityReloadObligation, Transaction } from '@/types'
import { openingAfterEarlierChanges, openingWithoutPutBack } from './stabilityCarriedChanges'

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

  describe('put-backs in an earlier cycle', () => {
    const putBack = (overrides: Partial<Transaction> = {}): Transaction => ({
      id: 'back', date: '2026-05-20', description: 'Back in', category: 'Transfer', ledgerCategory: 'Transfer:Growth->Stability',
      amount: 250, ...overrides,
    } as Transaction)
    const month = (date: string) => date.slice(0, 7)

    it('takes a queued one off what is owed, oldest first', () => {
      const queue = {
        outstanding: 700,
        obligations: [owed({ transactionId: 'dentist', originalAmount: 100, remainingAmount: 100, date: '2026-04-02' }), owed()],
      }
      const next = openingAfterEarlierChanges(queue, [], [putBack()], month)
      expect(next.outstanding).toBe(450)
      expect(next.obligations).toEqual([owed({ remainingAmount: 450 })])
    })

    it('reaches a withdrawal later in the same cycle but never one from a later cycle', () => {
      expect(openingAfterEarlierChanges(opening, [], [putBack({ date: '2026-05-01' })], month).outstanding).toBe(350)
      expect(openingAfterEarlierChanges(opening, [], [putBack({ date: '2026-04-28' })], month)).toBe(opening)
    })

    it('owes the money again once one is deleted, up to what had gone back', () => {
      expect(openingAfterEarlierChanges(opening, [putBack()], [], month)).toEqual({ outstanding: 850, obligations: [owed({ remainingAmount: 850 })] })
      expect(openingAfterEarlierChanges(opening, [putBack({ amount: 500 })], [], month).outstanding).toBe(900)
      expect(openingAfterEarlierChanges(opening, [putBack()], [putBack({ amount: 200 })], month).outstanding).toBe(650)
    })

    it('counts against a total whose withdrawals are unknown', () => {
      expect(openingAfterEarlierChanges({ outstanding: 600 }, [], [putBack()], month)).toMatchObject({ outstanding: 350 })
    })

    it('counts a balance correction upwards like any other put-back', () => {
      const correction = putBack({ ledgerCategory: 'Stability', isAccountBalanceAdjustment: true })
      expect(openingAfterEarlierChanges(opening, [], [correction], month).outstanding).toBe(350)
      expect(openingAfterEarlierChanges(opening, [correction], [], month).outstanding).toBe(850)
    })
  })

  describe('taking one put-back out altogether', () => {
    const month = (date: string) => date.slice(0, 7)
    const salary = (amount: number, date = '2026-05-28') => ({
      id: 'salary-split-Stability', date, description: 'Salary', category: 'Transfer', ledgerCategory: 'Transfer:Income->Stability', amount,
    } as Transaction)
    const parent = { id: 'salary', date: '2026-05-28', description: 'Salary', category: 'Salary', ledgerCategory: 'Income', amount: 4000 } as Transaction

    it('owes all of it again, a withdrawal it settled for good included', () => {
      // The roof is still open and older than the salary, so all 500 of the share went against money
      // owed: 300 to the roof, and 200 to one the queue no longer names.
      expect(openingWithoutPutBack(opening, [parent, salary(500)], month)).toEqual({
        outstanding: 1100, obligations: [owed({ remainingAmount: 900 })],
      })
    })

    it('owes only what it can see when nothing older is open', () => {
      expect(openingWithoutPutBack({ outstanding: 600, obligations: [owed({ date: '2026-05-30' })] }, [parent, salary(500)], month).outstanding).toBe(900)
      expect(openingWithoutPutBack({ outstanding: 0, obligations: [] }, [parent, salary(500)], month).outstanding).toBe(0)
    })
  })

  it('does not reopen a withdrawal that was already settled', () => {
    const settled = { outstanding: 0, obligations: [] }
    expect(openingAfterEarlierChanges(settled, [withdrawal()], [withdrawal({ amount: -950 })])).toBe(settled)
  })
})
