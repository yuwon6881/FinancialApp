import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DashboardData } from '../types'
import { useCycleSummary as useRecapOpening } from './useCycleSummary'
import { useCycleSummaryData } from './useCycleSummaryData'
import { FINANCIAL_CATCH_UP_EVENT } from '../lib/refreshSlices'
import { loadDashboardProjector } from './useOptimisticDashboard'

const { fetchComparison, fetchDashboard, fetchTransactions } = vi.hoisted(() => ({
  fetchComparison: { current: null as null | ((month: string) => Promise<unknown>) },
  fetchDashboard: vi.fn((_month?: string) => new Promise<DashboardData>(() => {})),
  fetchTransactions: vi.fn(),
}))
vi.mock('../lib/api', () => ({
  fetchDashboard,
  fetchTransactions,
}))
// The comparison is its own, lighter request; most of these tests count it with the recap's own.
vi.mock('../lib/api/cycleComparison', () => ({
  fetchCycleComparison: (month: string) => (fetchComparison.current ?? fetchDashboard)(month),
}))

/** The opening and the figures together, as the recap uses them. */
function useCycleSummary(options: Parameters<typeof useRecapOpening>[0] & Omit<Parameters<typeof useCycleSummaryData>[0], 'target'>) {
  const opening = useRecapOpening(options)
  return { ...opening, ...useCycleSummaryData({ ...options, target: opening.target }) }
}

const dashboard = (): DashboardData => ({
  setting: {
    selectedMonth: 'Aug', selectedYear: 2026, cycleDay: 1, currency: 'MYR',
    essentialsAlloc: .5, growthAlloc: .2, stabilityAlloc: .2, rewardsAlloc: .1,
    targetStabilityFund: 1000, darkMode: false, hideSensitive: false, lastSummaryCycleSeen: null,
  },
  cycleLabel: 'Aug 01 ~ Aug 31, 2026', categories: [], activeRecurringPayments: [],
  pendingNotifications: [], trendPoints: [], last3TrendPoints: [], last6TrendPoints: [],
  monthlyCategoryBreakdown: [], last3CategoryBreakdown: [], last6CategoryBreakdown: [],
  yearlyCategoryBreakdown: [], availableYears: [],
  stats: {
    totalBalance: 0, monthlyIncome: 0, monthlyInflow: 0, monthlyExpenses: 0,
    activeRecurringTotal: 0, growthPercentAchieved: 0, stabilityPercentReached: 0,
    pastThreeMonthsRewardsAverage: 0, hasRewardsHistory: false,
  },
  cycleSummaryInsights: {
    cycleLengthDays: 31, noSpendDays: 31, transactionCount: 0,
    committedSpend: 0, discretionarySpend: 0,
  },
} as DashboardData)

describe('useCycleSummary', () => {
  it('advances once at rollover while retaining the closed cycle summary', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-31T15:59:50Z'))
    const initial = dashboard()
    initial.setting.lastSummaryCycleSeen = '2026-08'
    const onAdvanceCycle = vi.fn()
    const { result, unmount } = renderHook(() => useCycleSummary({
      token: 'token', dashboardData: initial, optimisticDashboardData: initial,
      selectedTransactions: [], onMarkSummarySeen: vi.fn(), onAdvanceCycle,
    }))
    expect(result.current.isOpen).toBe(false)
    act(() => vi.advanceTimersByTime(60_000))
    expect(onAdvanceCycle).toHaveBeenCalledWith('Sep', 2026)
    expect(result.current.isOpen).toBe(true)
    expect(result.current.target).toEqual({ monthIndex: 8, year: 2026 })
    act(() => vi.advanceTimersByTime(60_000))
    expect(onAdvanceCycle).toHaveBeenCalledTimes(1)
    unmount()
    vi.useRealTimers()
  })

  describe('while something is open', () => {
    const openDialog = (attributes = '') => {
      document.body.insertAdjacentHTML('beforeend', `<div role="dialog" aria-modal="true" ${attributes}></div>`)
      return document.body.lastElementChild!
    }
    const atMidnight = (options: Partial<Parameters<typeof useCycleSummary>[0]> = {}) => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-08-31T15:59:50Z'))
      const data = dashboard()
      data.setting.lastSummaryCycleSeen = '2026-08'
      const onAdvanceCycle = vi.fn()
      const view = renderHook(() => useCycleSummary({
        token: 'token', dashboardData: data, optimisticDashboardData: data,
        selectedTransactions: [], onMarkSummarySeen: vi.fn(), onAdvanceCycle, ...options,
      }))
      return { ...view, onAdvanceCycle }
    }

    afterEach(() => {
      document.body.innerHTML = ''
      vi.useRealTimers()
    })

    it('leaves a form alone at rollover, then moves to the new cycle once it closes', () => {
      const { result, onAdvanceCycle, unmount } = atMidnight()
      const form = openDialog()
      act(() => vi.advanceTimersByTime(10 * 60_000))
      expect(onAdvanceCycle).not.toHaveBeenCalled()
      expect(result.current.isOpen).toBe(false)

      form.remove()
      act(() => vi.advanceTimersByTime(1_000))
      expect(onAdvanceCycle).toHaveBeenCalledTimes(1)
      expect(onAdvanceCycle).toHaveBeenCalledWith('Sep', 2026)
      expect(result.current.target).toEqual({ monthIndex: 8, year: 2026 })
      unmount()
    })

    it('does not wait for the lock screen, which has nothing under it to lose', () => {
      const { onAdvanceCycle, unmount } = atMidnight()
      openDialog('data-lock-screen')
      act(() => vi.advanceTimersByTime(60_000))
      expect(onAdvanceCycle).toHaveBeenCalledTimes(1)
      unmount()
    })

    it('waits as well when another device changes the day a cycle starts', () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-08-10T04:00:00Z'))
      const onAdvanceCycle = vi.fn()
      const withDay = (cycleDay: number) => {
        const data = dashboard()
        data.setting = { ...data.setting, lastSummaryCycleSeen: '2026-08', cycleDay }
        return data
      }
      const { rerender, unmount } = renderHook(({ data }) => useCycleSummary({
        token: 'token', dashboardData: data, optimisticDashboardData: data,
        selectedTransactions: [], onMarkSummarySeen: vi.fn(), onAdvanceCycle,
      }), { initialProps: { data: withDay(1) } })
      const form = openDialog()
      rerender({ data: withDay(25) })
      act(() => vi.advanceTimersByTime(60_000))
      expect(onAdvanceCycle).not.toHaveBeenCalled()

      form.remove()
      act(() => vi.advanceTimersByTime(1_000))
      expect(onAdvanceCycle).toHaveBeenCalledTimes(1)
      expect(onAdvanceCycle).toHaveBeenCalledWith('Jul', 2026)
      unmount()
    })
  })

  it('ignores an acknowledgement ahead of the current cycle', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-31T15:59:50Z'))
    const initial = dashboard()
    initial.setting.lastSummaryCycleSeen = '2026-09'
    const onAdvanceCycle = vi.fn()
    const { result, unmount } = renderHook(() => useCycleSummary({
      token: 'token', dashboardData: initial, optimisticDashboardData: initial,
      selectedTransactions: [], onMarkSummarySeen: vi.fn(), onAdvanceCycle,
    }))
    expect(result.current.isOpen).toBe(false)
    expect(onAdvanceCycle).not.toHaveBeenCalled()
    unmount()
    vi.useRealTimers()
  })

  it('opens a fetched recap without waiting for the previous-cycle comparison', async () => {
    const initial = dashboard()
    const target = { ...initial, cycleLabel: 'Jun 01 ~ Jun 30, 2026' }
    fetchDashboard.mockResolvedValueOnce(target)
    fetchTransactions.mockResolvedValueOnce([])
    const { result } = renderHook(() => useCycleSummary({
      token: 'token', dashboardData: initial, optimisticDashboardData: initial,
      selectedTransactions: [], onMarkSummarySeen: vi.fn(),
    }))

    act(() => result.current.openManual(6, 2026))
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.data?.cycleLabel).toBe(target.cycleLabel)
    expect(result.current.previousData).toBeNull()
  })

  it('refreshes an open fetched recap in place when another device changes the account', async () => {
    fetchDashboard.mockClear()
    const initial = dashboard()
    const june = { ...initial, cycleLabel: 'Jun 01 ~ Jun 30, 2026' }
    fetchDashboard.mockImplementation((month?: string) => Promise.resolve(month === 'Jun' ? june : initial))
    fetchTransactions.mockResolvedValue([])
    const { result } = renderHook(() => useCycleSummary({
      token: 'token', dashboardData: initial, optimisticDashboardData: initial,
      selectedTransactions: [], onMarkSummarySeen: vi.fn(),
    }))
    act(() => result.current.openManual(6, 2026))
    await waitFor(() => expect(result.current.data?.cycleLabel).toBe(june.cycleLabel))

    const updated = { ...june, stats: { ...june.stats, monthlyExpenses: 42 } }
    fetchDashboard.mockImplementation((month?: string) => Promise.resolve(month === 'Jun' ? updated : initial))
    act(() => { window.dispatchEvent(new Event(FINANCIAL_CATCH_UP_EVENT)) })

    // The recap stays visible while it reloads.
    expect(result.current.isLoading).toBe(false)
    expect(result.current.data?.cycleLabel).toBe(june.cycleLabel)
    await waitFor(() => expect(result.current.data?.stats.monthlyExpenses).toBe(42))

    // A failed reload keeps the last good figures instead of an error.
    fetchDashboard.mockImplementation(() => Promise.reject(new Error('offline')))
    act(() => { window.dispatchEvent(new Event(FINANCIAL_CATCH_UP_EVENT)) })
    // Each load asks for the recap's cycle and the one before it: open, refresh, failed refresh.
    await waitFor(() => expect(fetchDashboard).toHaveBeenCalledTimes(6))
    await act(async () => { await Promise.resolve() })
    expect(result.current.loadError).toBeNull()
    expect(result.current.data?.stats.monthlyExpenses).toBe(42)
    fetchDashboard.mockImplementation(() => new Promise<DashboardData>(() => {}))
  })

  it('does not restart requests or hide selected-cycle data when optimistic state changes identity', async () => {
    fetchDashboard.mockClear()
    fetchTransactions.mockClear()
    const initial = dashboard()
    const { result, rerender } = renderHook(
      ({ optimistic }) => useCycleSummary({
        token: 'token', dashboardData: initial, optimisticDashboardData: optimistic,
        selectedTransactions: [], onMarkSummarySeen: vi.fn(),
      }),
      { initialProps: { optimistic: initial } },
    )

    act(() => result.current.openManual(8, 2026))
    await waitFor(() => expect(fetchDashboard).toHaveBeenCalledTimes(1))
    expect(result.current.data).toBe(initial)
    expect(result.current.isLoading).toBe(false)

    const refreshed = { ...initial, stats: { ...initial.stats, totalBalance: 10 } }
    rerender({ optimistic: refreshed })

    expect(fetchDashboard).toHaveBeenCalledTimes(1)
    expect(fetchTransactions).not.toHaveBeenCalled()
    expect(result.current.data).toBe(refreshed)
    expect(result.current.isLoading).toBe(false)
  })

  it('retries a failed cycle summary fetch when retry is called', async () => {
    fetchDashboard.mockClear()
    fetchTransactions.mockClear()
    const initial = dashboard()
    const june = { ...initial, cycleLabel: 'Jun 01 ~ Jun 30, 2026' }
    fetchDashboard.mockImplementation((month?: string) =>
      month === 'Jun' ? Promise.reject(new Error('offline')) : Promise.resolve(initial))
    fetchTransactions.mockResolvedValue([])

    const { result } = renderHook(() => useCycleSummary({
      token: 'token', dashboardData: initial, optimisticDashboardData: initial,
      selectedTransactions: [], onMarkSummarySeen: vi.fn(),
    }))

    act(() => result.current.openManual(6, 2026))
    await waitFor(() => expect(result.current.loadError).toBeTruthy())

    fetchDashboard.mockImplementation((month?: string) =>
      Promise.resolve(month === 'Jun' ? june : initial))
    act(() => result.current.retry())

    await waitFor(() => expect(result.current.data?.cycleLabel).toBe(june.cycleLabel))
    expect(result.current.loadError).toBeNull()
  })

  it('follows the current cycle when its start day changes, and leaves a cycle picked on purpose alone', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-10T04:00:00Z'))
    const onAdvanceCycle = vi.fn()
    const withSetting = (setting: Partial<DashboardData['setting']>) => {
      const data = dashboard()
      data.setting = { ...data.setting, lastSummaryCycleSeen: '2026-08', ...setting }
      return data
    }
    const { rerender, unmount } = renderHook(
      ({ data }) => useCycleSummary({
        token: 'token', dashboardData: data, optimisticDashboardData: data,
        selectedTransactions: [], onMarkSummarySeen: vi.fn(), onAdvanceCycle,
      }),
      { initialProps: { data: withSetting({ cycleDay: 1 }) } },
    )
    expect(onAdvanceCycle).not.toHaveBeenCalled()

    // From the 25th, today (Aug 10) belongs to the cycle named July.
    rerender({ data: withSetting({ cycleDay: 25 }) })
    expect(onAdvanceCycle).toHaveBeenCalledTimes(1)
    expect(onAdvanceCycle).toHaveBeenCalledWith('Jul', 2026)

    // Reading March, then changing the day back, keeps March on screen.
    onAdvanceCycle.mockClear()
    rerender({ data: withSetting({ cycleDay: 25, selectedMonth: 'Mar' }) })
    rerender({ data: withSetting({ cycleDay: 1, selectedMonth: 'Mar' }) })
    expect(onAdvanceCycle).not.toHaveBeenCalled()
    unmount()
    vi.useRealTimers()
  })

  it('does not announce a closed cycle when only its start day changed', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-26T04:00:00Z'))
    const onMarkSummarySeen = vi.fn()
    const onAdvanceCycle = vi.fn()
    const withSetting = (cycleDay: number, lastSummaryCycleSeen: string) => {
      const data = dashboard()
      data.setting = { ...data.setting, cycleDay, lastSummaryCycleSeen, selectedMonth: 'Jul' }
      return data
    }
    const open = (marker: string) => renderHook(({ data }) => useCycleSummary({
      token: 'token', dashboardData: data, optimisticDashboardData: data,
      selectedTransactions: [], onMarkSummarySeen, onAdvanceCycle,
    }), { initialProps: { data: withSetting(28, marker) } })

    // From the 28th, Aug 26 is still in the cycle named July. From the 1st it is in August.
    const seen = open('2026-07')
    seen.rerender({ data: withSetting(1, '2026-07') })
    expect(seen.result.current.isOpen).toBe(false)
    expect(onMarkSummarySeen).toHaveBeenCalledWith('2026-08')
    expect(onAdvanceCycle).toHaveBeenCalledWith('Aug', 2026)
    seen.unmount()

    // One that was already waiting to be read still opens.
    const waiting = open('2026-06')
    expect(waiting.result.current.isOpen).toBe(true)
    waiting.unmount()
    vi.useRealTimers()
  })

  describe('when the app moves on under an open recap', () => {
    const withMonth = (selectedMonth: string) => {
      const data = dashboard()
      data.setting = { ...data.setting, selectedMonth }
      return data
    }

    afterEach(() => {
      fetchComparison.current = null
      fetchDashboard.mockImplementation(() => new Promise<DashboardData>(() => {}))
    })

    it('keeps the closed cycle on screen and asks for the comparison once', async () => {
      const comparison = vi.fn().mockResolvedValue(dashboard())
      fetchComparison.current = comparison
      let answer: (data: DashboardData) => void = () => undefined
      fetchDashboard.mockImplementation(() => new Promise<DashboardData>(resolve => { answer = resolve }))
      fetchTransactions.mockResolvedValue([])
      const august = withMonth('Aug')
      const spent = [{ id: 'food', date: '2026-08-02', description: 'Food', category: 'Food', ledgerCategory: 'Essentials', amount: -5 }]
      const { result, rerender } = renderHook(({ data, rows }) => useCycleSummary({
        token: 'token', dashboardData: data, optimisticDashboardData: data,
        selectedTransactions: rows, onMarkSummarySeen: vi.fn(),
      }), { initialProps: { data: august, rows: spent } })
      act(() => result.current.openManual(8, 2026))
      await waitFor(() => expect(result.current.comparisonStatus).toBe('ready'))

      rerender({ data: withMonth('Sep'), rows: [] })
      expect(result.current.isLoading).toBe(false)
      expect(result.current.data).toBe(august)
      expect(result.current.transactions).toBe(spent)

      const fetched = { ...august, cycleLabel: 'Fetched' }
      await act(async () => { answer(fetched); await Promise.resolve() })
      await waitFor(() => expect(result.current.data?.cycleLabel).toBe('Fetched'))
      expect(comparison).toHaveBeenCalledTimes(1)
    })

    it('says when the comparison failed, and asks for it alone on retry', async () => {
      fetchDashboard.mockClear()
      const comparison = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(dashboard())
      fetchComparison.current = comparison
      const august = withMonth('Aug')
      const { result } = renderHook(() => useCycleSummary({
        token: 'token', dashboardData: august, optimisticDashboardData: august,
        selectedTransactions: [], onMarkSummarySeen: vi.fn(),
      }))
      act(() => result.current.openManual(8, 2026))
      expect(result.current.comparisonStatus).toBe('loading')
      await waitFor(() => expect(result.current.comparisonStatus).toBe('failed'))

      act(() => result.current.retryComparison())
      await waitFor(() => expect(result.current.comparisonStatus).toBe('ready'))
      expect(fetchDashboard).not.toHaveBeenCalled()
    })

    it('shows a change that is still waiting to sync on a cycle other than the selected one', async () => {
      await loadDashboardProjector()
      const june = withMonth('Jun')
      june.categories = [{ name: 'Essentials', allocation: .5, target: 0, incomeAllocated: 0, budget: 100, netChange: 0, spent: 0, remaining: 100 }]
      fetchDashboard.mockImplementation(() => Promise.resolve(june))
      fetchTransactions.mockResolvedValue([])
      const august = withMonth('Aug')
      const activeOperations = [{
        id: 'late', type: 'add' as const, entity: 'transaction' as const, targetId: 'late', createdAt: 1, retryCount: 0,
        payload: { date: '2026-06-20', amount: -30, description: 'Late', category: 'Food', ledgerCategory: 'Essentials' },
      }]
      const selectedTransactions: never[] = []
      const { result, rerender } = renderHook(({ waiting }) => useCycleSummary({
        token: 'token', dashboardData: august, optimisticDashboardData: august,
        selectedTransactions, activeOperations: waiting, onMarkSummarySeen: vi.fn(),
      }), { initialProps: { waiting: activeOperations } })
      act(() => result.current.openManual(6, 2026))
      await waitFor(() => expect(result.current.data?.stats.monthlyExpenses).toBe(30))
      expect(result.current.data?.categories[0].remaining).toBe(70)
      expect(result.current.transactions.map(row => row.id)).toEqual(['late'])

      // Synced: it is gone from the queue, so the recap asks for the cycle that now has it.
      fetchDashboard.mockImplementation(() => Promise.resolve({ ...june, stats: { ...june.stats, monthlyExpenses: 30 }, cycleLabel: 'Synced' }))
      rerender({ waiting: [] })
      await waitFor(() => expect(result.current.data?.cycleLabel).toBe('Synced'))
      expect(result.current.data?.stats.monthlyExpenses).toBe(30)
    })
  })
})
