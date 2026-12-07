import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../lib/api'
import { useCycleNavigation } from './useCycleNavigation'

const cacheMocks = vi.hoisted(() => ({
  getCachedCycleSnapshot: vi.fn(() => null),
}))

vi.mock('../lib/api', () => ({ selectPeriod: vi.fn() }))
vi.mock('../lib/cache', () => ({
  getCachedDashboardPeriod: () => ({ month: 'Jun', year: 2026 }),
  getCachedCycleSnapshot: cacheMocks.getCachedCycleSnapshot,
}))

describe('useCycleNavigation', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/')
    vi.clearAllMocks()
    cacheMocks.getCachedCycleSnapshot.mockReturnValue(null)
  })

  it('invalidates the older cycle load as soon as a newer cycle is selected', async () => {
    const loadResolvers: Array<() => void> = []
    const committedCycles: string[] = []
    const loadAll = vi.fn((month?: string, _year?: number, _background?: boolean, shouldCommit?: () => boolean) => (
      new Promise<void>(resolve => loadResolvers.push(() => {
        if (shouldCommit?.() !== false && month) committedCycles.push(month)
        resolve()
      }))
    ))
    vi.mocked(api.selectPeriod).mockResolvedValue(undefined)
    const { result } = renderHook(() => useCycleNavigation({
      loadAll,
      handleLogout: vi.fn(),
      markSessionLocked: vi.fn(),
      setDashboardData: vi.fn(),
      setTransactions: vi.fn(),
      setActiveTab: vi.fn(),
      setLedgerCyclesRange: vi.fn(),
    }))

    let firstSwitch!: Promise<void>
    await act(async () => {
      firstSwitch = result.current.handleSelectPeriod('Jul', 2026)
      await Promise.resolve()
    })
    expect(loadAll).toHaveBeenCalledTimes(1)

    let secondSwitch!: Promise<void>
    await act(async () => {
      secondSwitch = result.current.handleSelectPeriod('Aug', 2026)
      await Promise.resolve()
    })
    expect(loadAll).toHaveBeenCalledTimes(2)

    const firstCommitGuard = loadAll.mock.calls[0][3]
    const secondCommitGuard = loadAll.mock.calls[1][3]
    expect(firstCommitGuard?.()).toBe(false)
    expect(secondCommitGuard?.()).toBe(true)

    await act(async () => {
      loadResolvers.forEach(resolve => resolve())
      await Promise.all([firstSwitch, secondSwitch])
    })
    expect(committedCycles).toEqual(['Aug'])
  })

  it('switches to a claimed transaction cycle before opening and highlighting the ledger', async () => {
    vi.mocked(api.selectPeriod).mockResolvedValue(undefined)
    const loadAll = vi.fn().mockResolvedValue(undefined)
    const setActiveTab = vi.fn()
    const setLedgerCyclesRange = vi.fn()
    const { result } = renderHook(() => useCycleNavigation({
      loadAll,
      handleLogout: vi.fn(),
      markSessionLocked: vi.fn(),
      setDashboardData: vi.fn(),
      setTransactions: vi.fn(),
      setActiveTab,
      setLedgerCyclesRange,
    }))

    await act(async () => {
      result.current.handleNavigateToLedger({
        highlightedTxId: 'wishlist-tx-1',
        targetMonth: 'Jan',
        targetYear: 2026,
        range: 'monthly',
        showAllCycles: false,
      })
      await Promise.resolve()
    })

    expect(api.selectPeriod).toHaveBeenCalledWith('Jan', 2026)
    expect(setLedgerCyclesRange).toHaveBeenCalledWith('monthly')
    expect(setActiveTab).toHaveBeenCalledWith('ledger', expect.objectContaining({
      search: expect.objectContaining({ tx: 'wishlist-tx-1', all: null, range: null }),
    }))
    expect(result.current.highlightedTxId).toBe('wishlist-tx-1')
    expect(result.current.ledgerShowAllCycles).toBe(false)
  })

  it('persists cycle selection through the injected mutation queue', async () => {
    const persistPeriod = vi.fn().mockResolvedValue(undefined)
    const { result } = renderHook(() => useCycleNavigation({
      loadAll: vi.fn().mockResolvedValue(undefined),
      handleLogout: vi.fn(),
      markSessionLocked: vi.fn(),
      setDashboardData: vi.fn(),
      setTransactions: vi.fn(),
      setActiveTab: vi.fn(),
      setLedgerCyclesRange: vi.fn(),
      persistPeriod,
    }))

    await act(async () => result.current.handleSelectPeriod('Sep', 2026))

    expect(persistPeriod).toHaveBeenCalledWith('Sep', 2026)
    expect(api.selectPeriod).not.toHaveBeenCalled()
  })

  it('waits for the cycle refresh when a cached cycle is missing the transaction', async () => {
    cacheMocks.getCachedCycleSnapshot.mockReturnValue({
      dashboardData: { setting: { selectedMonth: 'Jan', selectedYear: 2026 } },
      transactions: [{ id: 'older-row' }],
    } as never)
    let finishLoad!: () => void
    const loadAll = vi.fn(() => new Promise<void>(resolve => { finishLoad = resolve }))
    const { result } = renderHook(() => useCycleNavigation({
      loadAll,
      handleLogout: vi.fn(),
      markSessionLocked: vi.fn(),
      setDashboardData: vi.fn(),
      setTransactions: vi.fn(),
      setActiveTab: vi.fn(),
      setLedgerCyclesRange: vi.fn(),
      persistPeriod: vi.fn().mockResolvedValue(undefined),
    }))

    await act(async () => {
      result.current.handleNavigateToLedger({
        highlightedTxId: 'new-row', targetMonth: 'Jan', targetYear: 2026, range: 'monthly',
      })
    })
    expect(result.current.isSwitchingCycle).toBe(true)
    expect(result.current.highlightedTxId).toBe('new-row')

    await act(async () => finishLoad())
    expect(result.current.isSwitchingCycle).toBe(false)
    expect(result.current.highlightedTxId).toBe('new-row')
  })

  it('restores the previous cycle when an uncached cycle load fails', async () => {
    const persistPeriod = vi.fn().mockResolvedValue(undefined)
    const showAlert = vi.fn()
    const setDashboardData = vi.fn()
    const setTransactions = vi.fn()
    const previousSnapshot = {
      dashboardData: { setting: { selectedMonth: 'Jun', selectedYear: 2026 } },
      transactions: [{ id: 'jun-row' }],
    }
    cacheMocks.getCachedCycleSnapshot.mockImplementation((month?: string) => (
      month === 'Jun' ? previousSnapshot as never : null
    ))
    const { result } = renderHook(() => useCycleNavigation({
      loadAll: vi.fn().mockRejectedValue(new Error('network unavailable')),
      handleLogout: vi.fn(),
      markSessionLocked: vi.fn(),
      setDashboardData,
      setTransactions,
      setActiveTab: vi.fn(),
      setLedgerCyclesRange: vi.fn(),
      persistPeriod,
      showAlert,
    }))

    await act(async () => result.current.handleSelectPeriod('Sep', 2026))

    expect(result.current.selectedMonth).toBe('Jun')
    expect(result.current.selectedYear).toBe(2026)
    expect(result.current.isSwitchingCycle).toBe(false)
    expect(persistPeriod.mock.calls).toEqual([['Sep', 2026], ['Jun', 2026]])
    expect(setDashboardData).toHaveBeenLastCalledWith(previousSnapshot.dashboardData)
    expect(setTransactions).toHaveBeenLastCalledWith(previousSnapshot.transactions)
    expect(new URLSearchParams(window.location.search).get('month')).toBe('Jun')
    expect(showAlert).toHaveBeenCalledWith('The active month could not be updated. Please try again.', 'Cycle update failed')
  })

  it('does not show alert or logout when cycle load is aborted, but restores the previous period', async () => {
    const persistPeriod = vi.fn().mockResolvedValue(undefined)
    const showAlert = vi.fn()
    const handleLogout = vi.fn()
    const { result } = renderHook(() => useCycleNavigation({
      loadAll: vi.fn().mockRejectedValue(new DOMException('signal is aborted without reason', 'AbortError')),
      handleLogout,
      markSessionLocked: vi.fn(),
      setDashboardData: vi.fn(),
      setTransactions: vi.fn(),
      setActiveTab: vi.fn(),
      setLedgerCyclesRange: vi.fn(),
      persistPeriod,
      showAlert,
    }))

    await act(async () => result.current.handleSelectPeriod('Sep', 2026))

    expect(showAlert).not.toHaveBeenCalled()
    expect(handleLogout).not.toHaveBeenCalled()
    expect(result.current.selectedMonth).toBe('Jun')
    expect(result.current.selectedYear).toBe(2026)
    expect(result.current.isSwitchingCycle).toBe(false)
  })

  it('shows alert when cycle load fails with Network down error', async () => {
    const persistPeriod = vi.fn().mockResolvedValue(undefined)
    const showAlert = vi.fn()
    const handleLogout = vi.fn()
    const { result } = renderHook(() => useCycleNavigation({
      loadAll: vi.fn().mockRejectedValue(new Error('Network down')),
      handleLogout,
      markSessionLocked: vi.fn(),
      setDashboardData: vi.fn(),
      setTransactions: vi.fn(),
      setActiveTab: vi.fn(),
      setLedgerCyclesRange: vi.fn(),
      persistPeriod,
      showAlert,
    }))

    await act(async () => result.current.handleSelectPeriod('Sep', 2026))

    expect(showAlert).toHaveBeenCalledWith(
      'The active month could not be updated. Please try again.',
      'Cycle update failed',
    )
    expect(handleLogout).not.toHaveBeenCalled()
    expect(result.current.selectedMonth).toBe('Jun')
    expect(result.current.selectedYear).toBe(2026)
    expect(result.current.isSwitchingCycle).toBe(false)
  })

  it('retains the applied Ledger route state for a later remount', () => {
    const setLedgerCyclesRange = vi.fn()
    const { result } = renderHook(() => useCycleNavigation({
      loadAll: vi.fn(),
      handleLogout: vi.fn(),
      markSessionLocked: vi.fn(),
      setDashboardData: vi.fn(),
      setTransactions: vi.fn(),
      setActiveTab: vi.fn(),
      setLedgerCyclesRange,
    }))

    act(() => result.current.syncLedgerRouteState({
      filters: ['Stability'],
        search: '', searchMode: 'contains',
      startDate: '2026-08-09',
      endDate: '2026-08-11',
      minAmount: '',
      maxAmount: '',
      recurringFilter: 'all',
      wishlistFilter: 'all',
      reloadFilter: 'all',
      accountIds: [],
      txType: null,
      showAllCycles: true,
      range: 'yearly',
    }))

    expect(result.current.ledgerIncomingFilters).toEqual(['Stability'])
    expect(result.current.ledgerIncomingStartDate).toBe('2026-08-09')
    expect(result.current.ledgerIncomingEndDate).toBe('2026-08-11')
    expect(result.current.ledgerShowAllCycles).toBe(true)
    expect(setLedgerCyclesRange).toHaveBeenLastCalledWith('yearly')
  })

  it('drops a jump-injected cycle scope when the incoming filters are cleared', () => {
    const setLedgerCyclesRange = vi.fn()
    const { result } = renderHook(() => useCycleNavigation({
      loadAll: vi.fn(),
      handleLogout: vi.fn(),
      markSessionLocked: vi.fn(),
      setDashboardData: vi.fn(),
      setTransactions: vi.fn(),
      setActiveTab: vi.fn(),
      setLedgerCyclesRange,
    }))

    act(() => result.current.syncLedgerRouteState({
      filters: ['Stability'],
      search: '', searchMode: 'contains',
      startDate: '2026-06-28',
      endDate: '2026-08-25',
      minAmount: '',
      maxAmount: '',
      recurringFilter: 'all',
      wishlistFilter: 'all',
      reloadFilter: 'put-back',
      accountIds: [],
      txType: null,
      showAllCycles: true,
      range: 'yearly',
    }))
    expect(result.current.ledgerShowAllCycles).toBe(true)

    act(() => result.current.clearIncomingFilters())

    // The scope has no toolbar control of its own, so it has to leave with the filters.
    expect(result.current.ledgerShowAllCycles).toBe(false)
    expect(setLedgerCyclesRange).toHaveBeenLastCalledWith('monthly')
    expect(result.current.ledgerIncomingFilters).toEqual([])
    expect(result.current.ledgerIncomingStartDate).toBe('')
    expect(result.current.ledgerIncomingReloadFilter).toBe('all')
  })

  // The toolbar all-cycles toggle widens prefs without touching routeState.range, so the route
  // range can already read `monthly` while prefs sit on `all`. Clearing has to write prefs
  // itself: setting routeState.range to a value it already holds is a no-op the sync effect never
  // sees, and the stale wide scope flows straight back in.
  it('narrows the cycle scope even when the route range never widened with it', () => {
    const setLedgerCyclesRange = vi.fn()
    const { result } = renderHook(() => useCycleNavigation({
      loadAll: vi.fn(),
      handleLogout: vi.fn(),
      markSessionLocked: vi.fn(),
      setDashboardData: vi.fn(),
      setTransactions: vi.fn(),
      setActiveTab: vi.fn(),
      setLedgerCyclesRange,
    }))

    act(() => result.current.setLedgerShowAllCycles(true))
    expect(result.current.ledgerShowAllCycles).toBe(true)
    setLedgerCyclesRange.mockClear()

    act(() => result.current.clearIncomingFilters())

    expect(result.current.ledgerShowAllCycles).toBe(false)
    expect(setLedgerCyclesRange).toHaveBeenCalledWith('monthly')
  })

  it('navigates to recurring loans tab with highlighted loan id', async () => {
    const setActiveTab = vi.fn()
    const { result } = renderHook(() => useCycleNavigation({
      loadAll: vi.fn(),
      handleLogout: vi.fn(),
      markSessionLocked: vi.fn(),
      setDashboardData: vi.fn(),
      setTransactions: vi.fn(),
      setActiveTab,
      setLedgerCyclesRange: vi.fn(),
    }))

    act(() => result.current.handleNavigateToLoan('loan-123'))

    expect(setActiveTab).toHaveBeenCalledWith('recurring', expect.objectContaining({
      search: { loan: 'loan-123', subscription: null },
    }))
    expect(result.current.highlightedLoanId).toBe('loan-123')

    act(() => result.current.clearHighlightedLoan())
    expect(result.current.highlightedLoanId).toBeNull()
  })

  it('restores every destination highlight on browser history navigation', () => {
    const { result } = renderHook(() => useCycleNavigation({
      loadAll: vi.fn(),
      handleLogout: vi.fn(),
      markSessionLocked: vi.fn(),
      setDashboardData: vi.fn(),
      setTransactions: vi.fn(),
      setActiveTab: vi.fn(),
      setLedgerCyclesRange: vi.fn(),
    }))

    act(() => {
      window.history.replaceState({}, '', '/commitments-rewards?commitment=goal-1&reward=reward-2')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    expect(result.current.highlightedCommitmentId).toBe('goal-1')
    expect(result.current.highlightedRewardId).toBe('reward-2')

    act(() => {
      window.history.replaceState({}, '', '/settings?account=acc-1')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    expect(result.current.highlightedAccountId).toBe('acc-1')
    expect(result.current.highlightedCommitmentId).toBeNull()
    expect(result.current.highlightedRewardId).toBeNull()

    act(() => {
      window.history.replaceState({}, '', '/drafts?draft=draft-1')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    expect(result.current.highlightedDraftId).toBe('draft-1')
    expect(result.current.highlightedAccountId).toBeNull()
  })
})
