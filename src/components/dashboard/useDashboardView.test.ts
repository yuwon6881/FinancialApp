import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { DashboardData, SavingsGoal, WishlistItem } from '../../types'
import { useDashboardView } from './useDashboardView'

vi.mock('../../lib/financialDate', async importOriginal => ({
  ...await importOriginal<typeof import('../../lib/financialDate')>(),
  financialDate: () => '2026-08-12',
}))

const dashboardData = {
  setting: { selectedMonth: 'Aug', selectedYear: 2026, cycleDay: 1, currency: 'USD', targetStabilityFund: 1000 },
  categories: [{ name: 'Rewards', remaining: 500, target: 0, budget: 0, allocation: 0.1, netChange: 0, incomeAllocated: 0 }],
  activeRecurringPayments: [
    { recurringPaymentId: 1, name: 'Music', amount: 20, status: 'Pending', dueDate: '2026-08-10', ledgerCategory: 'Rewards' },
  ],
  pendingNotifications: [
    { recurringPaymentId: 1, billingDate: '2026-07-10', amount: 15, status: 'Pending', ledgerCategory: 'Rewards' },
  ],
} as unknown as DashboardData

describe('useDashboardView', () => {
  it('holds back what earlier cycles left unpaid from today\'s balances, but not from a closed cycle\'s', () => {
    const view = (isCurrentCycle?: boolean) => renderHook(() => useDashboardView({
      dashboardData, wishlist: [], hideSensitive: false, hideBalanceAmounts: false, isCurrentCycle,
    })).result.current.pendingDeductionsByCategory.Rewards
    expect(view()).toBe(35)
    expect(view(false)).toBe(20)
  })

  // 465 is free after 35 of bills. The commitment still needs 100 of it this cycle, so a 400 reward
  // would leave the commitment short even though the money is there.
  it.each([
    { price: 400, ready: false },
    { price: 365, ready: true },
  ])('calls a $price reward ready only when this cycle\'s commitments keep their share', ({ price, ready }) => {
    const commitment: SavingsGoal = {
      id: 3, name: 'Insurance', fundingBucket: 'Rewards', targetAmount: 100, earmarkedAmount: 0,
      targetDate: '2026-08-31', priority: 'Medium', status: 'active', isRecurring: false, recurrenceMonths: 12,
      cycleFundedAmount: 0, createdAt: '2026-01-01',
    }
    const goal = renderHook(() => useDashboardView({
      dashboardData,
      wishlist: [{ id: 1, name: 'Camera', price, isActive: true, isPurchased: false, priority: 'Medium', createdAt: '2026-01-01' } as WishlistItem],
      savingsGoals: [commitment],
      hideSensitive: false,
      hideBalanceAmounts: false,
    })).result.current.wishlistGoal

    expect(goal).toMatchObject({ rewardsBalance: 465, pct: 100, canAfford: ready })
  })
})
