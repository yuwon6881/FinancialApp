import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { queuedTransactionDeleteCoversTarget, useFinancialData } from './useFinancialData'
import * as api from '../lib/api'
import type { RecurringPayment } from '../types'
import { clearSessionSafeDrafts, markSessionSafeDrafts } from '../lib/sessionSafeDrafts'
import { REFRESH_SLICES } from '../lib/refreshSlices'

class ApiErrorLike extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

const payment: RecurringPayment = {
  id: 'rp-1',
  name: 'Streaming',
  amount: 50,
  frequency: 'Monthly',
  category: 'Entertainment',
  ledgerCategory: 'Needs',
  accountId: 'acct-essentials',
  nextDueDate: '2026-08-01',
  dueDate: 1,
  startDate: '2026-01-01',
  active: true,
  paymentMode: 'Manual',
  reminderEnabled: false,
  reminderMode: 'Once',
  reminderLeadDays: 0,
}

const dashboard = {
  setting: { selectedMonth: 'July', selectedYear: 2026, hideSensitive: false, darkMode: false },
  cycleLabel: 'July 2026',
  categories: [],
  stats: {},
  activeRecurringPayments: [],
  trendPoints: [],
  last3TrendPoints: [],
  last6TrendPoints: [],
  pendingNotifications: [],
  monthlyCategoryBreakdown: [],
  last3CategoryBreakdown: [],
  last6CategoryBreakdown: [],
  yearlyCategoryBreakdown: [],
} as any

const insights = {
  last3CategoryBreakdown: [],
  last6CategoryBreakdown: [],
  yearlyCategoryBreakdown: [],
  availableYears: [2026],
  pastThreeMonthsRewardsAverage: 0,
  hasRewardsHistory: false,
} as any

const handleLogout = vi.fn(async () => undefined)
const markSessionLocked = vi.fn()
const markSensitivePreferenceUnavailable = vi.fn()
const mountedFinancialDataHooks = new Set<() => void>()

function renderFinancialData(guardSensitive: () => boolean = () => true, hideSensitive = false, selectedMonth = 'July') {
  // Every option must be stable across renders -- an inline literal or `vi.fn()` here
  // would churn `loadAll`'s identity by itself and mask the churn these tests pin.
  const setDarkMode = vi.fn()
  const showToast = vi.fn()
  const setConfirmModalData = vi.fn()
  const resolveHideSensitive = vi.fn()
  const options = {
    token: 'token-1',
    username: 'test-user',
    lastUnlockedTimeRef: { current: 0 },
    isLocked: false,
    markSessionLocked,
    handleLogout,
    hideSensitive,
    darkMode: false,
    showToast,
    guardSensitive,
    setConfirmModalData,
    resolveHideSensitive,
    markSensitivePreferenceUnavailable,
    setDarkMode,
    loadAllAbortRef: { current: null as AbortController | null },
    selectedMonth,
    setSelectedMonth: vi.fn(),
    selectedYear: 2026,
    setSelectedYear: vi.fn(),
  }
  const rendered = renderHook(
    ({ currentGuardSensitive }) => useFinancialData({ ...options, guardSensitive: currentGuardSensitive } as any),
    { initialProps: { currentGuardSensitive: guardSensitive } },
  )
  mountedFinancialDataHooks.add(rendered.unmount)
  return { ...rendered, setDarkMode, showToast, setConfirmModalData, resolveHideSensitive }
}

function mockHappyApi(recurring: RecurringPayment[] = [payment]) {
  // loadAll boots from the composite endpoint; the individual mocks below still cover the
  // targeted refreshes and the fallback path for a server without /api/bootstrap.
  vi.spyOn(api, 'fetchBootstrap').mockResolvedValue({
    month: 'July',
    year: 2026,
    dashboard,
    insights,
    transactions: [],
    recurringPayments: recurring,
    categories: [],
    wishlist: [],
    autocomplete: [],
    walletBalance: 100,
  } as any)
  vi.spyOn(api, 'fetchDashboard').mockResolvedValue(dashboard)
  vi.spyOn(api, 'fetchTransactions').mockResolvedValue([] as any)
  vi.spyOn(api, 'fetchDashboardInsights').mockResolvedValue(insights)
  vi.spyOn(api, 'fetchRecurringPayments').mockResolvedValue(recurring)
  vi.spyOn(api, 'fetchCategories').mockResolvedValue([] as any)
  vi.spyOn(api, 'fetchWishlist').mockResolvedValue([] as any)
  vi.spyOn(api, 'fetchAutocompleteSuggestions').mockResolvedValue([] as any)
  vi.spyOn(api, 'fetchWalletBalance').mockResolvedValue(100 as any)
}

describe('useFinancialData', () => {
  beforeEach(() => {
    localStorage.clear()
    clearSessionSafeDrafts()
    vi.clearAllMocks()
  })

  afterEach(() => {
    for (const unmount of mountedFinancialDataHooks) unmount()
    mountedFinancialDataHooks.clear()
    vi.restoreAllMocks()
  })

  it('recognizes both single and bulk queued transaction deletes before document upload', () => {
    expect(queuedTransactionDeleteCoversTarget({ entity: 'transaction', type: 'delete', targetId: 'tx-1' }, 'tx-1')).toBe(true)
    expect(queuedTransactionDeleteCoversTarget({
      entity: 'transaction',
      type: 'bulkDelete',
      targetId: 'bulk-1',
      payload: { transactionIds: ['tx-1', 'tx-2'] },
    }, 'tx-2')).toBe(true)
    expect(queuedTransactionDeleteCoversTarget({
      entity: 'transaction',
      type: 'bulkDelete',
      targetId: 'bulk-1',
      payload: { transactionIds: ['tx-1'] },
    }, 'tx-2')).toBe(false)
  })

  it('catches up on return and reconnect without a periodic refresh', async () => {
    // Ensure the lazy catch-up runtime module is cached before firing focus/visibility events
    // so fast test runs do not race the dynamic import in useFinancialCatchUp.
    await import('../lib/financialCatchUpRuntime')
    mockHappyApi()
    const refresh = vi.spyOn(api, 'fetchBootstrapRefresh').mockResolvedValue({
      month: 'Jul', year: 2026, dashboard, insights, transactions: [], walletBalance: 200,
      accounts: [], autocomplete: [], recurringPayments: [payment], categories: [], wishlist: [],
      savingsGoals: [], loans: [],
      // Only presence matters here: the catch-up asks for every slice, and the hook rejects a
      // response that omits one it requested.
      investments: { allocation: {} as never },
      documents: {
        usage: { totalBytes: 0, documentCount: 0, quotaBytes: 1000 },
        availableYears: [], retention: { taxYears: [], noticeWindowDays: 180, keepYears: 7 },
        selectedTaxYear: 2026, summary: null, reliefCategories: [],
      },
    })
    const { result } = renderFinancialData(undefined, false, 'Jul')
    await waitFor(() => expect(result.current.walletBalance).toBe(100))
    expect(refresh).not.toHaveBeenCalled()

    act(() => {
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await waitFor(() => expect(result.current.walletBalance).toBe(200))
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(refresh).toHaveBeenCalledWith([...REFRESH_SLICES], 'Jul', 2026, expect.any(AbortSignal))

    act(() => window.dispatchEvent(new Event('online')))
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2))
  })

  it('blocks financial mutation handlers at execution time in sensitive mode', async () => {
    mockHappyApi()
    const guardSensitive = vi.fn(() => false)
    const { result } = renderFinancialData(guardSensitive)
    await waitFor(() => expect(api.fetchBootstrap).toHaveBeenCalled())

    act(() => {
      result.current.handleUpdateTransaction('tx-1', {} as any)
      result.current.handleDeleteTransaction('tx-1')
      result.current.handleAddPayment({} as any)
      result.current.handleDeletePayment('rp-1')
      result.current.handleUpdateSettings({} as any)
      result.current.handleDeleteCategory('category-1')
    })

    expect(result.current.pendingOps).toHaveLength(0)
    expect(guardSensitive).toHaveBeenCalledTimes(6)
  })

  it('blocks editing, deleting, and syncing prior-session drafts while sensitive mode is active', async () => {
    const draft = {
      id: 'draft-previous-session',
      ledgerId: 'tx-draft-previous-session',
      description: 'Earlier purchase',
      amount: -30,
      date: '2026-07-13',
      category: 'Other',
      ledgerCategory: 'Needs',
      isPendingSync: true,
    }
    localStorage.setItem('draft_transactions', JSON.stringify([draft]))
    mockHappyApi()
    const guardSensitive = vi.fn(() => false)
    const { result } = renderFinancialData(guardSensitive)
    await waitFor(() => expect(result.current.draftTransactions).toEqual([draft]))

    await act(async () => {
      await result.current.handleUpdateDraftTransaction(draft.id, { ...draft, description: 'Changed' } as any)
      await result.current.handleDeleteDraftTransaction(draft.id)
      await expect(result.current.handleSyncDraftBatch()).resolves.toEqual([])
    })

    expect(result.current.draftTransactions).toEqual([draft])
    expect(result.current.pendingOps).toHaveLength(0)
    expect(guardSensitive).toHaveBeenCalledTimes(3)
  })

  it('uses the latest sensitive guard when a draft update is awaiting document storage', async () => {
    const draft = {
      id: 'draft-remasked-during-save',
      ledgerId: 'tx-draft-remasked-during-save',
      description: 'Earlier purchase',
      amount: -30,
      date: '2026-07-13',
      category: 'Other',
      ledgerCategory: 'Needs',
      isPendingSync: true,
    }
    localStorage.setItem('draft_transactions', JSON.stringify([draft]))
    mockHappyApi()
    const documents = await import('../lib/draftTransactionDocuments')
    let finishSave!: () => void
    const saveDraftDocuments = vi.spyOn(documents, 'saveDraftTransactionDocumentChanges').mockImplementation(
      () => new Promise(resolve => { finishSave = resolve }),
    )
    const visibleGuard = vi.fn(() => true)
    const hiddenGuard = vi.fn(() => false)
    const { result, rerender } = renderFinancialData(visibleGuard)
    await waitFor(() => expect(result.current.draftTransactions).toEqual([draft]))

    let update!: Promise<void>
    act(() => {
      update = result.current.handleUpdateDraftTransaction(draft.id, { ...draft, description: 'Changed' } as any)
    })
    await waitFor(() => expect(saveDraftDocuments).toHaveBeenCalledTimes(1))
    rerender({ currentGuardSensitive: hiddenGuard })

    await act(async () => {
      finishSave()
      await update
    })

    expect(result.current.draftTransactions[0]?.description).toBe('Earlier purchase')
    expect(visibleGuard).toHaveBeenCalledTimes(2)
    expect(hiddenGuard).toHaveBeenCalledTimes(1)
  })

  it('allows staging and queueing draft transactions in sensitive mode without calling guardSensitive', async () => {
    mockHappyApi()
    vi.spyOn(api, 'fetchBootstrap').mockResolvedValue({
      month: 'July',
      year: 2026,
      dashboard,
      insights,
      transactions: [],
      recurringPayments: [],
      categories: [{ id: 'transport', name: 'Transport', type: 'outflow' }],
      wishlist: [],
      autocomplete: [],
      walletBalance: 100,
    } as any)
    vi.spyOn(api, 'addTransaction').mockReturnValue(new Promise(() => undefined) as any)
    const guardSensitive = vi.fn(() => false)
    const { result } = renderFinancialData(guardSensitive)
    await waitFor(() => expect(result.current.allCategories).toHaveLength(1))

    act(() => {
      const staged = result.current.handleStageDraftTransactions([{
        description: 'Pre-wake Bus',
        amount: -12,
        date: '2026-07-13',
        category: 'Transport',
        ledgerCategory: 'Essentials',
        accountId: 'acct-essentials',
        stabilityReloadIntent: 'NotRequired',
      }])
      expect(staged).toHaveLength(1)
    })

    // The dates it answers with are what the app names the other cycle from, once they are recorded.
    await act(async () => {
      await expect(result.current.handleSyncDraftBatch()).resolves.toEqual(['2026-07-13'])
    })

    expect(result.current.draftTransactions).toHaveLength(0)
    expect(result.current.pendingOps).toHaveLength(1)
    expect(result.current.pendingOps[0].entity).toBe('transaction')
    expect(guardSensitive).not.toHaveBeenCalled()
  })

  it('syncs current-session drafts while keeping prior-session drafts queued in sensitive mode', async () => {
    const earlierDraft = {
      id: 'draft-earlier-session',
      ledgerId: 'tx-draft-earlier-session',
      description: 'Earlier purchase',
      amount: -30,
      date: '2026-07-13',
      category: 'Transport',
      ledgerCategory: 'Essentials',
      accountId: 'acct-essentials',
      stabilityReloadIntent: 'NotRequired',
      isPendingSync: true,
    }
    const currentDraft = {
      ...earlierDraft,
      id: 'draft-current-session',
      ledgerId: 'tx-current-session',
      description: 'Current purchase',
    }
    localStorage.setItem('draft_transactions', JSON.stringify([earlierDraft, currentDraft]))
    markSessionSafeDrafts([currentDraft.id])
    mockHappyApi()
    vi.spyOn(api, 'addTransaction').mockReturnValue(new Promise(() => undefined) as any)
    vi.mocked(api.fetchBootstrap).mockResolvedValue({
      month: 'July',
      year: 2026,
      dashboard,
      insights,
      transactions: [],
      recurringPayments: [],
      categories: [{ id: 'transport', name: 'Transport', type: 'outflow' }],
      wishlist: [],
      autocomplete: [],
      walletBalance: 100,
    } as any)
    const guardSensitive = vi.fn(() => false)
    const { result } = renderFinancialData(guardSensitive, true)
    await waitFor(() => expect(result.current.allCategories).toHaveLength(1))

    await act(async () => { await result.current.handleSyncDraftBatch() })

    expect(result.current.draftTransactions).toEqual([earlierDraft])
    expect(result.current.pendingOps).toHaveLength(1)
    expect(result.current.pendingOps[0].payload).toMatchObject({ description: 'Current purchase' })
    expect(guardSensitive).not.toHaveBeenCalled()
  })

  describe('recording a draft once', () => {
    const waiting = {
      id: 'draft-lunch', ledgerId: 'tx-lunch', description: 'Lunch', amount: -12, date: '2026-07-13',
      category: 'Transport', ledgerCategory: 'Essentials', accountId: 'acct-essentials', isPendingSync: true,
    }
    const withCategory = () => {
      mockHappyApi()
      vi.spyOn(api, 'addTransaction').mockReturnValue(new Promise(() => undefined) as any)
      vi.mocked(api.fetchBootstrap).mockResolvedValue({
        month: 'July', year: 2026, dashboard, insights, transactions: [], recurringPayments: [],
        categories: [{ id: 'transport', name: 'Transport', type: 'outflow' }], wishlist: [], autocomplete: [], walletBalance: 100,
      } as any)
    }

    it('sends the draft under the id it was staged with, and nothing that belongs to this device', async () => {
      localStorage.setItem('draft_transactions', JSON.stringify([
        { ...waiting, confirmedCommitmentMove: { source: 'Rewards', amount: 12, shortfall: 3 } },
      ]))
      withCategory()
      const { result } = renderFinancialData()
      await waitFor(() => expect(result.current.allCategories).toHaveLength(1))
      await act(async () => { await result.current.handleSyncDraftBatch() })

      expect(result.current.pendingOps[0]).toMatchObject({ entity: 'transaction', type: 'add', targetId: 'tx-lunch' })
      expect(result.current.pendingOps[0].payload).toMatchObject({ id: 'tx-lunch', description: 'Lunch' })
      for (const field of ['ledgerId', 'confirmedCommitmentMove', 'isPendingSync']) {
        expect(result.current.pendingOps[0].payload).not.toHaveProperty(field)
      }
    })

    it('drops a draft the app was closed on after it had been queued', async () => {
      localStorage.setItem('draft_transactions', JSON.stringify([waiting, { ...waiting, id: 'draft-tea', ledgerId: 'tx-tea', description: 'Tea' }]))
      localStorage.setItem('pending_operations', JSON.stringify([{
        id: 'op-1', entity: 'transaction', type: 'add', targetId: 'tx-lunch', payload: { ...waiting, id: 'tx-lunch' }, createdAt: Date.now(), retryCount: 0,
      }]))
      withCategory()
      const { result } = renderFinancialData()

      await waitFor(() => expect(result.current.draftTransactions.map(draft => draft.id)).toEqual(['draft-tea']))
    })

    it('follows the other window when the queue is recorded or added to there', async () => {
      localStorage.setItem('draft_transactions', JSON.stringify([waiting]))
      withCategory()
      const { result } = renderFinancialData()
      await waitFor(() => expect(result.current.draftTransactions).toHaveLength(1))

      const other = { ...waiting, id: 'draft-other', ledgerId: 'tx-other', description: 'From the home screen app' }
      act(() => {
        localStorage.setItem('draft_transactions', JSON.stringify([other]))
        window.dispatchEvent(new StorageEvent('storage', { key: 'draft_transactions' }))
      })

      expect(result.current.draftTransactions.map(draft => draft.id)).toEqual(['draft-other'])
      await act(async () => {
        await expect(result.current.handleUpdateDraftTransaction('draft-lunch', waiting)).rejects.toThrow(/no longer waiting/)
      })
    })

    it('keeps every draft waiting when this device cannot hold the queue', async () => {
      localStorage.setItem('draft_transactions', JSON.stringify([waiting]))
      withCategory()
      const { result } = renderFinancialData()
      await waitFor(() => expect(result.current.allCategories).toHaveLength(1))
      const setItem = Storage.prototype.setItem
      const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
        if (key === 'pending_operations' || key === 'draft_transactions') throw new DOMException('full', 'QuotaExceededError')
        setItem.call(this, key, value)
      })
      try {
        await act(async () => { await expect(result.current.handleSyncDraftBatch()).rejects.toThrow(/Free some space/) })
        expect(result.current.draftTransactions).toHaveLength(1)
        expect(result.current.pendingOps).toHaveLength(0)
        expect(() => result.current.handleStageDraftTransactions([waiting])).toThrow(/Free some space/)
        expect(result.current.draftTransactions).toHaveLength(1)
      } finally {
        full.mockRestore()
      }
    })
  })

  it('restores a deleted draft at its original position through toast Undo', async () => {
    const drafts = [
      { id: 'draft-1', description: 'First', amount: -10, date: '2026-07-01', category: 'Other', ledgerCategory: 'Needs', isPendingSync: true },
      { id: 'draft-2', description: 'Second', amount: -20, date: '2026-07-02', category: 'Other', ledgerCategory: 'Needs', isPendingSync: true },
    ]
    localStorage.setItem('draft_transactions', JSON.stringify(drafts))
    mockHappyApi()
    const { result, showToast } = renderFinancialData()
    await waitFor(() => expect(result.current.draftTransactions.map(item => item.id)).toEqual(['draft-1', 'draft-2']))

    await act(async () => { await result.current.handleDeleteDraftTransaction('draft-1') })
    expect(result.current.draftTransactions.map(item => item.id)).toEqual(['draft-2'])
    const undo = showToast.mock.calls.at(-1)?.[3]
    expect(undo?.label).toBe('Undo')

    await act(async () => { undo.onAction(); await Promise.resolve() })
    await waitFor(() => expect(result.current.draftTransactions.map(item => item.id)).toEqual(['draft-1', 'draft-2']))
  })

  it('queues top drafts first and reverses them in same-day newest-first Ledger timestamps', async () => {
    const drafts = [
      {
        id: 'draft-groceries',
        description: 'Groceries',
        amount: -80,
        date: '2026-07-13',
        category: 'Transport',
        ledgerCategory: 'Essentials',
        accountId: 'acct-essentials',
        stabilityReloadIntent: 'NotRequired',
        isPendingSync: true,
      },
      {
        id: 'draft-fuel',
        description: 'Car Fuel',
        amount: -30,
        date: '2026-07-13',
        category: 'Transport',
        ledgerCategory: 'Essentials',
        accountId: 'acct-essentials',
        stabilityReloadIntent: 'NotRequired',
        isPendingSync: true,
      },
    ]
    localStorage.setItem('draft_transactions', JSON.stringify(drafts))
    mockHappyApi()
    vi.spyOn(api, 'addTransaction').mockReturnValue(new Promise(() => undefined) as any)
    vi.mocked(api.fetchBootstrap).mockResolvedValue({
      month: 'July',
      year: 2026,
      dashboard,
      insights,
      transactions: [],
      recurringPayments: [],
      categories: [{ id: 'transport', name: 'Transport', type: 'outflow' }],
      wishlist: [],
      autocomplete: [],
      walletBalance: 100,
    } as any)
    const { result } = renderFinancialData()
    await waitFor(() => expect(result.current.allCategories).toHaveLength(1))

    await act(async () => {
      await result.current.handleSyncDraftBatch()
    })

    expect(result.current.pendingOps.map(operation => operation.payload?.description)).toEqual([
      'Groceries',
      'Car Fuel',
    ])
    const postedAt = result.current.pendingOps.map(operation => Date.parse(String(operation.payload?.postedAt)))
    expect(postedAt[0]).toBeLessThan(postedAt[1])
  })

  it('starts with bootstrap directly and does not restart startup when the outbox queue changes', async () => {
    mockHappyApi()

    const { result } = renderFinancialData()
    await waitFor(() => expect(api.fetchBootstrap).toHaveBeenCalledTimes(1))

    act(() => {
      result.current.mutateQueue(prev => [...prev])
    })
    // The queue really did change identity -- that is what used to churn `loadAll`. Keep it
    // empty so this assertion cannot confuse a legitimate post-dispatch refresh with startup.
    expect(result.current.pendingOps).toHaveLength(0)
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })

    expect(api.fetchBootstrap).toHaveBeenCalledTimes(1)
  })

  it('does not let a late startup response roll back a newly selected theme', async () => {
    let resolveBootstrap: (value: unknown) => void = () => undefined
    vi.spyOn(api, 'fetchBootstrap').mockReturnValue(new Promise(resolve => {
      resolveBootstrap = resolve
    }) as any)
    vi.spyOn(api, 'updateDarkMode').mockReturnValue(new Promise(() => undefined) as any)

    const { result, setDarkMode } = renderFinancialData()
    await waitFor(() => expect(api.fetchBootstrap).toHaveBeenCalled())

    act(() => {
      result.current.handleUpdateDarkModePreference(true)
    })

    await act(async () => {
      resolveBootstrap({
        month: 'July',
        year: 2026,
        dashboard,
        insights,
        transactions: [],
        recurringPayments: [],
        categories: [],
        wishlist: [],
        autocomplete: [],
        walletBalance: 100,
      })
    })

    await waitFor(() => expect(result.current.dashboardData?.setting.darkMode).toBe(true))
    expect(setDarkMode).toHaveBeenLastCalledWith(true)
    expect(JSON.parse(localStorage.getItem('cached_dashboard_data') ?? '{}').setting.darkMode).toBe(true)
  })

  it('preserves a theme choice when its fast save completes before the stale startup response', async () => {
    let resolveBootstrap: (value: unknown) => void = () => undefined
    vi.spyOn(api, 'fetchBootstrap').mockReturnValue(new Promise(resolve => {
      resolveBootstrap = resolve
    }) as any)
    vi.spyOn(api, 'updateDarkMode').mockResolvedValue(undefined as any)

    const { result, setDarkMode } = renderFinancialData()
    await waitFor(() => expect(api.fetchBootstrap).toHaveBeenCalled())

    act(() => {
      result.current.handleUpdateDarkModePreference(true)
    })
    await waitFor(() => expect(api.updateDarkMode).toHaveBeenCalledWith(true))
    await waitFor(() => expect(result.current.pendingOps).toHaveLength(0))

    await act(async () => {
      resolveBootstrap({
        month: 'July',
        year: 2026,
        dashboard,
        insights,
        transactions: [],
        recurringPayments: [],
        categories: [],
        wishlist: [],
        autocomplete: [],
        walletBalance: 100,
      })
    })

    await waitFor(() => expect(result.current.dashboardData?.setting.darkMode).toBe(true))
    expect(setDarkMode).toHaveBeenLastCalledWith(true)
    expect(JSON.parse(localStorage.getItem('cached_dashboard_data') ?? '{}').setting.darkMode).toBe(true)
  })

  it('puts the previous theme back on screen when a theme change is undone', async () => {
    mockHappyApi()
    vi.spyOn(api, 'updateDarkMode').mockResolvedValue(undefined as any)
    const { result, setDarkMode, showToast } = renderFinancialData()
    await waitFor(() => expect(result.current.dashboardData).not.toBeNull())

    act(() => result.current.handleUpdateDarkModePreference(true))
    await waitFor(() => expect(showToast.mock.calls.some(call => call[3]?.label === 'Undo')).toBe(true))
    setDarkMode.mockClear()
    act(() => showToast.mock.calls.find(call => call[3]?.label === 'Undo')![3].onAction())

    expect(setDarkMode).toHaveBeenLastCalledWith(false)
    await waitFor(() => expect(api.updateDarkMode).toHaveBeenLastCalledWith(false))
  })

  it('hides amounts at once when revealing them is undone', async () => {
    mockHappyApi()
    vi.spyOn(api, 'updateHideSensitive').mockResolvedValue(undefined as any)
    const { result, resolveHideSensitive, showToast } = renderFinancialData()
    await waitFor(() => expect(result.current.dashboardData).not.toBeNull())
    act(() => result.current.setDashboardData(current => current && ({ ...current, setting: { ...current.setting, hideSensitive: true } })))

    act(() => result.current.handleUpdateHideSensitivePreference(false))
    await waitFor(() => expect(showToast.mock.calls.some(call => call[3]?.label === 'Undo')).toBe(true))
    resolveHideSensitive.mockClear()
    act(() => showToast.mock.calls.find(call => call[3]?.label === 'Undo')![3].onAction())

    expect(resolveHideSensitive).toHaveBeenLastCalledWith(true)
    await waitFor(() => expect(api.updateHideSensitive).toHaveBeenLastCalledWith(true))
  })

  it('undoes a budget save without bringing back the cycle that was open then', async () => {
    mockHappyApi()
    vi.spyOn(api, 'updateSettings').mockResolvedValue(dashboard.setting as any)
    const { result, showToast } = renderFinancialData()
    await waitFor(() => expect(result.current.dashboardData).not.toBeNull())
    const plan = { targetStabilityFund: 20000, essentialsAlloc: 0.4, growthAlloc: 0.3, stabilityAlloc: 0.2, rewardsAlloc: 0.1, cycleDay: 25, currency: 'MYR' }

    act(() => result.current.handleUpdateSettings(plan))
    await waitFor(() => expect(showToast.mock.calls.some(call => call[3]?.label === 'Undo')).toBe(true))
    act(() => showToast.mock.calls.find(call => call[3]?.label === 'Undo')![3].onAction())

    const undo = result.current.pendingOps.find(op => op.isUndo)
    expect(undo?.payload).not.toHaveProperty('selectedMonth')
    expect(undo?.payload).not.toHaveProperty('lastSummaryCycleSeen')
    expect(undo?.payload).not.toHaveProperty('planHistory')
  })

  it('applies the same stale-bootstrap protection to the other financial settings', async () => {
    let resolveBootstrap: (value: unknown) => void = () => undefined
    vi.spyOn(api, 'fetchBootstrap').mockReturnValue(new Promise(resolve => {
      resolveBootstrap = resolve
    }) as any)
    vi.spyOn(api, 'updateSettings').mockResolvedValue(dashboard.setting as any)

    const { result } = renderFinancialData()
    await waitFor(() => expect(api.fetchBootstrap).toHaveBeenCalled())

    act(() => {
      result.current.handleUpdateSettings({
        targetStabilityFund: 20000,
        essentialsAlloc: 0.4,
        growthAlloc: 0.3,
        stabilityAlloc: 0.2,
        rewardsAlloc: 0.1,
        cycleDay: 25,
        currency: 'MYR',
      })
    })
    await waitFor(() => expect(api.updateSettings).toHaveBeenCalled())
    await waitFor(() => expect(result.current.pendingOps).toHaveLength(0))

    await act(async () => {
      resolveBootstrap({
        month: 'July',
        year: 2026,
        dashboard,
        insights,
        transactions: [],
        recurringPayments: [],
        categories: [],
        wishlist: [],
        autocomplete: [],
        walletBalance: 100,
      })
    })

    await waitFor(() => expect(result.current.dashboardData?.setting.currency).toBe('MYR'))
    expect(result.current.dashboardData?.setting.cycleDay).toBe(25)
  })

  it('logs out on a status-coded 401 that has no "401" in its message', async () => {
    mockHappyApi()
    vi.spyOn(api, 'fetchBootstrap').mockRejectedValue(new ApiErrorLike('Request failed', 401))

    renderFinancialData()

    await waitFor(() => expect(handleLogout).toHaveBeenCalled())
    expect(markSensitivePreferenceUnavailable).not.toHaveBeenCalled()
  })

  it('locks the session on a status-coded 423 that has no "423" in its message', async () => {
    mockHappyApi()
    vi.spyOn(api, 'fetchBootstrap').mockRejectedValue(new ApiErrorLike('Request failed', 423))

    renderFinancialData()

    await waitFor(() => expect(markSessionLocked).toHaveBeenCalled())
    expect(handleLogout).not.toHaveBeenCalled()
  })

  it('queues reminder updates and projects them while offline', async () => {
    mockHappyApi()
    const updateReminder = vi.spyOn(api, 'updateRecurringPaymentReminder').mockResolvedValue(undefined)

    const originalOnline = navigator.onLine

    try {
      const { result } = renderFinancialData()
      await waitFor(() => expect(result.current.recurringPayments).toHaveLength(1))
      Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false })
      act(() => window.dispatchEvent(new Event('offline')))

      act(() => {
        result.current.handleUpdateReminder('rp-1', { enabled: true, mode: 'Once', leadDays: 0 })
      })
      await waitFor(() => expect(result.current.allRecurringPayments[0].reminderEnabled).toBe(true))

      expect(result.current.pendingOps).toEqual([expect.objectContaining({
        entity: 'recurringPayment',
        type: 'reminder',
        targetId: 'rp-1',
        payload: expect.objectContaining({ reminderEnabled: true, reminderMode: 'Once', reminderLeadDays: 0 }),
      })])
      expect(updateReminder).not.toHaveBeenCalled()
    } finally {
      Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: originalOnline })
    }
  })

  it('queues pay-early with an optimistic ledger row while offline', async () => {
    mockHappyApi()
    const settleOccurrence = vi.spyOn(api, 'settleRecurringOccurrence').mockResolvedValue({
      occurrence: {} as never,
      transaction: { id: 'tx-server', date: '2026-08-02', description: 'Streaming', category: 'Entertainment', ledgerCategory: 'Needs', amount: -50, recurringPaymentId: 'rp-1', recurringOccurrenceDate: '2026-08-01' },
      nextOccurrenceDate: '2026-09-01',
    })
    const originalOnline = navigator.onLine

    try {
      const { result } = renderFinancialData()
      await waitFor(() => expect(result.current.recurringPayments).toHaveLength(1))
      Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false })
      act(() => window.dispatchEvent(new Event('offline')))

      act(() => {
        result.current.handlePayEarly('rp-1')
      })

      await waitFor(() => expect(result.current.pendingOps).toEqual([expect.objectContaining({
        entity: 'recurringOccurrence',
        type: 'settle',
        targetId: 'rp-1:2026-08-01',
      })]))
      expect(result.current.allTransactions).toEqual([expect.objectContaining({
        description: 'Streaming',
        recurringPaymentId: 'rp-1',
        recurringOccurrenceDate: '2026-08-01',
        amount: -50,
        isPendingSync: true,
      })])
      expect(settleOccurrence).not.toHaveBeenCalled()
    } finally {
      Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: originalOnline })
    }
  })
// The server retires a spending guide as part of the same write that restricts a category to
  // money in, so the projection has to say so too — otherwise the limit stays on screen with
  // nothing watching it, and a queued limit edit folded into this op is refused outright.
  it('drops a spending guide when a category is restricted to money in', async () => {
    mockHappyApi()
    vi.spyOn(api, 'fetchCategories').mockResolvedValue([
      { id: 'cat-1', name: 'Food', type: 'outflow', cycleLimit: 250 },
    ] as any)
    vi.spyOn(api, 'fetchBootstrap').mockResolvedValue({
      month: 'July',
      year: 2026,
      dashboard,
      insights,
      transactions: [],
      recurringPayments: [],
      categories: [{ id: 'cat-1', name: 'Food', type: 'outflow', cycleLimit: 250 }],
      wishlist: [],
      autocomplete: [],
      walletBalance: 100,
    } as any)

    const originalOnline = navigator.onLine
    try {
      const { result } = renderFinancialData()
      await waitFor(() => expect(result.current.allCategories).toHaveLength(1))
      Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false })
      act(() => window.dispatchEvent(new Event('offline')))

      act(() => {
        result.current.handleUpdateCategoryType('cat-1', 'inflow')
      })

      await waitFor(() => expect(result.current.allCategories[0].cycleLimit).toBeNull())
      expect(result.current.pendingOps).toEqual([expect.objectContaining({
        entity: 'category',
        type: 'update',
        targetId: 'cat-1',
        payload: expect.objectContaining({ type: 'inflow', cycleLimit: null }),
      })])
    } finally {
      Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: originalOnline })
    }
  })
})
