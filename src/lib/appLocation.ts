import { APP_TABS, type AppTab } from '../types'
import { hasUserActivation } from './userActivation'
import type {
  TransactionLinkFilter,
  TransactionSearchMode,
  TxTypeFilter,
  StabilityReloadFilter,
} from './transactionFilters'
import { MONTH_NAMES } from './cycle'

export type LedgerRouteRange = 'monthly' | '3month' | '6month' | 'yearly' | 'all'
type LedgerRouteTxType = TxTypeFilter

export interface LedgerRouteState {
  filters: string[]
  search: string
  searchMode: TransactionSearchMode
  startDate: string
  endDate: string
  minAmount: string
  maxAmount: string
  recurringFilter: TransactionLinkFilter
  wishlistFilter: TransactionLinkFilter
  reloadFilter: StabilityReloadFilter
  accountIds: string[]
  txType: LedgerRouteTxType
  showAllCycles: boolean
  range: LedgerRouteRange
  highlightedTxId: string | null
}

export interface AppLocationState {
  tab: AppTab
  month: string
  year: number
  ledger: LedgerRouteState
  destination: {
    recurringPaymentId: string | null
    loanId: string | null
    reportSection: string | null
    reportCategory: string | null
    accountId: string | null
    commitmentId: string | null
    rewardId: string | null
    draftId: string | null
    section: string | null
  }
}

export interface AppNavigationOptions {
  replace?: boolean
  search?: Record<string, string | number | boolean | null | undefined>
}

export const APP_CONTEXT_WILL_CHANGE_EVENT = 'financial-app:context-will-change'
export const APP_LOCATION_CHANGED_EVENT = 'financial-app:location-changed'

/**
 * Canonical addresses, grouped by the five Lumen destinations: Today, Activity, Plan, Wealth and
 * Insights. The internal tab ids predate the regrouping and are kept, so a destination is a set of
 * tabs rather than a new kind of route.
 */
const PATH_BY_TAB: Record<AppTab, string> = {
  dashboard: '/today',
  ledger: '/activity',
  drafts: '/activity/review',
  budget: '/plan/budget',
  recurring: '/plan/bills',
  wishlist: '/plan/commitments',
  accounts: '/wealth/accounts',
  investments: '/wealth/investments',
  documents: '/wealth/vault',
  reports: '/insights',
  settings: '/settings',
  forecast: '/forecast',
  stability: '/plan/stability-fund',
}

/** Loans live on the Recurring tab but have an address of their own. */
const LOANS_PATH = '/plan/loans'

/** Rewards share the Commitments view but have an address of their own. */
const REWARDS_PATH = '/plan/rewards'

/**
 * Every address the app has published before keeps resolving: push notifications (the API still
 * sends `/recurring?subscription=` and `/reports?focus=`), PWA shortcuts, installed home-screen
 * links and anything a person bookmarked.
 */
const LEGACY_TAB_BY_PATH: Record<string, AppTab> = {
  '/dashboard': 'dashboard',
  '/ledger': 'ledger',
  '/drafts': 'drafts',
  '/recurring': 'recurring',
  '/plan/goals': 'wishlist',
  '/commitments-rewards': 'wishlist',
  '/wishlist': 'wishlist',
  '/investments': 'investments',
  '/vault': 'documents',
  '/reports': 'reports',
  '/plan': 'budget',
  '/wealth': 'accounts',
}

const TAB_BY_PATH = {
  ...LEGACY_TAB_BY_PATH,
  ...Object.fromEntries(Object.entries(PATH_BY_TAB).map(([tab, path]) => [path, tab])),
  [LOANS_PATH]: 'recurring',
  [REWARDS_PATH]: 'wishlist',
} as Record<string, AppTab>

const normalizePath = (pathname: string) => (pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname)

/** True when the address names the Loans section, by path or by the older `section` query. */
export const isLoansLocation = (pathname: string, search: string) =>
  normalizePath(pathname) === LOANS_PATH || search.includes('loan') || search.includes('section=loans')

/**
 * True when the address names the Rewards section, by path or by query. Uses the same rule as
 * `navigateToAppTab`, so a link carrying both a commitment and a reward stays on Commitments in
 * the path, the Plan section row and the page alike.
 */
export const isRewardsLocation = (pathname: string, search: string) => {
  if (normalizePath(pathname) === REWARDS_PATH) return true
  const params = new URLSearchParams(search)
  return params.get('section') === 'rewards' || (params.has('reward') && !params.has('commitment'))
}

export type InsightsSection = 'overview' | 'spending' | 'trends'

/** The section each part of Insights that a link can point at lives in; the rest are on Overview. */
const INSIGHTS_SECTION_BY_FOCUS: Record<string, InsightsSection> = {
  spending: 'spending',
  'category-limits': 'spending',
  calendar: 'spending',
  growth: 'trends',
}

/** Which Insights section an address shows. A link to one part of the page wins over a named section. */
export const insightsSectionOf = (search: string): InsightsSection => {
  const params = new URLSearchParams(search)
  if (params.has('focusCategory')) return 'spending'
  const focus = params.get('focus')
  if (focus) return INSIGHTS_SECTION_BY_FOCUS[focus] ?? 'overview'
  const section = params.get('section')
  return section === 'spending' || section === 'trends' ? section : 'overview'
}

const LEDGER_PARAM_KEYS = [
  'filters',
  'q',
  'match',
  'from',
  'to',
  'min',
  'max',
  'recurring',
  'wishlist',
  'reload',
  'accounts',
  'type',
  'all',
  'range',
  'tx',
] as const

const MONTHS = new Set(MONTH_NAMES)
const RANGES = new Set<LedgerRouteRange>(['monthly', '3month', '6month', 'yearly', 'all'])
const TX_TYPES = new Set(['inflow', 'outflow', 'transfer'])
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

const parseLedgerDate = (value: string | null): string => {
  if (!value || !ISO_DATE.test(value)) return ''
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? '' : value
}

const parseLedgerAmount = (value: string | null): string => {
  const normalized = value?.trim() ?? ''
  if (!normalized) return ''
  const amount = Number(normalized)
  return Number.isFinite(amount) && amount >= 0 ? normalized : ''
}

const parseLinkFilter = (value: string | null): TransactionLinkFilter => {
  if (value === 'exclude') return 'exclude'
  // `1` is the URL format used before this became a three-state filter.
  if (value === 'only' || value === '1') return 'only'
  return 'all'
}

const RELOAD_FILTERS = new Set<StabilityReloadFilter>([
  'put-back', 'needs-put-back', 'outstanding', 'partly-repaid', 'complete', 'not-required',
])

const parseReloadFilter = (value: string | null): StabilityReloadFilter => {
  if (value === 'put-back' || value === 'required' || value === '1') return 'put-back'
  if (value && RELOAD_FILTERS.has(value as StabilityReloadFilter)) return value as StabilityReloadFilter
  return 'all'
}

const parseLedgerTxType = (value: string | null): string | null => {
  if (!value) return null
  const list = value.split(',').map(s => s.trim().toLowerCase()).filter(s => TX_TYPES.has(s))
  const unique = Array.from(new Set(list))
  if (unique.length === 0 || unique.length === 3) return null
  return unique.join(',')
}

const emptyLedgerRouteState = (): LedgerRouteState => ({
  filters: [],
  search: '',
  searchMode: 'contains',
  startDate: '',
  endDate: '',
  minAmount: '',
  maxAmount: '',
  recurringFilter: 'all',
  wishlistFilter: 'all',
  reloadFilter: 'all',
  accountIds: [],
  txType: null,
  showAllCycles: false,
  range: 'monthly',
  highlightedTxId: null,
})

const LEGACY_BUDGET_SECTIONS = new Set(['categories', 'model', 'rules', 'financial-model'])

const parseTab = (pathname: string, params: URLSearchParams): AppTab => {
  const pathTab = TAB_BY_PATH[normalizePath(pathname)]
  if (pathTab === 'settings') {
    // Accounts, Categories & Limits and the financial model used to be sections of Settings. They
    // are destinations of their own now, and the old section links land on them.
    const section = params.get('section')
    if (section === 'accounts' || params.has('account')) return 'accounts'
    if (section && LEGACY_BUDGET_SECTIONS.has(section)) return 'budget'
  }
  if (pathTab) return pathTab
  const legacyView = params.get('view')
  return APP_TABS.includes(legacyView as AppTab) ? (legacyView as AppTab) : 'dashboard'
}

export const readAppLocation = (): AppLocationState => {
  if (typeof window === 'undefined') {
    return {
      tab: 'dashboard', month: '', year: 0, ledger: emptyLedgerRouteState(),
      destination: {
        recurringPaymentId: null, loanId: null, reportSection: null, reportCategory: null,
        accountId: null, commitmentId: null, rewardId: null, draftId: null, section: null,
      },
    }
  }

  const params = new URLSearchParams(window.location.search)
  const rawMonth = params.get('month') || ''
  const rawYear = Number(params.get('year') || 0)
  const rawRange = params.get('range') as LedgerRouteRange | null
  const range = params.get('all') === '1' && (!rawRange || rawRange === 'monthly') ? 'all' : rawRange

  return {
    tab: parseTab(window.location.pathname, params),
    month: MONTHS.has(rawMonth) ? rawMonth : '',
    year: Number.isInteger(rawYear) && rawYear >= 1900 && rawYear <= 2200 ? rawYear : 0,
    ledger: {
      filters: (params.get('filters') || '').split(',').map(value => value.trim()).filter(Boolean),
      search: params.get('q') || '',
      searchMode: parseLedgerSearchMode(params.get('match')),
      startDate: parseLedgerDate(params.get('from')),
      endDate: parseLedgerDate(params.get('to')),
      minAmount: parseLedgerAmount(params.get('min')),
      maxAmount: parseLedgerAmount(params.get('max')),
      recurringFilter: parseLinkFilter(params.get('recurring')),
      wishlistFilter: parseLinkFilter(params.get('wishlist')),
      reloadFilter: parseReloadFilter(params.get('reload')),
      accountIds: Array.from(new Set((params.get('accounts') || '').split(',').map(value => value.trim()).filter(Boolean))),
      txType: parseLedgerTxType(params.get('type')),
      showAllCycles: params.get('all') === '1',
      range: range && RANGES.has(range) ? range : 'monthly',
      highlightedTxId: params.get('tx'),
    },
    destination: {
      recurringPaymentId: params.get('subscription'),
      loanId: params.get('loan'),
      reportSection: params.get('focus'),
      reportCategory: params.get('focusCategory'),
      accountId: params.get('account'),
      commitmentId: params.get('commitment'),
      rewardId: params.get('reward'),
      draftId: params.get('draft'),
      section: params.get('section')
        ?? (normalizePath(window.location.pathname) === LOANS_PATH
          ? 'loans'
          : normalizePath(window.location.pathname) === REWARDS_PATH
            ? 'rewards'
            : null),
    },
  }
}

const applySearchUpdates = (
  params: URLSearchParams,
  updates: Record<string, string | number | boolean | null | undefined>,
) => {
  Object.entries(updates).forEach(([key, value]) => {
    if (value === null || value === undefined || value === '' || value === false) {
      params.delete(key)
    } else {
      params.set(key, value === true ? '1' : String(value))
    }
  })
}

const writeUrl = (pathname: string, params: URLSearchParams, replace: boolean) => {
  if (typeof window === 'undefined') return
  params.delete('view')
  const query = params.toString()
  const nextUrl = `${pathname}${query ? `?${query}` : ''}`
  const currentUrl = `${window.location.pathname}${window.location.search}`
  if (nextUrl === currentUrl) return
  const currentParams = new URLSearchParams(window.location.search)
  // Start-up writes the cycle into an address that had none. That names the page already on screen,
  // so whatever was opened in the meantime stays open.
  const contextWillChange = pathname !== window.location.pathname
    || ['month', 'year'].some(key => currentParams.has(key) && params.get(key) !== currentParams.get(key))

  if (contextWillChange) {
    window.dispatchEvent(new Event(APP_CONTEXT_WILL_CHANGE_EVENT))
  }

  // An open modal leaves a sentinel on the history stack so browser Back can
  // dismiss it. App navigation must consume that sentinel instead of pushing
  // a route above it, or revisiting Back/Forward can resurrect the old sheet.
  // That holds on the same page too: search opening a row of the Ledger it was
  // opened over left its sentinel below, and Back then did nothing once.
  const replaceModalEntry = Boolean(window.history.state?.modalId)
  const useReplace = replace || replaceModalEntry || !hasUserActivation()
  window.history[useReplace ? 'replaceState' : 'pushState']({}, '', nextUrl)
  window.dispatchEvent(new Event(APP_LOCATION_CHANGED_EVENT))
}

export const navigateToAppTab = (tab: AppTab, options: AppNavigationOptions = {}) => {
  if (typeof window === 'undefined') return
  const params = new URLSearchParams(window.location.search)
  if (tab !== 'ledger') LEDGER_PARAM_KEYS.forEach(key => params.delete(key))
  if (tab !== 'recurring') {
    params.delete('subscription')
    params.delete('loan')
  }
  // `focus` scrolls Reports to one section and `focusCategory` can target a card inside it.
  // Deliberately not named `section`, which Settings already owns for its own deep links.
  if (tab !== 'reports') {
    params.delete('focus')
    params.delete('focusCategory')
  }
  if (tab !== 'settings' && tab !== 'accounts') params.delete('account')
  if (tab !== 'wishlist') {
    params.delete('commitment')
    params.delete('reward')
  }
  if (tab !== 'drafts') params.delete('draft')
  if (tab !== 'investments') {
    params.delete('holding')
    params.delete('brokerage')
  }
  if (tab !== 'documents') {
    params.delete('document')
    params.delete('documentYear')
  }
  if (tab === 'ledger' && options.search) {
    LEDGER_PARAM_KEYS.forEach(key => params.delete(key))
  }
  if (!options.search || options.search.section === undefined) {
    params.delete('section')
  }
  if (options.search) applySearchUpdates(params, options.search)
  let path = PATH_BY_TAB[tab]
  if (tab === 'recurring') {
    // The Loans section and a single loan both live at /plan/loans; a bill lives at /plan/bills.
    const toLoans = params.get('section') === 'loans' || (params.has('loan') && !params.has('subscription'))
    if (toLoans) path = LOANS_PATH
    if (params.get('section') === 'loans' || params.get('section') === 'recurring') params.delete('section')
  }
  if (tab === 'wishlist') {
    // Rewards and a single reward live at /plan/rewards; Commitments live at /plan/commitments.
    const toRewards = params.get('section') === 'rewards' || (params.has('reward') && !params.has('commitment'))
    if (toRewards) path = REWARDS_PATH
    if (params.get('section') === 'rewards' || params.get('section') === 'commitments') params.delete('section')
  }
  writeUrl(path, params, options.replace === true)
}

/** The canonical path a tab is published at. */
export const updateAppSearch = (
  updates: Record<string, string | number | boolean | null | undefined>,
  options: { replace?: boolean } = { replace: true },
) => {
  if (typeof window === 'undefined') return
  const params = new URLSearchParams(window.location.search)
  applySearchUpdates(params, updates)
  writeUrl(window.location.pathname, params, options.replace !== false)
}

/** Ends a link's highlight but stays on the section it opened, so Back and reload return there. */
export const clearInsightsFocus = () => {
  const { search } = window.location
  if (!search.includes('focus')) return
  const section = insightsSectionOf(search)
  updateAppSearch({ focus: null, focusCategory: null, section: section === 'overview' ? null : section })
}

function parseLedgerSearchMode(mode: string | null): TransactionSearchMode {
  if (mode === 'terms' || mode === 'terms-text') return mode
  return mode === 'exact' || mode === 'whole-word' ? 'exact' : 'contains'
}

export const ledgerRouteSearch = (state: Partial<LedgerRouteState>) => {
  const formatTxType = (value: string | string[] | null | undefined): string | null => {
    if (!value) return null
    const list = Array.isArray(value) ? value : value.split(',')
    const valid = list.map(s => s.trim().toLowerCase()).filter(s => TX_TYPES.has(s))
    const unique = Array.from(new Set(valid))
    if (unique.length === 0 || unique.length === 3) return null
    return unique.join(',')
  }

  return {
    filters: state.filters?.join(',') || null,
    q: state.search || null,
    match: state.searchMode && state.searchMode !== 'contains' ? state.searchMode : null,
    from: state.startDate || null,
    to: state.endDate || null,
    min: state.minAmount || null,
    max: state.maxAmount || null,
    recurring: state.recurringFilter && state.recurringFilter !== 'all' ? state.recurringFilter : null,
    wishlist: state.wishlistFilter && state.wishlistFilter !== 'all' ? state.wishlistFilter : null,
    reload: state.reloadFilter && state.reloadFilter !== 'all' ? state.reloadFilter : null,
    accounts: state.accountIds?.length ? Array.from(new Set(state.accountIds)).sort().join(',') : null,
    type: formatTxType(state.txType),
    all: state.showAllCycles || null,
    range: state.range && state.range !== 'monthly' ? state.range : null,
    tx: state.highlightedTxId || null,
  }
}

/**
 * Rewrites a legacy or root address to the canonical one for the tab it resolves to, keeping its
 * query. `/recurring?subscription=…` becomes `/plan/bills?subscription=…`, `/settings?section=
 * accounts` becomes `/wealth/accounts`, and `/` becomes `/today`.
 */
export const canonicalizeAppLocation = () => {
  if (typeof window === 'undefined') return
  const params = new URLSearchParams(window.location.search)
  const tab = parseTab(window.location.pathname, params)
  const path = normalizePath(window.location.pathname)
  // The automation-only primitive specimen is not a destination; rewriting it would hide it.
  if (path === '/ui-specimen') return
  const isCanonical = path === PATH_BY_TAB[tab]
    || (tab === 'recurring' && path === LOANS_PATH)
    || (tab === 'wishlist' && path === REWARDS_PATH)
  if (isCanonical && !params.has('view')) return
  // Keep the section (Budget opens on Categories when it came from the old Categories link), except
  // the old `section=accounts`, which the Accounts destination no longer needs.
  navigateToAppTab(tab, {
    replace: true,
    search: { section: tab === 'accounts' ? null : params.get('section') },
  })
}
