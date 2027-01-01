import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from './api'
import { chatWithAi } from './api/ai'
import { fetchCycleComparison } from './api/cycleComparison'

const dashboardPayload = {
  setting: {
    targetStabilityFund: 'd1leUV5NWVE=',
    selectedMonth: 'Jun',
    selectedYear: 2026,
    essentialsAlloc: 0.5,
    growthAlloc: 0.25,
    stabilityAlloc: 0.15,
    rewardsAlloc: 0.1,
    cycleDay: 28,
    darkMode: true,
    hideSensitive: false,
    currency: 'MYR',
  },
  categories: [],
  stats: {
    totalBalance: 'd1leUV5NWVE=',
    monthlyIncome: 'd1leUV5NWVE=',
    monthlyInflow: 'd1leUV5NWVE=',
    monthlyExpenses: 'd1leUV5NWVE=',
    activeRecurringTotal: 'd1leUV5NWVE=',
  },
  activeRecurringPayments: [],
  trendPoints: [],
  last3TrendPoints: [],
  last6TrendPoints: [],
  pendingNotifications: [],
  monthlyCategoryBreakdown: [],
}

function mockDashboardFetch() {
  return vi.fn(() =>
    Promise.resolve(new Response(JSON.stringify(dashboardPayload), { status: 200 }))
  )
}

beforeEach(() => {
  api.invalidateCache()
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('fetchDashboard request caching', () => {
  it('can read a summary cycle without persisting it as the selected report period', async () => {
    const fetchMock = mockDashboardFetch()
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(window, 'fetch', { value: fetchMock, configurable: true })

    await api.fetchDashboard('Jun', 2026, undefined, false, true)

    const [url] = fetchMock.mock.calls[0] as unknown as [string]
    expect(url).toContain('/financial/dashboard?month=Jun&year=2026&persistSelection=false&summaryOnly=true')
  })

  it('reads a summary from the whole dashboard of that cycle while it is fresh', async () => {
    const fetchMock = mockDashboardFetch()
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(window, 'fetch', { value: fetchMock, configurable: true })

    const whole = await api.fetchDashboard('Jun', 2026)
    expect(await api.fetchDashboard('Jun', 2026, undefined, false, true)).toBe(whole)
    expect(await fetchCycleComparison('Jun', 2026)).toBe(whole)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await api.fetchDashboard('May', 2026, undefined, false, true)
    expect(String(fetchMock.mock.calls[1])).toContain('includeRecovery=true')
  })

  it('asks for the comparison alone, and reads it from a server that answers with everything', async () => {
    const fetchMock = mockDashboardFetch()
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(window, 'fetch', { value: fetchMock, configurable: true })

    const comparison = await fetchCycleComparison('May', 2026)
    expect(String(fetchMock.mock.calls[0])).toContain('/financial/dashboard?month=May&year=2026&persistSelection=false&comparisonOnly=true')
    expect(Object.keys(comparison)).toEqual(['stats', 'categories', 'monthlyCategoryBreakdown'])
    expect(Number.isFinite(comparison.stats.monthlyInflow)).toBe(true)
  })

  it('dedupes abortable startup requests onto one shared fetch', async () => {
    const fetchMock = mockDashboardFetch()
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(window, 'fetch', { value: fetchMock, configurable: true })

    await api.fetchDashboard(undefined, undefined, new AbortController().signal)
    await api.fetchDashboard(undefined, undefined, new AbortController().signal)

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('an aborted caller detaches without cancelling the shared fetch', async () => {
    const fetchMock = mockDashboardFetch()
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(window, 'fetch', { value: fetchMock, configurable: true })

    const ac = new AbortController()
    const abortedCall = api.fetchDashboard(undefined, undefined, ac.signal)
    ac.abort()

    await expect(abortedCall).rejects.toMatchObject({ name: 'AbortError' })
    // The underlying fetch completed and warmed the cache for the next caller.
    await expect(api.fetchDashboard()).resolves.toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('still dedupes non-abortable dashboard requests', async () => {
    const fetchMock = mockDashboardFetch()
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(window, 'fetch', { value: fetchMock, configurable: true })

    await Promise.all([
      api.fetchDashboard(),
      api.fetchDashboard(),
    ])

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('chatWithAi state contract', () => {
  it('sends conversation state in the request body and returns it from the response', async () => {
    const state = { lastMatchedTransactionIds: ['coffee-1'], pendingLedgerRequest: 'Coffee 12' }
    const fetchMock = vi.fn(() =>
      Promise.resolve(new Response(
        JSON.stringify({ reply: 'ok', actions: [], closeChat: false, state }),
        { status: 200 },
      )))
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(window, 'fetch', { value: fetchMock, configurable: true })

    const result = await chatWithAi('how much did I spend', [], state)

    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body)
    expect(body.state).toEqual(state)
    expect(result.state).toEqual(state)
  })

  it('sends null state when none is provided and tolerates a missing state field', async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(new Response(
        JSON.stringify({ reply: 'ok', actions: [], closeChat: false }),
        { status: 200 },
      )))
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(window, 'fetch', { value: fetchMock, configurable: true })

    const result = await chatWithAi('hello', [])

    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body)
    expect(body.state).toBeNull()
    expect(result.state).toBeNull()
  })

  it('normalizes malformed response state before returning it to the panel', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response(
      JSON.stringify({ reply: 'ok', actions: [], closeChat: false, state: {
        lastLoanId: '  loan-home  ',
        lastMatchedTransactionIds: ['a', 42, '', ...Array.from({ length: 60 }, (_, i) => `id-${i}`)],
        lastSavingsGoalId: -4,
        lastReportCycleKey: 7,
        lastIntent: 'ledger.spending_total',
      } }),
      { status: 200 },
    )))
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(window, 'fetch', { value: fetchMock, configurable: true })

    const result = await chatWithAi('follow up', [])

    expect(result.state?.lastLoanId).toBe('loan-home')
    expect(result.state?.lastMatchedTransactionIds).toHaveLength(50)
    expect(result.state?.lastSavingsGoalId).toBeUndefined()
    expect(result.state?.lastReportCycleKey).toBeUndefined()
    // Fields the server no longer sends are dropped rather than carried forward.
    expect(result.state).not.toHaveProperty('lastIntent')
  })
})

describe('session lock and unlock ordering', () => {
  it('sends the unlock only after an inactivity lock still in flight has answered', async () => {
    // Both writes touch the same session row and the browser guarantees no ordering between them.
    // A lock issued as the page opens used to land after the unlock it raced, leaving the session
    // locked despite an accepted password -- the user's first unlock did nothing.
    const calls: string[] = []
    let answerLock: (response: Response) => void = () => {}
    const pendingLock = new Promise<Response>(resolve => { answerLock = resolve })
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      calls.push(url)
      return url.includes('/auth/lock')
        ? pendingLock
        : Promise.resolve(new Response(JSON.stringify({ verified: true }), { status: 200 }))
    })
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(window, 'fetch', { value: fetchMock, configurable: true })

    const lock = api.lockSession()
    const verify = api.verifyPassword('correct horse')

    // A whole task, not a microtask: an unlock that does not wait needs several awaits to reach fetch.
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(calls.filter(url => url.includes('/auth/verify-password'))).toHaveLength(0)

    answerLock(new Response('{}', { status: 200 }))
    await lock
    await expect(verify).resolves.toEqual({ verified: true })

    const lockIndex = calls.findIndex(url => url.includes('/auth/lock'))
    const verifyIndex = calls.findIndex(url => url.includes('/auth/verify-password'))
    expect(lockIndex).toBeGreaterThanOrEqual(0)
    expect(verifyIndex).toBeGreaterThan(lockIndex)
  })

  it('does not wait when a lock request failed outright', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => String(input).includes('/auth/lock')
      ? Promise.reject(new Error('offline'))
      : Promise.resolve(new Response(JSON.stringify({ verified: true }), { status: 200 })))
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(window, 'fetch', { value: fetchMock, configurable: true })

    await expect(api.lockSession()).rejects.toThrow('offline')
    await expect(api.verifyPassword('correct horse')).resolves.toEqual({ verified: true })
  })
})

describe('split API client compatibility', () => {
  it('does not attach a bearer header on the web (cookie-authenticated)', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response('[]', { status: 200 })))
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(window, 'fetch', { value: fetchMock, configurable: true })

    await api.fetchTransactions()

    const [, requestInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    const headers = new Headers(requestInit.headers)
    expect(headers.get('Authorization')).toBeNull()
  })

  it('evicts a rejected cached request so the next call can retry', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('{}', { status: 500 }))
      .mockResolvedValueOnce(new Response('[]', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(window, 'fetch', { value: fetchMock, configurable: true })

    await expect(api.fetchTransactions()).rejects.toThrow('Failed to fetch transactions')
    await expect(api.fetchTransactions()).resolves.toEqual([])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('invalidates cached reads after a successful mutation', async () => {
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PUT') return Promise.resolve(new Response(null, { status: 204 }))
      return Promise.resolve(new Response(JSON.stringify(dashboardPayload), { status: 200 }))
    })
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(window, 'fetch', { value: fetchMock, configurable: true })

    await api.fetchDashboard()
    await api.fetchDashboard()
    await api.updateSettings({
      targetStabilityFund: 1_000,
      essentialsAlloc: 0.5,
      growthAlloc: 0.25,
      stabilityAlloc: 0.15,
      rewardsAlloc: 0.1,
      cycleDay: 28,
    })
    await api.fetchDashboard()

    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('dispatches the session-locked event for protected 423 responses', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response('{}', { status: 423 })))
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(window, 'fetch', { value: fetchMock, configurable: true })
    const onLocked = vi.fn()

    window.addEventListener(api.SESSION_LOCKED_EVENT, onLocked, { once: true })
    await expect(api.fetchTransactions()).rejects.toThrow('423 Locked')

    expect(onLocked).toHaveBeenCalledOnce()
  })

  it('preserves server error messages for endpoints that expose them', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response(
      JSON.stringify({ message: 'Category already exists' }),
      { status: 409 },
    )))
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(window, 'fetch', { value: fetchMock, configurable: true })

    await expect(api.addCategory({ name: 'Food' }))
      .rejects.toThrow('Category already exists')
  })

  it('rejects failed dark-mode and sensitive-display preference updates', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('{}', { status: 500 }))
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(window, 'fetch', { value: fetchMock, configurable: true })

    await expect(api.updateDarkMode(true))
      .rejects.toMatchObject({ status: 500, message: 'Failed to persist dark mode preference' })
    await expect(api.updateHideSensitive(false))
      .rejects.toMatchObject({ status: 503, message: 'Failed to persist hide sensitive preference' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  // Runs last because it resets modules to evaluate the native Capacitor tokenStore branch.
  it('adds the bearer token to authenticated requests on native', async () => {
    vi.resetModules()
    vi.doMock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }))
    const secureStore = new Map<string, string>([['auth_token', 'test-token']])
    vi.doMock('@aparajita/capacitor-secure-storage', () => ({
      SecureStorage: {
        get: vi.fn(async (key: string) => secureStore.get(key) ?? null),
        set: vi.fn(async (key: string, value: string) => { secureStore.set(key, value) }),
        remove: vi.fn(async (key: string) => { secureStore.delete(key) }),
      },
    }))
    const fetchMock = vi.fn(() => Promise.resolve(new Response('[]', { status: 200 })))
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(window, 'fetch', { value: fetchMock, configurable: true })

    try {
      const nativeApi = await import('./api')
      await nativeApi.fetchTransactions()

      const [, requestInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
      const headers = new Headers(requestInit.headers)
      expect(headers.get('Authorization')).toBe('Bearer test-token')
    } finally {
      vi.doUnmock('@capacitor/core')
      vi.doUnmock('@aparajita/capacitor-secure-storage')
    }
  })
})
