import { describe, expect, it } from 'vitest'
import { stabilityRecoveryFixture, stabilityWithdrawalFixture } from '../test/fixtures/stabilityRecovery'
import { replayStabilityReload } from './stabilityRecoveryReplay'
import { buildStabilitySchedule, stabilityFundParts, targetClearsAfter } from './stabilitySchedule'

const car = stabilityWithdrawalFixture({ transactionId: 'car', originCycleKey: '2026-06', originalAmount: 450, remainingAtStart: 245, remainingAmount: 125, repaymentCycles: 3, share: 150 })
const vet = stabilityWithdrawalFixture({ transactionId: 'vet', originCycleKey: '2026-06', originalAmount: 226.77, remainingAtStart: 226.77, remainingAmount: 226.77, repaymentCycles: 3, share: 75.59 })

describe('buildStabilitySchedule', () => {
  it('lists every payment and the cycle each withdrawal is cleared in, each on its own plan', () => {
    const { cycles, clearsIn } = buildStabilitySchedule(stabilityRecoveryFixture({
      cycleKey: '2026-07', putBackThisCycle: 120, outstandingShortfall: 351.77, withdrawals: [car, vet],
    }))
    expect(cycles).toEqual([
      { cycleKey: '2026-07', payment: 105.59, owedAfter: 246.18 },
      { cycleKey: '2026-08', payment: 170.59, owedAfter: 75.59 },
      { cycleKey: '2026-09', payment: 75.59, owedAfter: 0 },
    ])
    expect(cycles.reduce((sum, cycle) => sum + cycle.payment, 0)).toBeCloseTo(351.77, 2)
    expect([...clearsIn]).toEqual([['car', '2026-08'], ['vet', '2026-09']])
  })

  it('ends with the payment that fills the fund, which clears every withdrawal left', () => {
    const { cycles, clearsIn } = buildStabilitySchedule(stabilityRecoveryFixture({
      cycleKey: '2026-07', putBackThisCycle: 120, outstandingShortfall: 351.77, withdrawals: [car, vet],
      target: 1000, currentBalance: 850,
    }))
    expect(cycles).toEqual([
      { cycleKey: '2026-07', payment: 105.59, owedAfter: 246.18 },
      { cycleKey: '2026-08', payment: 44.41, owedAfter: 0 },
    ])
    expect([...clearsIn]).toEqual([['car', '2026-08'], ['vet', '2026-08']])
  })

  it('skips what is already paid back and is empty once nothing is owed', () => {
    const paid = { ...car, remainingAmount: 0 }
    expect(buildStabilitySchedule(stabilityRecoveryFixture({ cycleKey: '2026-07', withdrawals: [paid] }))).toEqual({ cycles: [], clearsIn: new Map() })
  })
})

// The plan is a promise about the replay: pay exactly what it lists and the IOU must end in the
// cycle it names, whether that is because everything is back or because the fund is full.
describe('following the plan', () => {
  it('clears the IOU in the cycle it names, for any mix of withdrawals and target', () => {
    let seed = 20_261_229
    const random = (max: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
      return seed % max
    }
    let endedAtTarget = 0
    for (let run = 0; run < 400; run += 1) {
      const target = 10_000
      const taken = Array.from({ length: 1 + random(3) }, (_, index) => ({
        id: `w${index}`, amount: (1 + random(300_000)) / 100, term: 1 + random(12),
      }))
      // A correction after the withdrawals can leave less room than is owed.
      const owed = taken.reduce((sum, item) => sum + item.amount, 0)
      const room = Math.round((random(2) ? owed : owed * (1 + random(99)) / 100) * 100) / 100 || 0.01
      let balance = Math.round((target - room) * 100) / 100
      let obligations = taken.map(({ id, amount, term }) => ({
        transactionId: id, originalAmount: amount, remainingAmount: amount, date: '2026-06-10', repaymentCycles: term,
      }))
      const { cycles, clearsIn } = buildStabilitySchedule(stabilityRecoveryFixture({
        cycleKey: '2026-06', target, currentBalance: balance, outstandingShortfall: owed,
        withdrawals: taken.map(({ id, amount, term }) => stabilityWithdrawalFixture({
          transactionId: id, originCycleKey: '2026-06', originalAmount: amount, remainingAtStart: amount, remainingAmount: amount, repaymentCycles: term,
        })),
      }))

      for (const cycle of cycles) {
        const outstanding = Math.round(obligations.reduce((sum, item) => sum + item.remainingAmount, 0) * 100) / 100
        expect(outstanding).toBeGreaterThan(0)
        const after = replayStabilityReload({ outstanding, obligations }, balance, target, [
          { id: `pay-${cycle.cycleKey}`, date: `${cycle.cycleKey}-15`, change: cycle.payment, repayment: cycle.payment, marked: false },
        ])
        balance = Math.round((balance + cycle.payment) * 100) / 100
        expect(after.outstanding).toBeCloseTo(cycle.owedAfter, 2)
        for (const item of after.obligations) {
          if (item.remainingAmount <= 0) expect(clearsIn.get(item.transactionId)).toBe(cycle.cycleKey)
        }
        obligations = after.obligations.filter(item => item.remainingAmount > 0) as typeof obligations
        if (after.clearedAtTarget > 0) endedAtTarget += 1
      }
      expect(cycles.at(-1)?.owedAfter).toBe(0)
      expect(obligations).toEqual([])
    }
    expect(endedAtTarget).toBeGreaterThan(50)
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
