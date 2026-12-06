import { describe, expect, it } from 'vitest'
import type { SavingsGoal } from '../types'
import { calculateFreeRewardsBalance, getRewardsAvailability, pendingRewardsAmount, priorCycleUnpaidAmount, rewardFundingProgress } from './freeRewards'

function goal(overrides: Partial<SavingsGoal> = {}): SavingsGoal {
  return {
    id: 1,
    name: 'Goal',
    targetAmount: 1000,
    earmarkedAmount: 300,
    targetDate: '2026-09-20',
    priority: 'Medium',
    status: 'active',
    isRecurring: false,
    recurrenceMonths: 12,
    cycleFundedAmount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('free Rewards calculation', () => {
  it('subtracts active Rewards earmarks and pending Rewards bills', () => {
    expect(calculateFreeRewardsBalance(1000, [goal()], 150)).toBe(550)
    expect(getRewardsAvailability(1000, [goal()], 150)).toEqual({ committed: 450, freeToSpend: 550 })
  })

  it('ignores completed, Essentials, and pending-delete commitments', () => {
    expect(calculateFreeRewardsBalance(1000, [
      goal({ id: 1, status: 'completed', earmarkedAmount: 200 }),
      goal({ id: 2, fundingBucket: 'Essentials', earmarkedAmount: 300 }),
      goal({ id: 3, isPendingDelete: true, earmarkedAmount: 400 }),
    ], 0)).toBe(1000)
  })

  it('keeps free money at zero when commitments exceed the Rewards balance', () => {
    expect(getRewardsAvailability(200, [goal()], 50)).toEqual({ committed: 350, freeToSpend: 0 })
  })

  it('matches pending bills by exact bucket ledger category only', () => {
    expect(pendingRewardsAmount([
      { status: 'Pending', amount: 150, ledgerCategory: 'rewards' },
      { status: 'Pending', amount: 90, ledgerCategory: 'Essentials' },
      { status: 'Pending', amount: 60, ledgerCategory: '' },
      { status: 'Paid', amount: 40, ledgerCategory: 'Rewards' },
    ])).toBe(150)
  })
})

describe('rewardFundingProgress', () => {
  it('reports the share of the price the free balance covers', () => {
    expect(rewardFundingProgress(375, 1_500)).toEqual({ pct: 25, canAfford: false })
    expect(rewardFundingProgress(2_000, 1_500)).toEqual({ pct: 100, canAfford: true })
  })

  it('never yields NaN or a ready-to-buy reward when the price is unusable', () => {
    for (const price of [0, -10, Number.NaN, undefined as unknown as number]) {
      expect(rewardFundingProgress(0, price)).toEqual({ pct: 0, canAfford: false })
    }
  })
})

describe('priorCycleUnpaidAmount', () => {
  const due = (recurringPaymentId: string, billingDate: string, amount: number, ledgerCategory = 'Rewards', status = 'Pending') =>
    ({ recurringPaymentId, billingDate, amount, ledgerCategory, status })

  it('holds back bills left unpaid in earlier cycles, skipping ones the current cycle already counts', () => {
    const dueBills = [
      due('streaming', '2026-06-10', 300, 'Rewards', 'PartiallyPaid'),
      due('streaming', '2026-07-10', 400),
      due('gym', '2026-05-20', 120),
      due('rent', '2026-06-01', 1500, 'Essentials'),
    ]
    const currentCycle = [{ recurringPaymentId: 'streaming', dueDate: '2026-07-10' }]

    expect(priorCycleUnpaidAmount(dueBills, currentCycle, 'Rewards')).toBe(420)
    expect(priorCycleUnpaidAmount(dueBills, currentCycle, 'essentials')).toBe(1500)
  })

  it('ignores settled bills and missing data', () => {
    expect(priorCycleUnpaidAmount([due('gym', '2026-05-20', 120, 'Rewards', 'Paid')], [], 'Rewards')).toBe(0)
    expect(priorCycleUnpaidAmount(undefined, undefined, 'Rewards')).toBe(0)
  })
})
