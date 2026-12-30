import { describe, expect, it } from 'vitest'
import type { SavingsGoal } from '../types'
import { calculateFreeRewardsBalance, getBucketAvailability, getBucketTiedMoney, pendingRewardsAmount, pendingBucketBills, priorCycleUnpaidAmount, rewardFundingProgress } from './freeRewards'

function goal(overrides: Partial<SavingsGoal> = {}): SavingsGoal {
  return {
    id: 1,
    name: 'Goal',
    fundingBucket: 'Rewards',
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
    expect(getBucketAvailability(1000, [goal()], 150, 'Rewards')).toEqual({ committed: 450, freeToSpend: 550 })
  })

  it('ignores completed, Essentials, and pending-delete commitments', () => {
    expect(calculateFreeRewardsBalance(1000, [
      goal({ id: 1, status: 'completed', earmarkedAmount: 200 }),
      goal({ id: 2, fundingBucket: 'Essentials', earmarkedAmount: 300 }),
      goal({ id: 3, isPendingDelete: true, earmarkedAmount: 400 }),
    ], 0)).toBe(1000)
  })

  it('keeps free money at zero when commitments exceed the Rewards balance', () => {
    expect(getBucketAvailability(200, [goal()], 50, 'Rewards')).toEqual({ committed: 350, freeToSpend: 0 })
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

// A commitment can draw on Growth or Stability, and the server holds those buckets' bills back
// from the pool just as it does for Rewards; the page has to use the same total.
describe('pendingBucketBills', () => {
  it('adds this cycle\'s unsettled bills to earlier arrears for the named bucket only', () => {
    const dashboard = {
      activeRecurringPayments: [
        { recurringPaymentId: 'robo', dueDate: '2026-07-05', status: 'Pending', amount: 200, ledgerCategory: 'Growth' },
        { recurringPaymentId: 'rent', dueDate: '2026-07-01', status: 'Pending', amount: 1500, ledgerCategory: 'Essentials' },
      ],
      pendingNotifications: [
        { recurringPaymentId: 'robo', billingDate: '2026-06-05', amount: 150, ledgerCategory: 'Growth', status: 'Pending' },
        { recurringPaymentId: 'robo', billingDate: '2026-07-05', amount: 200, ledgerCategory: 'Growth', status: 'Pending' },
      ],
    } as unknown as Parameters<typeof pendingBucketBills>[0]

    expect(pendingBucketBills(dashboard, 'Growth')).toBe(350)
    expect(pendingBucketBills(dashboard, 'Stability')).toBe(0)
    expect(pendingBucketBills(undefined, 'Growth')).toBe(0)
  })
})

describe('getBucketTiedMoney', () => {
  it('splits a bucket into commitments, bills and free money, naming the largest commitment first', () => {
    const goals = [
      goal({ id: 1, name: 'Holiday', earmarkedAmount: 100, fundingBucket: 'Stability' }),
      goal({ id: 2, name: 'Car service', earmarkedAmount: 300, fundingBucket: 'Stability' }),
      goal({ id: 3, name: 'Rewards goal', earmarkedAmount: 50, fundingBucket: 'Rewards' }),
    ]
    expect(getBucketTiedMoney(1000, goals, 150, 'Stability')).toEqual({
      goals: 400, bills: 150, free: 450, short: 0, commitments: ['Car service', 'Holiday'],
      held: [{ name: 'Car service', amount: 300 }, { name: 'Holiday', amount: 100 }],
    })
  })

  it('says how short a bucket is when it has spent money its commitments hold', () => {
    const goals = [goal({ name: 'Holiday', earmarkedAmount: 500, fundingBucket: 'Stability' })]
    expect(getBucketTiedMoney(320.1, goals, 0, 'Stability')).toMatchObject({ free: 0, short: 179.9 })
  })
})
