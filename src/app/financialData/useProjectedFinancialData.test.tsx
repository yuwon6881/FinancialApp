import { renderHook } from '@testing-library/react'
import { beforeAll, describe, expect, it } from 'vitest'
import type { DashboardData, LedgerAccount, Transaction } from '../../types'
import type { QueuedOp } from '../../lib/outbox'
import { loadDashboardProjector } from '../useOptimisticDashboard'
import { useProjectedFinancialData } from './useProjectedFinancialData'

const account = (id: string, remaining: number, name = id) => ({
  id, name, bucket: 'Essentials', kind: 'Bank', remaining, isArchived: false,
}) as LedgerAccount

const bucket = (name: string, remaining: number, accounts: NonNullable<DashboardData['categories'][number]['accounts']> = []) => ({
  name, allocation: .25, target: 0, incomeAllocated: 0, budget: remaining, netChange: 0, spent: 0, remaining, accounts,
})

const dashboard = {
  setting: {
    selectedMonth: 'Aug', selectedYear: 2026, cycleDay: 1, currency: 'MYR', targetStabilityFund: 0,
    essentialsAlloc: .5, growthAlloc: .2, stabilityAlloc: .2, rewardsAlloc: .1,
  },
  stats: { totalBalance: 300 },
  categories: [
    bucket('Essentials', 300, [{ id: 'bank', name: 'Bank', kind: 'Bank', remaining: 300 }]),
    bucket('Growth', 0), bucket('Stability', 0), bucket('Rewards', 0),
  ],
  activeRecurringPayments: [], pendingNotifications: [], trendPoints: [], last3TrendPoints: [], last6TrendPoints: [],
  monthlyCategoryBreakdown: [], last3CategoryBreakdown: [], last6CategoryBreakdown: [], yearlyCategoryBreakdown: [],
} as unknown as DashboardData

const add = (id: string, date: string, accountId = 'bank'): QueuedOp => ({
  id: `op-${id}`, entity: 'transaction', type: 'add', targetId: id, createdAt: 1, retryCount: 0,
  payload: { date, amount: -40, description: id, category: 'Food', ledgerCategory: 'Essentials', accountId },
})

function essentials(overrides: Partial<Parameters<typeof useProjectedFinancialData>[0]>) {
  const { result } = renderHook(() => useProjectedFinancialData({
    activeOps: [], selectedMonth: 'Aug', selectedYear: 2026, dashboardData: dashboard, transactions: [],
    pendingLedgerTransactions: [], recurringPayments: [], wishlist: [], savingsGoals: [], accounts: [account('bank', 300)],
    loanData: { loans: [], hasLoadedFromServer: false } as unknown as Parameters<typeof useProjectedFinancialData>[0]['loanData'],
    ...overrides,
  }))
  const { categories } = result.current.optimisticDashboardData!
  return {
    remaining: categories[0].remaining,
    accounts: categories[0].accounts!.map(({ id, remaining }) => [id, remaining]),
    rows: result.current.allTransactions.map(row => row.id),
  }
}

describe('a bucket and the accounts under it', () => {
  beforeAll(async () => { await loadDashboardProjector() })

  it('move together for a change in the cycle, and not at all for one after it', () => {
    expect(essentials({ activeOps: [add('lunch', '2026-08-10')] })).toMatchObject({ remaining: 260, accounts: [['bank', 260]] })
    expect(essentials({ activeOps: [add('later', '2026-09-10')] })).toMatchObject({ remaining: 300, accounts: [['bank', 300]] })
  })

  it('both wait for the refresh while a commitment is being completed', () => {
    const inFlight = {
      id: 'direct', date: '2026-08-10', amount: -40, description: 'Trip', category: 'Other', ledgerCategory: 'Essentials',
      accountId: 'bank', isPendingSync: true,
    } as Transaction
    // The row is in the Ledger at once; the bucket still holds the money for the commitment.
    expect(essentials({ pendingLedgerTransactions: [inFlight] }))
      .toEqual({ remaining: 300, accounts: [['bank', 300]], rows: ['direct'] })
  })

  it('include an account the server has not listed yet, with what was moved into it', () => {
    const addAccount = {
      id: 'op-cash', entity: 'ledgerAccount', type: 'add', targetId: 'cash', createdAt: 0, retryCount: 0,
      payload: { name: 'Cash', bucket: 'Essentials', kind: 'Cash' },
    } as unknown as QueuedOp
    const move: QueuedOp = {
      ...add('move', '2026-08-10'),
      payload: { date: '2026-08-10', amount: 70, description: 'ATM', category: 'Transfer', ledgerCategory: 'AccountMove', accountId: 'bank', counterAccountId: 'cash' },
    }
    expect(essentials({ activeOps: [addAccount, move] })).toMatchObject({ remaining: 300, accounts: [['bank', 230], ['cash', 70]] })
  })

  it('keeps bucket, account line, and ledger in step for an offline account with an opening balance', () => {
    const addAccount = {
      id: 'op-cash-open', entity: 'ledgerAccount', type: 'add', targetId: 'cash',
      createdAt: Date.parse('2026-08-12T12:00:00.000Z'), retryCount: 0,
      payload: { id: 'cash', name: 'Cash', bucket: 'Essentials', kind: 'Cash', openingAmount: 150, remaining: 150 },
    } as unknown as QueuedOp
    expect(essentials({ activeOps: [addAccount] })).toEqual({
      remaining: 450,
      accounts: [['bank', 300], ['cash', 150]],
      rows: ['cash-opening'],
    })
  })
})
