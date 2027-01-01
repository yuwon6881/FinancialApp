import { act, renderHook, waitFor } from '@testing-library/react'
import { FINANCIAL_CATCH_UP_EVENT } from '../lib/refreshSlices'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isPeriodChoice, useCurrentCycleDashboard } from './useCurrentCycleDashboard'
import { forgetFreshness, noteBootstrap, noteBootstrapStarted } from '../lib/financialFreshness'
import * as api from '../lib/api'
import * as cache from '../lib/cache'
import { getCurrentCycleYearAndMonth, MONTH_NAMES } from '../lib/cycle'
import type { DashboardData } from '../types'
import type { QueuedOp } from '../lib/outbox'

const CYCLE_DAY = 28
const current = getCurrentCycleYearAndMonth(CYCLE_DAY)
const currentMonth = MONTH_NAMES[current.monthIndex - 1]
// A cycle the user could have navigated to that is never the current one, whatever today's date is.
const pastMonth = MONTH_NAMES[(current.monthIndex + 5) % 12]
const pastYear = current.year - 1

// Only the fields this hook reads or merges; the rest of DashboardData is irrelevant here.
const dashboardFor = (month: string, year: number, rewardsBalance = 0): DashboardData => ({
  setting: { cycleDay: CYCLE_DAY, selectedMonth: month, selectedYear: year },
  stats: { rewardsBalance },
} as unknown as DashboardData)

const insightsResponse = {
  last3CategoryBreakdown: [],
  last6CategoryBreakdown: [],
  yearlyCategoryBreakdown: [],
  availableYears: [current.year],
  pastThreeMonthsRewardsAverage: 0,
  hasRewardsHistory: false,
}

let fetchDashboard: ReturnType<typeof vi.spyOn>
let fetchDashboardInsights: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  fetchDashboard = vi.spyOn(api, 'fetchDashboard')
    .mockResolvedValue(dashboardFor(currentMonth, current.year, 500) as never)
  fetchDashboardInsights = vi.spyOn(api, 'fetchDashboardInsights')
    .mockResolvedValue(insightsResponse as never)
  vi.spyOn(cache, 'getCachedCycleSnapshot').mockReturnValue(null)
  vi.spyOn(api, 'fetchTransactions').mockResolvedValue([])
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('useCurrentCycleDashboard', () => {
  it('reads the shared optimistic data without a request when the selected cycle is current', async () => {
    const optimistic = dashboardFor(currentMonth, current.year)
    const { result } = renderHook(() => useCurrentCycleDashboard({
      token: 'token',
      optimisticDashboardData: optimistic,
      hasQueuedWrites: false,
    }))

    await waitFor(() => expect(result.current.todayDashboardData).toBe(optimistic))
    expect(fetchDashboard).not.toHaveBeenCalled()
    expect(fetchDashboardInsights).not.toHaveBeenCalled()
    expect(result.current.isCurrentCycle).toBe(true)
    expect(result.current.isCurrentCycleLoading).toBe(false)
  })

  it('fetches the current cycle once while another cycle is selected, not per optimistic re-projection', async () => {
    const { result, rerender } = renderHook(
      (props: { data: DashboardData }) => useCurrentCycleDashboard({
        token: 'token',
        optimisticDashboardData: props.data,
        hasQueuedWrites: false,
      }),
      { initialProps: { data: dashboardFor(pastMonth, pastYear) } },
    )

    await waitFor(() => expect(result.current.todayDashboardData).not.toBeNull())
    expect(result.current.isCurrentCycle).toBe(false)
    expect(fetchDashboard).toHaveBeenCalledTimes(1)
    expect(fetchDashboard).toHaveBeenCalledWith(currentMonth, current.year, expect.anything(), false)

    // computeOptimisticDashboard mints a new object on every queued op, completion, and
    // completed-op expiry. None of those change which cycle Today needs, so none may re-fetch.
    rerender({ data: dashboardFor(pastMonth, pastYear) })
    rerender({ data: dashboardFor(pastMonth, pastYear) })

    expect(fetchDashboard).toHaveBeenCalledTimes(1)
    expect(fetchDashboardInsights).toHaveBeenCalledTimes(1)
  })

  it('waits for the queue to settle before refetching, then refetches once it does', async () => {
    const { result, rerender } = renderHook(
      (props: { queued: boolean }) => useCurrentCycleDashboard({
        token: 'token',
        optimisticDashboardData: dashboardFor(pastMonth, pastYear),
        hasQueuedWrites: props.queued,
      }),
      { initialProps: { queued: false } },
    )

    await waitFor(() => expect(result.current.todayDashboardData).not.toBeNull())
    expect(fetchDashboard).toHaveBeenCalledTimes(1)

    // A write is queued but has not reached the server. Fetching now would commit pre-write
    // figures onto a copy that carries no optimistic projection, then visibly jump.
    rerender({ queued: true })
    expect(fetchDashboard).toHaveBeenCalledTimes(1)
    expect(result.current.isCurrentCycleLoading).toBe(false)
    expect(result.current.isCurrentCycleStale).toBe(true)

    rerender({ queued: false })
    await waitFor(() => expect(fetchDashboard).toHaveBeenCalledTimes(2))
    expect(result.current.isCurrentCycleStale).toBe(false)
  })

  it('projects a queued backdated expense onto the current balance while viewing a past cycle', async () => {
    await import('../lib/optimisticDashboard')
    fetchDashboard.mockResolvedValue({
      ...dashboardFor(currentMonth, current.year),
      categories: [{ name: 'Essentials', remaining: 500, netChange: 0 }],
    })
    const backdatedExpense: QueuedOp[] = [{
      id: 'op', type: 'add', entity: 'transaction', targetId: 'tx', createdAt: 1, retryCount: 0,
      payload: { date: '2020-01-01', amount: -50, category: 'Food', ledgerCategory: 'Essentials' },
    }]
    const { result, rerender } = renderHook(({ queued }) => useCurrentCycleDashboard({
      token: 'token',
      optimisticDashboardData: dashboardFor(pastMonth, pastYear),
      hasQueuedWrites: queued,
      activeOperations: queued ? backdatedExpense : undefined,
    }), { initialProps: { queued: false } })

    await waitFor(() => expect(result.current.todayDashboardData?.categories[0].remaining).toBe(500))
    rerender({ queued: true })
    await waitFor(() => expect(result.current.todayDashboardData?.categories[0]).toMatchObject({ remaining: 450, netChange: 0 }), { timeout: 5000 })
    expect(fetchDashboard).toHaveBeenCalledTimes(1)
  })

  it('still fetches with writes queued when there is nothing to show yet', async () => {
    const { result } = renderHook(() => useCurrentCycleDashboard({
      token: 'token',
      optimisticDashboardData: dashboardFor(pastMonth, pastYear),
      hasQueuedWrites: true,
    }))

    // Stale beats an indefinite skeleton: the drain's own refresh corrects it moments later.
    expect(fetchDashboard).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(result.current.isCurrentCycleLoading).toBe(false))
    expect(result.current.todayDashboardData).not.toBeNull()
  })

  it('reloads the separate current-cycle snapshot when another device changes the account', async () => {
    const { result } = renderHook(() => useCurrentCycleDashboard({
      token: 'token',
      optimisticDashboardData: dashboardFor(pastMonth, pastYear),
      hasQueuedWrites: false,
    }))
    await waitFor(() => expect(result.current.todayDashboardData).toMatchObject({ stats: { rewardsBalance: 500 } }))

    fetchDashboard.mockResolvedValue(dashboardFor(currentMonth, current.year, 650) as never)
    act(() => { window.dispatchEvent(new Event(FINANCIAL_CATCH_UP_EVENT)) })

    // The snapshot on screen stays while the reload runs; no skeleton.
    expect(result.current.isCurrentCycleLoading).toBe(false)
    await waitFor(() => expect(result.current.todayDashboardData).toMatchObject({ stats: { rewardsBalance: 650 } }))
    expect(fetchDashboard).toHaveBeenCalledTimes(2)
  })

  it('makes no request without a token', () => {
    renderHook(() => useCurrentCycleDashboard({
      token: null,
      optimisticDashboardData: dashboardFor(pastMonth, pastYear),
      hasQueuedWrites: false,
    }))

    expect(fetchDashboard).not.toHaveBeenCalled()
  })

  describe('leaving the current month', () => {
    afterEach(() => forgetFreshness())
    const live = dashboardFor(currentMonth, current.year, 700)
    const periodChoice: QueuedOp = {
      id: 'period', type: 'update', entity: 'settings', targetId: 'selectedPeriod', createdAt: 1, retryCount: 0,
      payload: { selectedMonth: pastMonth, selectedYear: pastYear },
    }
    const expense: QueuedOp = {
      id: 'op', type: 'add', entity: 'transaction', targetId: 'tx', createdAt: 1, retryCount: 0,
      payload: { date: '2020-01-01', amount: -50, category: 'Food', ledgerCategory: 'Essentials' },
    }
    const show = (operations: QueuedOp[] = []) => renderHook(
      (props: { data: DashboardData; operations: QueuedOp[] }) => useCurrentCycleDashboard({
        token: 'token',
        optimisticDashboardData: props.data,
        selectedDashboard: props.data,
        activeOperations: props.operations,
        hasQueuedWrites: props.operations.some(operation => !isPeriodChoice(operation) && !operation.isCompleted),
      }),
      { initialProps: { data: live, operations } },
    )

    it('keeps the figures the server just sent instead of asking for them again', () => {
      noteBootstrap('5.1.1.b.p')
      const { result, rerender } = show()

      rerender({ data: live, operations: [periodChoice] })
      noteBootstrapStarted()
      rerender({ data: dashboardFor(pastMonth, pastYear), operations: [periodChoice] })
      rerender({ data: dashboardFor(pastMonth, pastYear), operations: [] })

      expect(result.current.isCurrentCycle).toBe(false)
      expect(result.current.isCurrentCycleLoading).toBe(false)
      expect(result.current.isCurrentCycleStale).toBe(false)
      expect(result.current.todayDashboardData).toMatchObject({ stats: { rewardsBalance: 700 } })
      expect(fetchDashboard).not.toHaveBeenCalled()
    })

    it('asks when what it holds came from storage', async () => {
      const { result, rerender } = show()
      rerender({ data: dashboardFor(pastMonth, pastYear), operations: [] })

      await waitFor(() => expect(result.current.todayDashboardData).toMatchObject({ stats: { rewardsBalance: 500 } }))
      expect(fetchDashboard).toHaveBeenCalledTimes(1)
    })

    it('asks once a change made here has been saved', async () => {
      noteBootstrap('5.1.1.b.p')
      const { rerender } = show()
      const past = dashboardFor(pastMonth, pastYear)
      rerender({ data: past, operations: [] })
      expect(fetchDashboard).not.toHaveBeenCalled()

      rerender({ data: past, operations: [expense] })
      expect(fetchDashboard).not.toHaveBeenCalled()
      rerender({ data: past, operations: [] })
      await waitFor(() => expect(fetchDashboard).toHaveBeenCalledTimes(1))
    })

    it('asks when a saved change had not reached the figures yet', async () => {
      noteBootstrap('5.1.1.b.p')
      const { rerender } = show([{ ...expense, isCompleted: true }])
      rerender({ data: dashboardFor(pastMonth, pastYear), operations: [{ ...expense, isCompleted: true }] })

      await waitFor(() => expect(fetchDashboard).toHaveBeenCalledTimes(1))
    })

    it('asks when another device changes the account afterwards', async () => {
      noteBootstrap('5.1.1.b.p')
      const { rerender } = show()
      rerender({ data: dashboardFor(pastMonth, pastYear), operations: [] })
      expect(fetchDashboard).not.toHaveBeenCalled()

      act(() => { window.dispatchEvent(new Event(FINANCIAL_CATCH_UP_EVENT)) })
      await waitFor(() => expect(fetchDashboard).toHaveBeenCalledTimes(1))
    })
  })
})
