import type { AutocompleteSuggestion, Transaction } from '../../types'
import type { TransactionSort } from '../transactionOrdering'
import type { StabilityReloadFilter, TransactionLinkFilter, TransactionSearchMode } from '../transactionFilters'
import type { WirePagedTransactionResult, WireTransaction } from '../apiTypes'
import { getCurrentCycleYearAndMonth, MONTH_NAMES } from '../cycle'
import { deobfuscateTransaction, obfuscateAmount } from './amounts'
import { apiFetch, cachedGet, invalidateAfterLedgerWrite, jsonBody, request, requestVoid, throwApiError } from './client'

const CLOSED_CYCLE_STALE_TIME = 24 * 60 * 60 * 1000

function isClosedCycle(month?: string, year?: number): boolean {
  if (!month || !year) return false
  const monthIndex = MONTH_NAMES.indexOf(month)
  if (monthIndex === -1) return false
  // Until the settings arrive the cycle may start on any day, including the last day.
  // Only use the long cache for a cycle that is closed for every supported start day.
  const current = getCurrentCycleYearAndMonth(31)
  return year * 12 + monthIndex + 1 < current.year * 12 + current.monthIndex
}

export async function fetchAutocompleteSuggestions(signal?: AbortSignal): Promise<AutocompleteSuggestion[]> {
  return request<AutocompleteSuggestion[]>('/transactions/autocomplete', {
    signal,
    errorMessage: 'Failed to fetch autocomplete suggestions',
  })
}

export function fetchTransactions(month?: string, year?: number, all?: boolean, signal?: AbortSignal): Promise<Transaction[]> {
  const cacheKey = all ? 'transactions:all' : `transactions:${month || ''}:${year || ''}`
  const params = new URLSearchParams()
  if (all) params.append('all', 'true')
  else {
    if (month) params.append('month', month)
    if (year) params.append('year', year.toString())
  }
  const query = params.size ? `?${params}` : ''

  return cachedGet(cacheKey, async () => {
    // No signal here: the fetch is shared between callers via the cache (see cachedGet).
    const data = await request<WireTransaction[] | null>(`/transactions${query}`, {
      errorMessage: 'Failed to fetch transactions',
    })
    return (data || []).map(deobfuscateTransaction)
  }, {
    signal,
    staleTime: !all && isClosedCycle(month, year) ? CLOSED_CYCLE_STALE_TIME : undefined,
  })
}

export async function fetchTransactionById(id: string, signal?: AbortSignal): Promise<Transaction> {
  const data = await request<WireTransaction>(`/transactions/${encodeURIComponent(id)}`, {
    signal,
    errorMessage: 'Failed to fetch transaction',
  })
  return deobfuscateTransaction(data)
}

export interface TransactionQuery {
  search?: string
  searchMode?: TransactionSearchMode
  ledgerCategories?: string[]
  categories?: string[]
  txType?: string | string[] | null
  startDate?: string
  endDate?: string
  minAmount?: number
  maxAmount?: number
  recurringFilter?: TransactionLinkFilter
  wishlistFilter?: TransactionLinkFilter
  reloadFilter?: StabilityReloadFilter
  accountIds?: string[]
  sort?: TransactionSort
}

function appendTransactionQuery(params: URLSearchParams, query: TransactionQuery): void {
  const search = query.search?.trim()
  if (search) params.append('search', search)
  if (search && query.searchMode && query.searchMode !== 'contains') params.append('searchMode', query.searchMode)
  if (query.ledgerCategories?.length) params.append('ledgerCategory', query.ledgerCategories.join(','))
  if (query.categories?.length) params.append('category', query.categories.join(','))
  if (query.txType) {
    const formatted = Array.isArray(query.txType) ? query.txType.join(',') : query.txType
    if (formatted) params.append('txType', formatted)
  }
  if (query.startDate) params.append('startDate', query.startDate)
  if (query.endDate) params.append('endDate', query.endDate)
  if (query.minAmount !== undefined) params.append('minAmount', query.minAmount.toString())
  if (query.maxAmount !== undefined) params.append('maxAmount', query.maxAmount.toString())
  if (query.recurringFilter && query.recurringFilter !== 'all') {
    params.append('recurringFilter', query.recurringFilter)
  }
  if (query.wishlistFilter && query.wishlistFilter !== 'all') {
    params.append('wishlistFilter', query.wishlistFilter)
  }
  if (query.reloadFilter && query.reloadFilter !== 'all') {
    params.append('reloadFilter', query.reloadFilter)
  }
  if (query.accountIds?.length) params.append('accountId', query.accountIds.join(','))
  if (query.sort) params.append('sort', query.sort)
}

export async function exportTransactionsCsv(params: TransactionQuery): Promise<{ blob: Blob; filename: string }> {
  const query = new URLSearchParams({ all: 'true' })
  appendTransactionQuery(query, params)
  // Pass a relative API path to apiFetch rather than `new URL(...)`: in production web the
  // same-origin proxy sets API_BASE_URL to `/api`, which fails `new URL()` without a base.
  const response = await apiFetch(`/transactions/export?${query}`)
  if (!response.ok) await throwApiError(response, 'Failed to export transactions')
  const blob = await response.blob()
  const match = /filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i.exec(response.headers.get('content-disposition') || '')
  const filename = match?.[1]
    ? decodeURIComponent(match[1])
    : match?.[2] || `financial_ledger_${new Date().toLocaleDateString('en-CA')}.csv`
  return { blob, filename }
}

export interface PagedTransactionResult {
  items: Transaction[]
  total: number
  page: number
  pageSize: number
}

export async function fetchPagedTransactions(params: TransactionQuery & { page: number; pageSize: number; signal?: AbortSignal }): Promise<PagedTransactionResult> {
  const query = new URLSearchParams({
    all: 'true',
    page: params.page.toString(),
    pageSize: params.pageSize.toString(),
  })
  appendTransactionQuery(query, params)
  const data = await request<WirePagedTransactionResult>(`/transactions?${query}`, {
    signal: params.signal,
    errorMessage: 'Failed to fetch paged transactions',
  })
  return {
    items: (data.items || []).map(deobfuscateTransaction),
    total: data.total ?? 0,
    page: data.page ?? 1,
    pageSize: data.pageSize ?? params.pageSize,
  }
}

const withWireAmounts = <T extends Pick<Transaction, 'amount' | 'stabilityRecoveryTopUpAmount'>>(transaction: T) => ({
  ...transaction,
  amount: obfuscateAmount(transaction.amount),
  stabilityRecoveryTopUpAmount: transaction.stabilityRecoveryTopUpAmount == null
    ? transaction.stabilityRecoveryTopUpAmount
    : obfuscateAmount(transaction.stabilityRecoveryTopUpAmount),
})

export async function addTransaction(transaction: Omit<Transaction, 'id'> & { id?: string }): Promise<Transaction> {
  const data = await request<WireTransaction>('/transactions', {
    method: 'POST',
    ...jsonBody(withWireAmounts(transaction)),
    errorMessage: 'Failed to add transaction',
  })
  invalidateAfterLedgerWrite()
  return deobfuscateTransaction(data)
}

/** Answers with the row as the server held it, or nothing when it was already gone. */
export async function deleteTransaction(id: string): Promise<Transaction | undefined> {
  const deleted = await request<WireTransaction | undefined>(`/transactions/${id}`, {
    method: 'DELETE',
    errorMessage: 'Failed to delete transaction',
  })
  invalidateAfterLedgerWrite()
  return deleted ? deobfuscateTransaction(deleted) : undefined
}

/** The part of an entry an edit can change, as this device last had it. */
const asSeen = ({
  date, description, category, ledgerCategory, amount, accountId, counterAccountId,
  stabilityRecoveryTopUpAmount, stabilityReloadIntent, stabilityRepaymentCycles, postsNextStatement,
}: Transaction) => withWireAmounts({
  date, description, category, ledgerCategory, amount, accountId, counterAccountId,
  stabilityRecoveryTopUpAmount, stabilityReloadIntent, stabilityRepaymentCycles, postsNextStatement,
})

/**
 * `seen` is the entry as it was when this edit was made. With it the server keeps what another
 * device changed in the meantime and this edit left alone.
 */
export async function updateTransaction(id: string, transaction: Omit<Transaction, 'id'>, seen?: Transaction): Promise<void> {
  await requestVoid(`/transactions/${id}`, {
    method: 'PUT',
    // A copy kept by an older version of the app can lack what the server asks of an entry.
    ...jsonBody({ ...withWireAmounts(transaction), ...(seen?.date && seen.category && seen.ledgerCategory ? { seen: asSeen(seen) } : {}) }),
    errorMessage: 'Failed to update transaction',
  })
  invalidateAfterLedgerWrite()
}
