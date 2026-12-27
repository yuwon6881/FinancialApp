import { renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { SavingsGoal } from '../../types'
import { useCommitmentsRewardsData } from './useCommitmentsRewardsData'

vi.mock('../../lib/useFinancialToday', () => {
  const today = new Date(2026, 6, 1)
  return { useFinancialToday: () => today }
})

it('does not reserve future Rewards income for a commitment already funded this cycle', () => {
  const commitment: SavingsGoal = {
    id: 1,
    name: 'Funded commitment',
    fundingBucket: 'Rewards',
    targetAmount: 100,
    earmarkedAmount: 100,
    targetDate: '2026-07-01',
    priority: 'Medium',
    status: 'active',
    isRecurring: false,
    recurrenceMonths: 12,
    createdAt: '2026-01-01',
    cycleFundedKey: '2026-07',
    cycleFundedAmount: 100,
  }
  const { result } = renderHook(() => useCommitmentsRewardsData({
    wishlist: [],
    savingsGoals: [commitment],
    rewardsBalance: 100,
    rewardsTarget: 100,
    pendingRewardsDeduction: 0,
    bucketBalances: { Essentials: 0, Growth: 0, Stability: 0, Rewards: 100 },
    pendingBucketDeductions: { Essentials: 0, Growth: 0, Stability: 0, Rewards: 0 },
    pastThreeMonthsRewardsAverage: 100,
    hasRewardsHistory: true,
    cycleDay: 1,
  }))

  expect(result.current.rewardTimeline(100)).toBe('about 1.0 months (Aug 1, 2026)')
})

// Bills on their own can exceed the balance. The next income clears them before it buys anything,
// which is how the server's own estimate (Ask AI) counts it.
it('counts bills the balance cannot cover before a reward, with no commitment in Rewards', () => {
  const timeline = (bills: number) => renderHook(() => useCommitmentsRewardsData({
    wishlist: [],
    savingsGoals: [],
    rewardsBalance: 50,
    rewardsTarget: 100,
    pendingRewardsDeduction: bills,
    bucketBalances: { Essentials: 0, Growth: 0, Stability: 0, Rewards: 50 },
    pendingBucketDeductions: { Essentials: 0, Growth: 0, Stability: 0, Rewards: bills },
    pastThreeMonthsRewardsAverage: 100,
    hasRewardsHistory: true,
    cycleDay: 1,
  })).result.current.rewardTimeline(100)

  expect(timeline(50)).toContain('Aug 1, 2026')
  expect(timeline(120)).toContain('Sep 1, 2026')
})
