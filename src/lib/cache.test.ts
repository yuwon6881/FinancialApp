import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ACCOUNT_TRACKING_CACHE_VERSION_KEY,
  CACHE_KEYS,
  clearDisposableFinancialCaches,
  clearLocalFinancialData,
  ensureAccountTrackingCacheVersion,
  getCachedCycleSnapshot,
  getCachedJSON,
  getCachedWishlist,
  setCachedCycleSnapshot,
  setCachedJSON,
} from './cache'
import { obfuscateAmount } from './api/amounts'
import type { DashboardData } from '../types'

// The full wipe starts these lazy imports without awaiting them. Loading the real modules (and
// @capacitor/core behind purchaseCapture) can outlive a test file on a cold CI runner and fail
// the run with EnvironmentTeardownError, so stand them in with modules that resolve at once.
const wipes = vi.hoisted(() => ({
  purchaseCaptures: vi.fn(async () => undefined),
  draftDocuments: vi.fn(async () => undefined),
  scanUploads: vi.fn(async () => undefined),
}))
vi.mock('./native/purchaseCapture', () => ({ wipePurchaseCaptures: wipes.purchaseCaptures }))
vi.mock('./draftTransactionDocuments', () => ({ clearDraftTransactionDocuments: wipes.draftDocuments }))
vi.mock('./scanUploadStore', () => ({ clearPendingScanUploads: wipes.scanUploads }))

describe('setCachedJSON', () => {
  beforeEach(() => localStorage.clear())

  it('evicts only disposable caches when quota blocks an outbox write', () => {
    localStorage.setItem(CACHE_KEYS.dashboardData, JSON.stringify({ stale: true }))
    localStorage.setItem(CACHE_KEYS.pendingOperations, JSON.stringify([{ id: 'old-pending' }]))
    localStorage.setItem('failed_operations', JSON.stringify([{ id: 'old-failed' }]))

    const originalSetItem = Storage.prototype.setItem
    let shouldFail = true
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (shouldFail) {
        shouldFail = false
        throw new DOMException('Quota exceeded', 'QuotaExceededError')
      }
      return originalSetItem.call(this, key, value)
    })

    const saved = setCachedJSON(CACHE_KEYS.pendingOperations, [{ id: 'new-pending' }])

    expect(saved).toBe(true)
    expect(localStorage.getItem(CACHE_KEYS.dashboardData)).toBeNull()
    expect(getCachedJSON(CACHE_KEYS.pendingOperations, [])).toEqual([{ id: 'new-pending' }])
    expect(getCachedJSON('failed_operations', [])).toEqual([{ id: 'old-failed' }])
    setItem.mockRestore()
  })

  it('returns false without deleting queues when storage remains unavailable', () => {
    localStorage.setItem(CACHE_KEYS.pendingOperations, JSON.stringify([{ id: 'pending' }]))
    localStorage.setItem('failed_operations', JSON.stringify([{ id: 'failed' }]))
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError')
    })

    expect(() => setCachedJSON(CACHE_KEYS.pendingOperations, [{ id: 'new' }])).not.toThrow()
    expect(setCachedJSON(CACHE_KEYS.pendingOperations, [{ id: 'new' }])).toBe(false)
    expect(getCachedJSON(CACHE_KEYS.pendingOperations, [])).toEqual([{ id: 'pending' }])
    expect(getCachedJSON('failed_operations', [])).toEqual([{ id: 'failed' }])
    setItem.mockRestore()
  })

  it('makes cycle snapshot writes non-fatal', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError')
    })

    expect(() => setCachedCycleSnapshot('Jul', 2026, {} as DashboardData, [])).not.toThrow()
    setItem.mockRestore()
  })

  it('continues clearing other local data when one storage removal throws', async () => {
    localStorage.setItem(CACHE_KEYS.dashboardData, JSON.stringify({ stale: true }))
    localStorage.setItem(CACHE_KEYS.transactions, JSON.stringify([{ id: 'cached-transaction' }]))
    localStorage.setItem('draft_transactions', JSON.stringify([{ id: 'draft-transaction' }]))

    const originalRemoveItem = Storage.prototype.removeItem
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (this: Storage, key) {
      if (key === CACHE_KEYS.dashboardData) {
        throw new DOMException('Storage unavailable', 'SecurityError')
      }
      return originalRemoveItem.call(this, key)
    })

    await expect(clearLocalFinancialData()).resolves.toBeUndefined()
    expect(localStorage.getItem(CACHE_KEYS.dashboardData)).not.toBeNull()
    expect(localStorage.getItem(CACHE_KEYS.transactions)).toBeNull()
    expect(localStorage.getItem('draft_transactions')).toBeNull()
    removeItem.mockRestore()
  })
})

describe('local financial data clearing', () => {
  beforeEach(() => localStorage.clear())

  const disposableKeys = [
    CACHE_KEYS.dashboardData,
    CACHE_KEYS.transactions,
    CACHE_KEYS.recurringPayments,
    CACHE_KEYS.categories,
    CACHE_KEYS.wishlist,
    CACHE_KEYS.savingsGoals,
    CACHE_KEYS.loans,
    CACHE_KEYS.accounts,
    CACHE_KEYS.walletBalance,
    CACHE_KEYS.investmentPortfolio,
    CACHE_KEYS.investmentAllocation,
    'cached_cycle_snapshots',
  ]

  it('removes every disposable cache and its timestamp sidecar', () => {
    for (const key of disposableKeys) {
      localStorage.setItem(key, 'cached')
      localStorage.setItem(`${key}:cached_at`, '123')
    }
    localStorage.setItem('cached_investment_activity:1', 'cached')
    localStorage.setItem('cached_investment_activity:1:cached_at', '123')
    localStorage.setItem('cached_investment_cash_flows:1', 'cached')
    localStorage.setItem('cached_investment_cash_flows:1:cached_at', '123')

    clearDisposableFinancialCaches()

    for (const key of disposableKeys) {
      expect(localStorage.getItem(key)).toBeNull()
      expect(localStorage.getItem(`${key}:cached_at`)).toBeNull()
    }
    expect(localStorage.getItem('cached_investment_activity:1')).toBeNull()
    expect(localStorage.getItem('cached_investment_activity:1:cached_at')).toBeNull()
    expect(localStorage.getItem('cached_investment_cash_flows:1')).toBeNull()
    expect(localStorage.getItem('cached_investment_cash_flows:1:cached_at')).toBeNull()
  })

  it('preserves queues, failed operations, drafts and their backups', () => {
    const userDataKeys = [
      CACHE_KEYS.pendingOperations,
      CACHE_KEYS.pendingTransactions,
      'failed_operations',
      'draft_transactions',
      'pending_operations_backup',
      'pending_transactions_backup',
      'failed_operations_backup',
      'draft_transactions_backup',
    ]
    for (const key of userDataKeys) localStorage.setItem(key, 'keep')

    clearDisposableFinancialCaches()

    for (const key of userDataKeys) expect(localStorage.getItem(key)).toBe('keep')
  })

  it('continues clearing disposable caches when one removal throws', () => {
    localStorage.setItem(CACHE_KEYS.dashboardData, 'blocked')
    localStorage.setItem(CACHE_KEYS.transactions, 'clear-me')
    const originalRemoveItem = Storage.prototype.removeItem
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (this: Storage, key) {
      if (key === CACHE_KEYS.dashboardData) throw new DOMException('Storage unavailable', 'SecurityError')
      return originalRemoveItem.call(this, key)
    })

    expect(() => clearDisposableFinancialCaches()).not.toThrow()
    expect(localStorage.getItem(CACHE_KEYS.dashboardData)).toBe('blocked')
    expect(localStorage.getItem(CACHE_KEYS.transactions)).toBeNull()
    removeItem.mockRestore()
  })

  it('keeps the deliberate full wipe broad enough to remove queued user data', async () => {
    localStorage.setItem(CACHE_KEYS.pendingOperations, 'queued')
    localStorage.setItem(CACHE_KEYS.pendingTransactions, 'pending')
    localStorage.setItem('failed_operations', 'failed')
    localStorage.setItem('draft_transactions', 'draft')
    localStorage.setItem('receipt_scan_job_ids', 'active scans')
    localStorage.setItem('financial-app:forecast-scenario:v1', 'unscoped forecast')
    localStorage.setItem('financial-app:forecast-scenario:v2:["alex","MYR"]', 'scoped forecast')

    await clearLocalFinancialData()

    expect(localStorage.getItem(CACHE_KEYS.pendingOperations)).toBeNull()
    expect(localStorage.getItem(CACHE_KEYS.pendingTransactions)).toBeNull()
    expect(localStorage.getItem('failed_operations')).toBeNull()
    expect(localStorage.getItem('draft_transactions')).toBeNull()
    expect(localStorage.getItem('receipt_scan_job_ids')).toBeNull()
    expect(localStorage.getItem('financial-app:forecast-scenario:v1')).toBeNull()
    expect(localStorage.getItem('financial-app:forecast-scenario:v2:["alex","MYR"]')).toBeNull()
    await vi.waitFor(() => {
      expect(wipes.purchaseCaptures).toHaveBeenCalled()
      expect(wipes.draftDocuments).toHaveBeenCalled()
      expect(wipes.scanUploads).toHaveBeenCalled()
    })
  })
})

describe('cached amount decoding', () => {
  beforeEach(() => localStorage.clear())

  const wish = (price: unknown) => ({
    id: 1,
    name: 'Headphones',
    priority: 'Medium',
    isPurchased: false,
    createdAt: '2026-08-01T00:00:00.000Z',
    isActive: false,
    price,
  })

  const priceOf = (price: unknown): number => {
    localStorage.setItem(CACHE_KEYS.wishlist, JSON.stringify([wish(price)]))
    return getCachedWishlist(CACHE_KEYS.wishlist)[0].price
  }

  // The decision between "obfuscated" and "legacy plaintext" used to be made by asking
  // whether the string parses as a number. The base64 alphabet contains digits, so an
  // obfuscated amount can satisfy that test and was then returned raw — a wildly wrong
  // figure. The obfuscated form is now decided on its decoded shape instead, so it wins
  // whenever it genuinely is one.
  it('decodes obfuscated amounts rather than coercing the encoded string', () => {
    for (const amount of [300, 0.5, 1234.56, -42.75, 12345678]) {
      expect(priceOf(obfuscateAmount(amount))).toBeCloseTo(amount, 2)
    }
  })

  it('still reads plain numbers and legacy plaintext strings', () => {
    expect(priceOf(300)).toBe(300)
    expect(priceOf('300')).toBe(300)
    expect(priceOf('300.00')).toBe(300)
    expect(priceOf('-42.75')).toBe(-42.75)
    // Four digits are valid base64, so this is the case where both readings are possible.
    // It does not decode to anything money-shaped, so the plaintext reading stands.
    expect(priceOf('1234')).toBe(1234)
  })

  it('falls back to zero for values that are neither', () => {
    expect(priceOf('not-an-amount')).toBe(0)
    expect(priceOf(null)).toBe(0)
    expect(priceOf(Number.NaN)).toBe(0)
  })
})

describe('setCachedJSON quota eviction', () => {
  beforeEach(() => localStorage.clear())

  // A marginal overrun used to cost every stale-while-revalidate cache at once, so the
  // next open re-fetched the dashboard, ledger, wishlist, investments and settings. It
  // now evicts one at a time and retries, stopping as soon as the write fits.
  it('stops evicting as soon as the write succeeds', () => {
    localStorage.setItem(CACHE_KEYS.dashboardData, JSON.stringify({ stale: true }))
    localStorage.setItem(CACHE_KEYS.transactions, JSON.stringify([{ id: 'keep-me' }]))
    localStorage.setItem(CACHE_KEYS.wishlist, JSON.stringify([{ id: 'keep-me-too' }]))

    const originalSetItem = Storage.prototype.setItem
    let failuresLeft = 1
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (failuresLeft > 0) {
        failuresLeft -= 1
        throw new DOMException('Quota exceeded', 'QuotaExceededError')
      }
      return originalSetItem.call(this, key, value)
    })

    try {
      expect(setCachedJSON(CACHE_KEYS.pendingOperations, [{ id: 'new-pending' }])).toBe(true)
    } finally {
      setItem.mockRestore()
    }

    // Only the first disposable cache was sacrificed; the rest survived.
    expect(localStorage.getItem(CACHE_KEYS.dashboardData)).toBeNull()
    expect(getCachedJSON(CACHE_KEYS.transactions, [])).toEqual([{ id: 'keep-me' }])
    expect(getCachedJSON(CACHE_KEYS.wishlist, [])).toEqual([{ id: 'keep-me-too' }])
    expect(getCachedJSON(CACHE_KEYS.pendingOperations, [])).toEqual([{ id: 'new-pending' }])
  })
})

describe('kept months', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

  const monthKeys = () => Object.keys(localStorage).filter(key => key.startsWith('cached_cycle_snapshot:')).sort()
  const dashboard = (balance: number) => ({ stats: { balance } } as unknown as DashboardData)

  it('writes only the month that changed', () => {
    setCachedCycleSnapshot('Jan', 2026, dashboard(1), [])
    setCachedCycleSnapshot('Feb', 2026, dashboard(2), [])
    const setItem = vi.spyOn(Storage.prototype, 'setItem')

    setCachedCycleSnapshot('Feb', 2026, dashboard(3), [])

    expect(setItem.mock.calls.map(([key]) => key)).not.toContain('cached_cycle_snapshot:2026-Jan')
    expect(getCachedCycleSnapshot('Jan', 2026)?.dashboardData).toEqual(dashboard(1))
    expect(getCachedCycleSnapshot('Feb', 2026)?.dashboardData).toEqual(dashboard(3))
  })

  it('keeps the six most recently saved months', () => {
    vi.useFakeTimers({ now: new Date('2026-08-01T00:00:00Z') })
    for (const month of ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul']) {
      vi.advanceTimersByTime(1_000)
      setCachedCycleSnapshot(month, 2026, dashboard(1), [])
    }

    expect(monthKeys()).toHaveLength(6)
    expect(getCachedCycleSnapshot('Jan', 2026)).toBeNull()
    expect(getCachedCycleSnapshot('Feb', 2026)).not.toBeNull()
  })

  it('keeps an older month for as long as the app is in use, and drops all of them after a week away', () => {
    vi.useFakeTimers({ now: new Date('2026-08-01T00:00:00Z') })
    setCachedCycleSnapshot('Jan', 2026, dashboard(1), [])
    vi.advanceTimersByTime(6 * 24 * 60 * 60 * 1000)
    setCachedCycleSnapshot('Aug', 2026, dashboard(2), [])
    vi.advanceTimersByTime(6 * 24 * 60 * 60 * 1000)
    expect(getCachedCycleSnapshot('Jan', 2026)).not.toBeNull()

    vi.advanceTimersByTime(2 * 24 * 60 * 60 * 1000)
    expect(getCachedCycleSnapshot('Jan', 2026)).toBeNull()
    expect(monthKeys()).toEqual([])
  })

  it('carries over the months an earlier version kept in one value', () => {
    localStorage.setItem('cached_cycle_snapshots', JSON.stringify({
      '2026-Jan': { dashboardData: dashboard(1), transactions: [{ id: 'tx-1' }], cachedAt: 100 },
      '2026-Feb': { dashboardData: dashboard(2), transactions: [], cachedAt: 200 },
    }))

    expect(getCachedCycleSnapshot('Jan', 2026)).toEqual({ dashboardData: dashboard(1), transactions: [{ id: 'tx-1' }], cachedAt: 100 })
    expect(getCachedCycleSnapshot('Feb', 2026)?.dashboardData).toEqual(dashboard(2))
    expect(localStorage.getItem('cached_cycle_snapshots')).toBeNull()
  })

  it('gives up older months, never the data on screen, when storage is full', () => {
    localStorage.setItem(CACHE_KEYS.dashboardData, JSON.stringify({ onScreen: true }))
    vi.spyOn(Date, 'now').mockReturnValueOnce(1).mockReturnValue(2)
    setCachedCycleSnapshot('Jan', 2026, dashboard(1), [])
    setCachedCycleSnapshot('Feb', 2026, dashboard(2), [])
    const original = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key === 'cached_cycle_snapshot:2026-Mar' && localStorage.getItem('cached_cycle_snapshot:2026-Jan') !== null) {
        throw new DOMException('Quota exceeded', 'QuotaExceededError')
      }
      original.call(this, key, value)
    })

    setCachedCycleSnapshot('Mar', 2026, dashboard(3), [])

    expect(getCachedCycleSnapshot('Mar', 2026)?.dashboardData).toEqual(dashboard(3))
    expect(getCachedCycleSnapshot('Jan', 2026)).toBeNull()
    expect(getCachedJSON(CACHE_KEYS.dashboardData, null)).toEqual({ onScreen: true })
  })

  it('is removed by every way of clearing saved data', async () => {
    setCachedCycleSnapshot('Jan', 2026, dashboard(1), [])
    clearDisposableFinancialCaches()
    expect(monthKeys()).toEqual([])

    setCachedCycleSnapshot('Jan', 2026, dashboard(1), [])
    await clearLocalFinancialData()
    expect(monthKeys()).toEqual([])
    expect(getCachedCycleSnapshot('Jan', 2026)).toBeNull()

    setCachedCycleSnapshot('Jan', 2026, dashboard(1), [])
    localStorage.removeItem(ACCOUNT_TRACKING_CACHE_VERSION_KEY)
    ensureAccountTrackingCacheVersion()
    expect(monthKeys()).toEqual([])
  })
})
