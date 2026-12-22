import { describe, expect, it } from 'vitest'
import type { Transaction } from '@/types'
import { stabilityRecoveryFixture, stabilityWithdrawalFixture } from '../test/fixtures/stabilityRecovery'
import { projectStabilityRecovery, projectStabilityReloadStatuses } from './stabilityRecovery'

const row = (overrides: Partial<Transaction>): Transaction => ({
  id: 'row', date: '2026-07-05', description: 'Row', category: 'Transfer', ledgerCategory: 'Stability', amount: 0, ...overrides,
} as Transaction)

describe('queued work on an earlier cycle\'s withdrawal', () => {
  const roof = row({ id: 'roof', date: '2026-06-10', amount: -900, stabilityReloadIntent: 'Required', stabilityRepaymentCycles: 3 })
  const recovery = stabilityRecoveryFixture({
    isActive: true, markedTotal: 900, currentBalance: 9100, outstandingShortfall: 900, status: 'due',
    paymentThisCycle: 300, dueThisCycle: 300, paymentNextCycle: 300, estimatedCyclesLeft: 3,
    openingOutstanding: 900, openingOldestDate: '2026-06-10',
    openingObligations: [{ transactionId: 'roof', originalAmount: 900, remainingAmount: 900, date: '2026-06-10', repaymentCycles: 3 }],
    withdrawals: [stabilityWithdrawalFixture({ transactionId: 'roof' })],
  })
  const project = (projected: Transaction[], projectedBalance: number) => projectStabilityRecovery({
    recovery, baseTransactions: [], projectedTransactions: [], projectedBalance,
    currentCycleKey: '2026-07', cycleDay: 1, earlier: { base: [roof], projected },
  })

  it('stops asking for it as soon as the delete is queued', () => {
    expect(project([], 10000)).toMatchObject({
      outstandingShortfall: 0, paymentThisCycle: 0, isActive: false, status: 'clear', withdrawals: [], openingObligations: [],
    })
  })

  it('asks for the new share as soon as the amount and term change', () => {
    const edited = project([{ ...roof, amount: -600, stabilityRepaymentCycles: 6 }], 9400)
    expect(edited).toMatchObject({ outstandingShortfall: 600, paymentThisCycle: 100, dueThisCycle: 100 })
    expect(edited.withdrawals).toMatchObject([{ transactionId: 'roof', originalAmount: 600, share: 100, repaymentCycles: 6 }])
  })
})

describe('a queued target cut', () => {
  it('reports what the cut settles instead of cancelling it out', () => {
    // Opening owes 2000, 500 already went back; 8500 is over the new 8000 target.
    const putBack = row({ id: 'put-back', date: '2026-07-02', postedAt: '2026-07-02T08:00:00.000Z', amount: 500, ledgerCategory: 'Transfer:Growth->Stability' })
    const recovery = stabilityRecoveryFixture({
      isActive: true, currentBalance: 8500, outstandingShortfall: 1500, putBackThisCycle: 500, status: 'covered',
      openingOutstanding: 2000, openingOldestDate: '2026-06-10',
      openingObligations: [{ transactionId: 'roof', originalAmount: 2000, remainingAmount: 2000, date: '2026-06-10' }],
      planPoints: [{ effectiveAt: '1970-01-01T00:00:00.000Z', target: 10000 }],
    })
    const planPoints = [...recovery.planPoints!, { effectiveAt: '2026-07-06T08:00:00.000Z', target: 8000 }]
    const projected = projectStabilityRecovery({
      recovery, baseTransactions: [putBack], projectedTransactions: [putBack], projectedBalance: 8500,
      planPoints, currentCycleKey: '2026-07', cycleDay: 1,
    })
    expect(projected).toMatchObject({ target: 8000, outstandingShortfall: 0, clearedAtTargetThisCycle: 1500, planPoints })
  })
})

describe('withdrawal labels on an earlier cycle', () => {
  const drawdown = row({ id: 'june', date: '2026-06-10', amount: -400, stabilityReloadIntent: 'Required', stabilityReloadStatus: 'Complete' })
  // The June figures: this cycle alone has no idea July put the money back.
  const recovery = stabilityRecoveryFixture({
    cycleKey: '2026-06', isActive: true, currentBalance: 9600, outstandingShortfall: 400, openingOutstanding: 0, openingObligations: [],
  })
  const statuses = (projectedTransactions: Transaction[], projectedBalance = 9600) => Object.fromEntries(projectStabilityReloadStatuses({
    recovery, baseTransactions: [drawdown], projectedTransactions, projectedBalance,
  }).map(item => [item.id, item.stabilityReloadStatus]))

  it('keeps the server\'s answer, which knows what later cycles put back', () => {
    expect(statuses([drawdown])).toEqual({ june: 'Complete' })
  })

  it('changes it only when queued work changes this row', () => {
    const putBack = row({ id: 'queued', date: '2026-06-20', amount: 100, ledgerCategory: 'Transfer:Growth->Stability' })
    expect(statuses([{ ...drawdown, stabilityReloadStatus: 'Outstanding' }, putBack], 9700).june).toBe('PartlyRepaid')
    expect(statuses([{ ...drawdown, stabilityReloadIntent: 'NotRequired' }]).june).toBe('NotRequired')
  })

  it('leaves a withdrawal being deleted out of the queue but still on the list', () => {
    const second = row({ id: 'second', date: '2026-06-12', amount: -100, stabilityReloadIntent: 'Required' })
    const putBack = row({ id: 'back', date: '2026-06-20', amount: 100, ledgerCategory: 'Transfer:Growth->Stability' })
    expect(statuses([{ ...drawdown, isPendingDelete: true }, second, putBack], 10000)).toMatchObject({ june: 'Complete', second: 'Complete' })
  })
})
