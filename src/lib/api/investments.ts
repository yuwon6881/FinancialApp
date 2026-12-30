import type {
  InstrumentHistory,
  InvestmentAccount,
  InvestmentActivity,
  InvestmentCashFlow,
  InvestmentInstrument,
  InvestmentPortfolio,
  InvestmentAllocationOverview,
  InvestmentHistory,
  InvestmentAllocationSleeve,
  InvestmentPlan,
  InvestmentRange,
  InvestmentTransactionType,
  MarketDataReference,
} from '../../types'
import { CACHE_KEYS, clearCachedInvestmentPages, getCachedJSON, setCachedJSON } from '../cache'
import { cachedGet, invalidateCachePrefix, invalidateRevalidationPrefix, jsonBody, request, requestVoid } from './client'

export interface InstrumentSearchResult {
  selectedInstrumentId?: string
  symbol: string
  name: string
  type: 'Stock' | 'ETF' | 'MutualFund'
  exchange?: string
  mic?: string
  country?: string
  currency: string
  availableOnBasic: boolean
  source: string
  availability?: 'Available' | 'Unavailable' | 'Unknown'
  availabilityMessage?: string
  marketDataReference?: MarketDataReference
}

export interface InvestmentSearchResponse {
  results: InstrumentSearchResult[]
  providerConfigured: boolean
  providerContacted: boolean
  message?: string
}

export interface MarketRefreshResponse {
  jobId?: string
  status: string
  updated: number
  total: number
  retryAfterSeconds?: number
  complete: boolean
  warnings: string[]
  message?: string
}

export interface CurrencyCatalogItem {
  code: string
  symbol: string
  name: string
  label: string
}

export interface PagedResult<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}

export interface InvestmentPageFilters {
  accountId?: string
  instrumentId?: string
  type?: string
  from?: string
  to?: string
  page?: number
  pageSize?: 10 | 25 | 50
}

let investmentDataRevision = 0
let portfolioRequestRevision = 0

export interface AccountMutation {
  id?: string
  name: string
  baseCurrency: string
  isArchived?: boolean
}

export interface InstrumentMutation {
  id?: string
  symbol: string
  name: string
  type: 'Stock' | 'ETF' | 'MutualFund'
  currency: string
  exchange?: string
  mic?: string
  country?: string
  providerSymbol?: string
  providerMic?: string
  marketDataReference?: MarketDataReference
  isCustom: boolean
  isArchived?: boolean
}

export interface InvestmentActivityMutation {
  id?: string
  accountId: string
  instrumentId: string
  type: InvestmentTransactionType
  tradeDate: string
  units?: number
  unitPrice?: number
  cashAmount?: number
  fees: number
  taxes: number
  /** Split only: every splitFrom units held became splitTo units. */
  splitFrom?: number
  splitTo?: number
  createdAt?: string
}

/**
 * The last saved portfolio. Holdings and allocation do not depend on the chart range, but the
 * chart does: asked for another range than the one saved, the copy comes back without a chart
 * rather than showing, say, the All-time line under a pressed 3M.
 */
export function readCachedInvestmentPortfolio(range?: InvestmentRange): InvestmentPortfolio | null {
  const saved = getCachedJSON<InvestmentPortfolio | null>(CACHE_KEYS.investmentPortfolio, null)
  // The plan is read on its own after every save, so its copy is never older than the portfolio's.
  const cached = saved && { ...saved, allocation: getCachedJSON(CACHE_KEYS.investmentAllocation, saved.allocation) }
  if (!cached || range === undefined || cached.chartRange === range) return cached
  return { ...cached, chart: [], chartRange: range, chartUnavailableOffline: true }
}

export function readCachedInvestmentAllocation(): InvestmentAllocationOverview | null {
  return getCachedJSON<InvestmentAllocationOverview | null>(
    CACHE_KEYS.investmentAllocation,
    readCachedInvestmentPortfolio()?.allocation ?? null,
  )
}

export async function fetchInvestmentPortfolio(
  range: InvestmentRange,
  signal?: AbortSignal,
): Promise<InvestmentPortfolio> {
  const dataRevision = investmentDataRevision
  const requestRevision = ++portfolioRequestRevision
  const data = await request<Omit<InvestmentPortfolio, 'activity' | 'cashFlows'>>(`/investments/portfolio?range=${range}`, {
    signal,
    errorMessage: 'Could not load investments',
  })
  const portfolio: InvestmentPortfolio = { ...data, activity: [], cashFlows: [], chartRange: range }
  if (dataRevision === investmentDataRevision && requestRevision === portfolioRequestRevision) {
    setCachedJSON(CACHE_KEYS.investmentPortfolio, portfolio)
    setCachedJSON(CACHE_KEYS.investmentAllocation, portfolio.allocation)
  }
  return portfolio
}

export function readCachedInvestmentHistory(): InvestmentHistory | null {
  return getCachedJSON<InvestmentHistory | null>(CACHE_KEYS.investmentHistory, null)
}

/** Settled month-end history. Falls back to the last saved copy when the server is unreachable. */
export function fetchInvestmentHistory(signal?: AbortSignal): Promise<InvestmentHistory> {
  const dataRevision = investmentDataRevision
  return cachedGet(CACHE_KEYS.investmentHistory, async () => {
    try {
      const result = await request<InvestmentHistory>('/investments/history', {
        errorMessage: 'Could not load investment history',
      })
      if (dataRevision === investmentDataRevision) setCachedJSON(CACHE_KEYS.investmentHistory, result)
      return result
    } catch (error) {
      const cached = readCachedInvestmentHistory()
      if (cached) return cached
      throw error
    }
  }, { signal, staleTime: 5 * 60_000 })
}

export function fetchInstrumentHistory(
  instrumentId: string,
  range: InvestmentRange,
  signal?: AbortSignal,
  accountId?: string,
): Promise<InstrumentHistory> {
  const query = new URLSearchParams({ range })
  if (accountId) query.set('accountId', accountId)
  return request(`/investments/instruments/${instrumentId}/history?${query}`, {
    signal,
    errorMessage: 'Could not load this fund’s history',
  })
}

export function searchInvestmentInstruments(query: string, signal?: AbortSignal): Promise<InvestmentSearchResponse> {
  return request(`/investments/instruments/search?q=${encodeURIComponent(query)}`, {
    signal,
    errorMessage: 'Could not search investments',
  })
}

export function fetchCurrencyCatalog(signal?: AbortSignal): Promise<CurrencyCatalogItem[]> {
  return request('/investments/currencies', { signal, errorMessage: 'Could not load currencies' })
}

const pageQuery = (filters: InvestmentPageFilters) => {
  const query = new URLSearchParams()
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== '') query.set(key, String(value))
  })
  return query.toString()
}

export function fetchInvestmentActivity(
  filters: InvestmentPageFilters,
  signal?: AbortSignal,
): Promise<PagedResult<InvestmentActivity>> {
  const query = pageQuery(filters)
  const cacheKey = `cached_investment_activity:${query}`
  const dataRevision = investmentDataRevision
  return cachedGet(cacheKey, async () => {
    try {
      const result = await request<PagedResult<InvestmentActivity>>(`/investments/transactions?${query}`, {
        errorMessage: 'Could not load investment activity',
      })
      if (dataRevision === investmentDataRevision) setCachedJSON(cacheKey, result)
      return result
    } catch (error) {
      const cached = getCachedJSON<PagedResult<InvestmentActivity> | null>(cacheKey, null)
      if (cached) return cached
      throw error
    }
  }, { signal })
}

export function fetchInvestmentCashFlows(
  filters: Omit<InvestmentPageFilters, 'instrumentId'>,
  signal?: AbortSignal,
): Promise<PagedResult<InvestmentCashFlow>> {
  const query = pageQuery(filters)
  const cacheKey = `cached_investment_cash_flows:${query}`
  const dataRevision = investmentDataRevision
  return cachedGet(cacheKey, async () => {
    try {
      const result = await request<PagedResult<InvestmentCashFlow>>(`/investments/cash-flows?${query}`, {
        errorMessage: 'Could not load cash flow activity',
      })
      if (dataRevision === investmentDataRevision) setCachedJSON(cacheKey, result)
      return result
    } catch (error) {
      const cached = getCachedJSON<PagedResult<InvestmentCashFlow> | null>(cacheKey, null)
      if (cached) return cached
      throw error
    }
  }, { signal })
}

/** Makes the next investment read ask the server, however recently the last one answered. */
export function forgetInvestmentReads(): void {
  invalidateCachePrefix('cached_investment_')
  invalidateRevalidationPrefix('/investments/')
}

function invalidateAfter<T>(work: Promise<T>): Promise<T> {
  return work.then(result => {
    investmentDataRevision += 1
    portfolioRequestRevision += 1
    forgetInvestmentReads()
    clearCachedInvestmentPages()
    return result
  })
}

export function createInvestmentAccount(value: AccountMutation): Promise<InvestmentAccount> {
  return invalidateAfter(request('/investments/accounts', {
    method: 'POST',
    ...jsonBody(value),
    errorMessage: 'Could not create account',
  }))
}

export function updateInvestmentAccount(id: string, value: AccountMutation): Promise<void> {
  return invalidateAfter(requestVoid(`/investments/accounts/${id}`, {
    method: 'PUT',
    ...jsonBody(value),
    errorMessage: 'Could not update account',
  }))
}

export function deleteInvestmentAccount(id: string): Promise<void> {
  return invalidateAfter(requestVoid(`/investments/accounts/${id}`, {
    method: 'DELETE',
    errorMessage: 'Could not delete account',
  }))
}

export function createInvestmentInstrument(value: InstrumentMutation): Promise<InvestmentInstrument> {
  return invalidateAfter(request('/investments/instruments', {
    method: 'POST',
    ...jsonBody(value),
    errorMessage: 'Could not save investment',
  }))
}

export function updateInvestmentInstrument(id: string, value: InstrumentMutation): Promise<void> {
  return invalidateAfter(requestVoid(`/investments/instruments/${id}`, {
    method: 'PUT',
    ...jsonBody(value),
    errorMessage: 'Could not update investment',
  }))
}

export function deleteInvestmentInstrument(id: string): Promise<void> {
  return invalidateAfter(requestVoid(`/investments/instruments/${id}`, {
    method: 'DELETE',
    errorMessage: 'Could not delete investment',
  }))
}

export function createInvestmentActivity(value: InvestmentActivityMutation): Promise<InvestmentActivity> {
  return invalidateAfter(request('/investments/transactions', {
    method: 'POST',
    ...jsonBody(value),
    errorMessage: 'Could not save investment activity',
  }))
}

/** What an edit is compared with on the server; the money of a movement is sent without its sign. */
const seenActivity = ({ accountId, instrumentId, type, tradeDate, units, unitPrice, cashAmount, fees, taxes, splitFrom, splitTo }: InvestmentActivity) =>
  ({ accountId, instrumentId, type, tradeDate, units, unitPrice, cashAmount, fees, taxes, splitFrom, splitTo })
const seenCashFlow = ({ accountId, currency, type, amount, date, toCurrency, toAmount }: InvestmentCashFlow) =>
  ({ accountId, currency, type, amount: Math.abs(amount), date, toCurrency, toAmount })

/**
 * `seen` is the activity as it was when this edit was made. With it the server keeps what another
 * device changed in the meantime and this edit left alone.
 */
export function updateInvestmentActivity(id: string, value: InvestmentActivityMutation, seen?: InvestmentActivity): Promise<void> {
  return invalidateAfter(requestVoid(`/investments/transactions/${id}`, {
    method: 'PUT',
    ...jsonBody(seen ? { ...value, seen: seenActivity(seen) } : value),
    errorMessage: 'Could not update investment activity',
  }))
}

export interface DeletedTransactionsSnapshot {
  transactions: InvestmentActivity[]
}

export function deleteInvestmentActivity(id: string): Promise<DeletedTransactionsSnapshot> {
  return invalidateAfter(request(`/investments/transactions/${id}`, {
    method: 'DELETE',
    errorMessage: 'Could not delete investment activity',
  }))
}

export function restoreInvestmentActivity(snapshot: DeletedTransactionsSnapshot): Promise<void> {
  return invalidateAfter(requestVoid('/investments/transactions/restore', {
    method: 'POST',
    ...jsonBody(snapshot),
    errorMessage: 'Could not restore investment activity',
  }))
}

export interface InvestmentCashFlowInput {
  id?: string
  accountId: string
  currency: string
  type: 'Deposit' | 'Withdrawal' | 'Conversion'
  amount: number
  date: string
  notes?: string
  toCurrency?: string
  toAmount?: number
  createdAt?: string
}

export function createInvestmentCashFlow(value: InvestmentCashFlowInput): Promise<{ id: string }> {
  return invalidateAfter(request('/investments/cash-flows', {
    method: 'POST',
    ...jsonBody(value),
    errorMessage: 'Could not save cash movement',
  }))
}

export function updateInvestmentCashFlow(
  id: string,
  value: InvestmentCashFlowInput,
  seen?: InvestmentCashFlow,
): Promise<InvestmentCashFlow> {
  return invalidateAfter(request(`/investments/cash-flows/${id}`, {
    method: 'PUT',
    ...jsonBody(seen ? { ...value, seen: seenCashFlow(seen) } : value),
    errorMessage: 'Could not update cash movement',
  }))
}

export function deleteInvestmentCashFlow(id: string): Promise<InvestmentCashFlow> {
  return invalidateAfter(request(`/investments/cash-flows/${id}`, {
    method: 'DELETE',
    errorMessage: 'Could not delete cash movement',
  }))
}

export function restoreInvestmentCashFlow(snapshot: InvestmentCashFlow): Promise<void> {
  return invalidateAfter(requestVoid('/investments/cash-flows/restore', {
    method: 'POST',
    ...jsonBody(snapshot),
    errorMessage: 'Could not restore cash movement',
  }))
}

export function refreshInvestmentMarketData(): Promise<MarketRefreshResponse> {
  return invalidateAfter(request('/investments/market-data/refresh', {
    method: 'POST',
    errorMessage: 'Could not update prices',
  }))
}

export function fetchInvestmentAllocation(signal?: AbortSignal): Promise<InvestmentAllocationOverview> {
  const dataRevision = investmentDataRevision
  return cachedGet(CACHE_KEYS.investmentAllocation, async () => {
    const overview = await request<InvestmentAllocationOverview>('/investments/allocation', {
      errorMessage: 'Could not load the investment plan',
    })
    if (dataRevision === investmentDataRevision) setCachedJSON(CACHE_KEYS.investmentAllocation, overview)
    return overview
  }, { signal, staleTime: 60_000 })
}

export function updateInvestmentPlan(value: Omit<InvestmentPlan, 'id' | 'updatedAt'>): Promise<InvestmentPlan> {
  return invalidateAfter(request('/investments/allocation/plan', {
    method: 'PUT',
    ...jsonBody(value),
    errorMessage: 'Could not save the investment plan',
  }))
}

export function updateInvestmentAllocationSleeve(
  instrumentId: string,
  sleeve?: InvestmentAllocationSleeve,
): Promise<void> {
  return invalidateAfter(requestVoid(`/investments/instruments/${instrumentId}/allocation-sleeve`, {
    method: 'PUT',
    ...jsonBody({ sleeve: sleeve ?? null }),
    errorMessage: 'Could not classify the investment',
  }))
}

export function updateInvestmentAllocationOrder(instrumentIds: string[]): Promise<void> {
  return invalidateAfter(requestVoid('/investments/allocation/order', {
    method: 'PUT',
    ...jsonBody({ instrumentIds }),
    errorMessage: 'Could not save the investment classification order',
  }))
}

// The backend applies its freshness gate to every refresh -- it is no longer selectable by
// the caller, because a client-controlled bypass let one user drain the shared provider
// quota. Kept as a distinct export so background callers still get their own error copy.
export function refreshInvestmentMarketDataAutomatically(): Promise<MarketRefreshResponse> {
  return invalidateAfter(request('/investments/market-data/refresh', {
    method: 'POST',
    errorMessage: 'Could not update market data',
  }))
}
