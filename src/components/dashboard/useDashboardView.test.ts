import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { DashboardData } from '../../types'
import { useDashboardView } from './useDashboardView'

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
})
