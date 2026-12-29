import { describe, expect, it } from 'vitest'
import { renderHook } from '@testing-library/react'
import type { StabilityRecovery, StabilityReloadObligation, Transaction } from '../../../types'
import { stabilityRecoveryFixture } from '../../../test/fixtures/stabilityRecovery'
import { getInitialState } from './transactionFormReducer'
import {
  hasSavedTopUpCycleMismatch,
  isDateInStabilityTopUpCycle,
  useStabilityTopUpOffer,
} from './useStabilityTopUpOffer'
import type { StabilityTopUpContext } from './useTransactionFormOptions'

const recovery: StabilityRecovery = stabilityRecoveryFixture({
  isActive: true,
  markedTotal: 1000,
  currentBalance: 9000,
  outstandingShortfall: 1000,
  cycleKey: '2026-09',
  paymentThisCycle: 333.34,
  dueThisCycle: 333.34,
  status: 'due',
  estimatedCyclesLeft: 3,
})

const context: StabilityTopUpContext = {
  recovery,
  cycleYear: 2026,
  cycleMonthIndex: 8,
  cycleDay: 28,
  essentialsAlloc: 0.5,
  growthAlloc: 0.25,
  stabilityAlloc: 0.15,
  rewardsAlloc: 0.1,
  essentialsBalance: 1000,
  growthBalance: 1000,
  rewardsBalance: 1000,
  stabilityOverflowRedirect: 'Growth 100%',
}

describe('isDateInStabilityTopUpCycle', () => {
  it('uses the posting date and configured cycle boundary', () => {
    expect(isDateInStabilityTopUpCycle('2026-08-28', context)).toBe(true)
    expect(isDateInStabilityTopUpCycle('2026-09-27', context)).toBe(true)
    expect(isDateInStabilityTopUpCycle('2026-08-27', context)).toBe(false)
    expect(isDateInStabilityTopUpCycle('2026-09-28', context)).toBe(false)
  })

  it('does not offer against missing context or malformed dates', () => {
    expect(isDateInStabilityTopUpCycle('2026-08-28', undefined)).toBe(false)
    expect(isDateInStabilityTopUpCycle('not-a-date', context)).toBe(false)
  })
})

describe('hasSavedTopUpCycleMismatch', () => {
  it('requires explicit removal before a saved reimbursement moves cycles', () => {
    const state = {
      ...getInitialState('2026-08-30', 'Salary'),
      mode: 'edit' as const,
      originalDate: '2026-08-30',
      date: '2026-09-28',
      stabilityTopUpAccepted: true,
      stabilityTopUpAmount: '250.00',
    }

    expect(hasSavedTopUpCycleMismatch(state, context.cycleDay)).toBe(true)
    expect(hasSavedTopUpCycleMismatch({ ...state, stabilityTopUpAccepted: false }, context.cycleDay)).toBe(false)
    expect(hasSavedTopUpCycleMismatch({ ...state, date: '2026-09-27' }, context.cycleDay)).toBe(false)
  })
})

describe('useStabilityTopUpOffer', () => {
  it('uses the balance before the original salary for the cap preview', () => {
    const salary = { id: 'salary', date: '2026-08-30', description: 'Salary', category: 'Salary', ledgerCategory: 'Income', amount: 1000 }
    const child = { ...salary, id: 'salary-split-Stability', ledgerCategory: 'Transfer:Income->Stability', category: 'Transfer', amount: 500 }
    const { result } = renderHook(() => useStabilityTopUpOffer({
      state: { ...getInitialState(salary.date, 'Salary'), mode: 'edit', originalTransaction: salary, transactionType: 'inflow', ledgerCategory: 'Income', amount: '1000' },
      transactions: [],
      cycleDay: 28,
      stabilityTopUpContext: { ...context, transactions: [salary, child], recovery: { ...recovery, currentBalance: 10000 } },
    }))
    expect(result.current.incomeStabilityBalance).toBe(9500)
  })

  it('caps an edited salary\'s reimbursement with the shares it was posted under, as the server does', () => {
    const salary = { id: 'salary', date: '2026-08-30', postedAt: '2026-08-30T03:00:00.000Z', description: 'Salary', category: 'Salary', ledgerCategory: 'Income', amount: 1000 }
    const planHistory = [
      { effectiveAt: '1970-01-01T00:00:00.000Z', target: 10000, essentialsAlloc: 0.2, growthAlloc: 0.2, stabilityAlloc: 0.4, rewardsAlloc: 0.2, stabilityOverflowRedirect: null },
      { effectiveAt: '2026-09-01T00:00:00.000Z', target: 10000, essentialsAlloc: 0.5, growthAlloc: 0.25, stabilityAlloc: 0.15, rewardsAlloc: 0.1, stabilityOverflowRedirect: null },
    ]
    const offerFor = (history?: typeof planHistory) => renderHook(() => useStabilityTopUpOffer({
      state: { ...getInitialState(salary.date, 'Salary'), mode: 'edit', originalTransaction: salary, transactionType: 'inflow', ledgerCategory: 'Income', amount: '1000' },
      transactions: [],
      cycleDay: 28,
      stabilityTopUpContext: {
        ...context,
        planHistory: history,
        transactions: [salary],
        recovery: { ...recovery, currentBalance: 8000, dueThisCycle: 1000 },
      },
    })).result.current.topUpOffer?.maxTopUp

    // Only the 60% the other three buckets received back then can be moved, not today's 85%.
    expect(offerFor(planHistory)).toBe(600)
    expect(offerFor()).toBe(850)
  })

  // A Growth commitment's earmark is promised money; a top-up drawn from Growth must leave it,
  // the same way Essentials bills and Rewards commitments are already left alone.
  it('keeps what Growth commitments hold out of the Growth draw', () => {
    const offerFor = (growthCommitted?: number) => renderHook(() => useStabilityTopUpOffer({
      state: { ...getInitialState('2026-08-30', 'Salary'), transactionType: 'inflow', ledgerCategory: 'Income', amount: '1000' },
      transactions: [],
      cycleDay: 28,
      stabilityTopUpContext: { ...context, recovery: { ...recovery, growthCommitted } },
    })).result.current.topUpOffer

    const unprotected = offerFor()
    // Growth holds 1,000 and this salary sends it 250; a commitment holding all 1,250 leaves no
    // Growth money a top-up could take, so Growth caps the safe amount at zero.
    const protectedOffer = offerFor(1250)

    expect(unprotected?.safeCap ?? 0).toBeGreaterThan(0)
    expect(unprotected?.limitedBy).not.toBe('Growth')
    expect(protectedOffer?.safeCap).toBe(0)
    expect(protectedOffer?.limitedBy).toBe('Growth')
  })

  it('takes a salary moved in from an earlier cycle out of the cap preview balance', () => {
    // Dated Jul 30 (the July cycle), now being moved into the August cycle: the balance still
    // holds its 500 at the old date.
    const salary = { id: 'salary', date: '2026-07-30', description: 'Salary', category: 'Salary', ledgerCategory: 'Income', amount: 1000 }
    const child = { ...salary, id: 'salary-split-Stability', ledgerCategory: 'Transfer:Income->Stability', category: 'Transfer', amount: 500 }
    const { result } = renderHook(() => useStabilityTopUpOffer({
      state: { ...getInitialState('2026-08-30', 'Salary'), mode: 'edit', originalTransaction: salary, transactionType: 'inflow', ledgerCategory: 'Income', amount: '1000' },
      transactions: [salary, child],
      cycleDay: 28,
      stabilityTopUpContext: { ...context, transactions: [], recovery: { ...recovery, currentBalance: 10000 } },
    }))
    expect(result.current.incomeStabilityBalance).toBe(9500)
  })

  it('updates edit-mode offer when queued target changes arrive via planPoints and currentCycleKey', () => {
    const originalSalary = {
      id: 'salary-1',
      date: '2026-08-30',
      description: 'Salary',
      category: 'Income',
      ledgerCategory: 'Income',
      amount: 1000,
      stabilityRecoveryTopUpAmount: 50,
    }
    const splitChild = {
      id: 'salary-1-split-Stability',
      date: '2026-08-30',
      description: 'Stability split',
      category: 'Transfer',
      ledgerCategory: 'Transfer:Income->Stability',
      amount: 200,
    }
    const transactions = [originalSalary, splitChild]

    const state = {
      ...getInitialState('2026-08-30', 'Salary'),
      mode: 'edit' as const,
      editingId: 'salary-1',
      transactionType: 'inflow' as const,
      ledgerCategory: 'Income' as const,
      amount: '1000',
      date: '2026-08-30',
    }

    const baseContext: StabilityTopUpContext = {
      ...context,
      recovery: {
        ...recovery,
        currentBalance: 9000,
        target: 10000,
        outstandingShortfall: 1000,
      },
    }

    const { result: withoutPoints } = renderHook(() =>
      useStabilityTopUpOffer({
        state,
        transactions,
        cycleDay: 28,
        stabilityTopUpContext: baseContext,
      }),
    )

    const { result: withPoints } = renderHook(() =>
      useStabilityTopUpOffer({
        state,
        transactions,
        cycleDay: 28,
        stabilityTopUpContext: {
          ...baseContext,
          planPoints: [
            { effectiveAt: '2026-08-30T00:00:00.000Z', target: 8950 },
          ],
          currentCycleKey: '2026-08',
        },
      }),
    )

    expect(withoutPoints.current.topUpOffer?.proposedTopUp).toBeGreaterThan(0)
    expect(withPoints.current.topUpOffer).toBeNull()
  })

  it('lets the salary\'s own share cover the one fixed payment while a new withdrawal waits', () => {
    const originalSalary = {
      id: 'salary-1',
      date: '2026-08-30',
      description: 'Salary',
      category: 'Income',
      ledgerCategory: 'Income',
      amount: 2000,
    }
    const stabilityChild = {
      id: 'salary-1-split-Stability',
      date: '2026-08-30',
      description: 'Stability split',
      category: 'Transfer',
      ledgerCategory: 'Transfer:Income->Stability',
      amount: 300,
    }
    const augustDrawdown = {
      id: 'drawdown-aug',
      date: '2026-08-30',
      description: 'Car repair',
      category: 'Stability',
      ledgerCategory: 'Stability',
      amount: -300,
      stabilityReloadIntent: 'Required' as const,
    }

    const state = {
      ...getInitialState('2026-08-30', 'Salary'),
      mode: 'edit' as const,
      editingId: 'salary-1',
      transactionType: 'inflow' as const,
      ledgerCategory: 'Income' as const,
      amount: '2000',
      date: '2026-08-30',
    }

    const { result } = renderHook(() =>
      useStabilityTopUpOffer({
        state,
        transactions: [originalSalary, stabilityChild, augustDrawdown],
        cycleDay: 28,
        stabilityTopUpContext: {
          ...context,
          currentCycleKey: '2026-08',
          recovery: {
            ...recovery,
            target: 20000,
            currentBalance: 9000,
            markedTotal: 900,
            outstandingShortfall: 900,
            openingOutstanding: 600,
            openingOldestDate: '2026-06-30',
            openingObligations: [{
              transactionId: 'drawdown-jun',
              originalAmount: 600,
              remainingAmount: 600,
              date: '2026-06-30',
            }],
          },
        },
      }),
    )

    // June's 600 asks 200 this cycle -- a missed earlier payment is not added on -- and August's
    // 300 starts next cycle. This salary's own 300 Stability share already covers the 200, so the form names the whole 300.
    expect(result.current.topUpOffer?.coveredBySalaryShare).toBe(300)
    expect(result.current.topUpOffer?.requestedTopUp).toBe(0)
    expect(result.current.topUpOffer?.proposedTopUp).toBe(0)
    expect(result.current.topUpOffer?.isDeferred).toBe(false)
  })

  // One withdrawal of 1,000 and a 2,000 salary whose ordinary share is 300. The fund holds 4,300.
  describe('on a salary already recorded', () => {
    const salary = (date: string, topUp = 0) => ({
      id: 'salary', date, postedAt: `${date}T03:00:00.000Z`, description: 'Salary', category: 'Salary',
      ledgerCategory: 'Income', amount: 2000, stabilityRecoveryTopUpAmount: topUp,
    })
    const share = (date: string, amount = 300) => ({
      ...salary(date), id: 'salary-split-Stability', category: 'Transfer', ledgerCategory: 'Transfer:Income->Stability', amount,
    })
    const taken = (date: string) => ({
      id: 'car', date, postedAt: `${date}T03:00:00.000Z`, description: 'Car', category: 'Transfer',
      ledgerCategory: 'Transfer:Stability->Essentials', amount: 1000, stabilityReloadIntent: 'Required' as const, stabilityRepaymentCycles: 10,
    })
    const offer = (original: ReturnType<typeof salary>, rows: Transaction[], earlier: Transaction[], owed: number, opening: StabilityReloadObligation[], date = '2026-09-05') =>
      renderHook(() => useStabilityTopUpOffer({
        state: {
          ...getInitialState(date, 'Salary'), mode: 'edit', originalTransaction: original, originalDate: original.date,
          transactionType: 'inflow', ledgerCategory: 'Income', amount: '2000',
        },
        transactions: earlier,
        cycleDay: 28,
        stabilityTopUpContext: {
          ...context, currentCycleKey: '2026-08', transactions: rows,
          recovery: {
            ...recovery, cycleKey: '2026-08', currentBalance: 4300, outstandingShortfall: owed,
            openingOutstanding: opening.reduce((sum, item) => sum + item.remainingAmount, 0), openingObligations: opening,
          },
        },
      })).result.current.topUpOffer

    it('lets one moved in from an earlier cycle cover all that is left owed', () => {
      const carried = [{ transactionId: 'car', originalAmount: 1000, remainingAmount: 700, date: '2026-07-05', repaymentCycles: 10 }]
      expect(offer(salary('2026-08-20'), [], [salary('2026-08-20'), share('2026-08-20')], 700, carried)?.maxTopUp).toBe(700)
    })

    it('counts what it repaid on a withdrawal that is settled by now', () => {
      // 200 of the share finished an older withdrawal, so only 100 of it shows on this one.
      const carried = [{ transactionId: 'car', originalAmount: 1000, remainingAmount: 900, date: '2026-07-05', repaymentCycles: 10 }]
      expect(offer(salary('2026-08-20'), [], [salary('2026-08-20'), share('2026-08-20')], 900, carried)?.maxTopUp).toBe(900)
    })

    it('may cover the whole of a withdrawal recorded after it', () => {
      const rows = [salary('2026-08-30'), share('2026-08-30'), taken('2026-09-02')]
      expect(offer(salary('2026-08-30'), rows, [], 1000, [], '2026-08-30')?.maxTopUp).toBe(1000)
    })

    it('keeps the top-up it was saved with, however much came in since', () => {
      const saved = salary('2026-08-30', 250)
      const later = { ...share('2026-09-03', 600), id: 'later', ledgerCategory: 'Transfer:Growth->Stability' }
      const carried = [{ transactionId: 'car', originalAmount: 1000, remainingAmount: 1000, date: '2026-07-05', repaymentCycles: 10 }]
      // 600 since then left 100 of the salary's 550 with nothing to repay.
      expect(offer(saved, [saved, share('2026-08-30', 550), later], [], 0, carried, '2026-08-30')?.maxTopUp).toBe(250)
    })
  })
})
