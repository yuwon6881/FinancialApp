import { describe, expect, it } from 'vitest'
import { stabilityRecoveryFixture, stabilityWithdrawalFixture } from '../test/fixtures/stabilityRecovery'
import { buildStabilitySchedule, stabilityFundParts, targetClearsAfter } from './stabilitySchedule'

const car = stabilityWithdrawalFixture({ transactionId: 'car', originCycleKey: '2026-06', originalAmount: 450, remainingAtStart: 245, remainingAmount: 125, repaymentCycles: 3, share: 150 })
const vet = stabilityWithdrawalFixture({ transactionId: 'vet', originCycleKey: '2026-06', originalAmount: 226.77, remainingAtStart: 226.77, remainingAmount: 226.77, repaymentCycles: 3, share: 75.59 })

describe('buildStabilitySchedule', () => {
  it('lists every payment and the cycle each withdrawal is cleared in, oldest first', () => {
    const { cycles, clearsIn } = buildStabilitySchedule(stabilityRecoveryFixture({
      cycleKey: '2026-07', putBackThisCycle: 120, outstandingShortfall: 351.77, withdrawals: [car, vet],
    }))
    expect(cycles).toEqual([
      { cycleKey: '2026-07', payment: 105.59, owedAfter: 246.18 },
      { cycleKey: '2026-08', payment: 95, owedAfter: 151.18 },
      { cycleKey: '2026-09', payment: 75.59, owedAfter: 75.59 },
      { cycleKey: '2026-10', payment: 75.59, owedAfter: 0 },
    ])
    expect(cycles.reduce((sum, cycle) => sum + cycle.payment, 0)).toBeCloseTo(351.77, 2)
    expect([...clearsIn]).toEqual([['car', '2026-08'], ['vet', '2026-10']])
  })

  it('skips what is already paid back and is empty once nothing is owed', () => {
    const paid = { ...car, remainingAmount: 0 }
    expect(buildStabilitySchedule(stabilityRecoveryFixture({ cycleKey: '2026-07', withdrawals: [paid] }))).toEqual({ cycles: [], clearsIn: new Map() })
  })
})

describe('targetClearsAfter', () => {
  it('speaks up only when the fund fills before the IOU ends', () => {
    expect(targetClearsAfter({ target: 1000, currentBalance: 800, outstandingShortfall: 350 })).toBe(200)
    expect(targetClearsAfter({ target: 1000, currentBalance: 600, outstandingShortfall: 350 })).toBeNull()
    expect(targetClearsAfter({ target: 0, currentBalance: 600, outstandingShortfall: 350 })).toBeNull()
    expect(targetClearsAfter({ target: 1000, currentBalance: 600, outstandingShortfall: 0 })).toBeNull()
  })
})

describe('stabilityFundParts', () => {
  it('always adds up to the target', () => {
    expect(stabilityFundParts({ target: 1000, currentBalance: 600, outstandingShortfall: 150 })).toEqual({ balance: 600, owed: 150, toSave: 250 })
    expect(stabilityFundParts({ target: 1000, currentBalance: 900, outstandingShortfall: 150 })).toEqual({ balance: 900, owed: 100, toSave: 0 })
    expect(stabilityFundParts({ target: 1000, currentBalance: -20, outstandingShortfall: 150 })).toEqual({ balance: 0, owed: 150, toSave: 850 })
    expect(stabilityFundParts({ target: 1000, currentBalance: 1500, outstandingShortfall: 0 })).toEqual({ balance: 1000, owed: 0, toSave: 0 })
  })
})
