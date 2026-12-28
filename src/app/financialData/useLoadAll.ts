import { useCallback, useRef } from 'react'
import * as api from '../../lib/api'
import type {
  AutocompleteSuggestion,
  DashboardData,
  LedgerAccount,
  Loan,
  RecurringPayment,
  SavingsGoal,
  Transaction,
  TransactionCategory,
  WishlistItem,
} from '../../types'
import { CACHE_KEYS, setCachedCycleSnapshot, setCachedJSON } from '../../lib/cache'
import { getErrorName, isAuthError, isLockError, JUST_LOGGED_IN_WINDOW_MS } from '../../lib/errors'
import type { QueuedOp } from '../../lib/outbox'
import { reconcileFinancialSetting } from '../../lib/outboxSettingProjection'
import { fetchBootstrapPayload } from './bootstrap'
import { REFRESH_SLICES, type RefreshSlice } from '../../lib/refreshSlices'
import {
  interruptedSlices, noteBootstrap, noteBootstrapStarted, noteRefresh, sharedFreshness,
} from '../../lib/financialFreshness'
import { MONTH_NAMES } from '../../lib/cycle'

interface LoadAllDependencies {
  token: string | null
  getActiveOps: () => QueuedOp[]
  getFailedOps: () => QueuedOp[]
  handleLogout: () => Promise<void>
  markSessionLocked: () => void
  markSensitivePreferenceUnavailable: () => void
  resolveHideSensitive: (value: boolean) => void
  setDarkMode: (value: boolean | null) => void
  isFinancialDataMountedRef: React.MutableRefObject<boolean>
  isServerAwakeRef: React.MutableRefObject<boolean>
  lastUnlockedTimeRef: React.MutableRefObject<number>
  loadAllAbortRef: React.MutableRefObject<AbortController | null>
  loadAllSeqRef: React.MutableRefObject<number>
  unconfirmedSettingWritesRef: React.MutableRefObject<Map<string, unknown>>
  setDashboardData: React.Dispatch<React.SetStateAction<DashboardData | null>>
  setTransactions: React.Dispatch<React.SetStateAction<Transaction[]>>
  setRecurringPayments: React.Dispatch<React.SetStateAction<RecurringPayment[]>>
  setCategoriesList: React.Dispatch<React.SetStateAction<TransactionCategory[]>>
  setWishlist: React.Dispatch<React.SetStateAction<WishlistItem[]>>
  setSavingsGoals: React.Dispatch<React.SetStateAction<SavingsGoal[]>>
  setLoans: (loans: Loan[]) => void
  setAccounts: React.Dispatch<React.SetStateAction<LedgerAccount[]>>
  setWalletBalance: React.Dispatch<React.SetStateAction<number | null>>
  setAutocompleteSuggestions: React.Dispatch<React.SetStateAction<AutocompleteSuggestion[]>>
  setLoading: React.Dispatch<React.SetStateAction<boolean>>
  setIsBackgroundSyncing: (value: boolean) => void
  setError: React.Dispatch<React.SetStateAction<string | null>>
  setSelectedMonth: (month: string) => void
  setSelectedYear: (year: number) => void
  setAiConfigured?: (value: boolean) => void
}

/**
 * The one path that fills the whole shell from the server: bootstrap on sign-in and every later
 * refresh. Concurrent background refreshes of the same cycle share a single request, and a stale
 * response is dropped rather than allowed to overwrite newer state or a queued preference.
 */
export function useLoadAll(deps: LoadAllDependencies) {
  const {
    token,
    getActiveOps,
    getFailedOps,
    handleLogout,
    markSessionLocked,
    markSensitivePreferenceUnavailable,
    resolveHideSensitive,
    setDarkMode,
    isFinancialDataMountedRef,
    isServerAwakeRef,
    lastUnlockedTimeRef,
    loadAllAbortRef,
    loadAllSeqRef,
    unconfirmedSettingWritesRef,
    setDashboardData,
    setTransactions,
    setRecurringPayments,
    setCategoriesList,
    setWishlist,
    setSavingsGoals,
    setLoans,
    setAccounts,
    setWalletBalance,
    setAutocompleteSuggestions,
    setLoading,
    setIsBackgroundSyncing,
    setError,
    setSelectedMonth,
    setSelectedYear,
    setAiConfigured,
  } = deps

  const loadAllInner = useCallback(async (
    month?: string,
    year?: number,
    isBackground = false,
    rethrowOnError = false,
    shouldCommit?: () => boolean,
    refreshSlices?: readonly RefreshSlice[],
  ) => {
    if (!token || !isFinancialDataMountedRef.current) return
    const requestSeq = ++loadAllSeqRef.current
    const isStale = () => !isFinancialDataMountedRef.current || requestSeq !== loadAllSeqRef.current
    // A preference can finish syncing while this request is in flight. Preserve
    // the request-start snapshot so an older bootstrap response cannot overwrite
    // that user choice after the outbox removes its completed operation.
    const activeOpsAtRequestStart = getActiveOps()
    loadAllAbortRef.current?.abort()
    const ac = new AbortController()
    loadAllAbortRef.current = ac
    if (!isBackground) {
      setLoading(true)
    } else {
      setIsBackgroundSyncing(true)
    }
    try {
      // With something to compare against, `refreshSlices` are the parts that have to come back and
      // the server adds whatever else moved. One request then covers this device's save as well as
      // any other device's, and an empty list asks only whether anything is new.
      const since = month && year !== undefined ? sharedFreshness() : undefined
      if (refreshSlices && (refreshSlices.length > 0 || since)) {
        const force = [...new Set([...refreshSlices, ...(since ? interruptedSlices() : [])])]
        const partial = since
          ? await api.fetchBootstrapRefresh(REFRESH_SLICES, month, year, ac.signal, { since, force })
          : await api.fetchBootstrapRefresh(refreshSlices, month, year, ac.signal)
        const expected = partial.changed ? [...new Set([...force, ...partial.changed])] : since ? REFRESH_SLICES : force
        if (isStale() || shouldCommit?.() === false) {
          if (rethrowOnError) throw new DOMException('Superseded refresh', 'AbortError')
          return
        }

        // The period is part of the response envelope, so reject a malformed or out-of-order
        // answer before any slice reaches React state. An explicit period must round-trip exactly;
        // an omitted period may resolve to the server's current selected cycle.
        if (!MONTH_NAMES.includes(partial.month) || !Number.isInteger(partial.year) || partial.year <= 0
          || (month !== undefined && partial.month !== month)
          || (year !== undefined && partial.year !== year)) {
          throw new Error('Partial refresh returned an invalid or stale period')
        }

        const hasCore = partial.dashboard !== undefined
          && partial.insights !== undefined
          && partial.transactions !== undefined
          && partial.walletBalance !== undefined
          && partial.accounts !== undefined
          && partial.autocomplete !== undefined
        if (expected.includes('core') && !hasCore) {
          throw new Error('Partial core refresh response was incomplete')
        }
        const missingSlice = expected.find(slice => {
          if (slice === 'core' || slice === 'investments' || slice === 'documents') return false
          if (slice === 'recurring') return partial.recurringPayments === undefined
          if (slice === 'categories') return partial.categories === undefined
          if (slice === 'wishlist') return partial.wishlist === undefined
          if (slice === 'savingsGoals') return partial.savingsGoals === undefined
          return slice === 'loans' && partial.loans === undefined
        })
        if (missingSlice) {
          throw new Error(`Partial ${missingSlice} refresh response was incomplete`)
        }
        // Validate every requested payload before touching React state, refs, or offline
        // caches. A malformed investment/document response must fall back atomically rather
        // than leaving the core slice newer than the other stores.
        const investmentAllocation = expected.includes('investments')
          ? partial.investments?.allocation
          : undefined
        if (expected.includes('investments') && !investmentAllocation) {
          throw new Error('Partial investments refresh response was incomplete')
        }
        const documentOverview = expected.includes('documents')
          ? partial.documents
          : undefined
        if (expected.includes('documents') && !documentOverview) {
          throw new Error('Partial documents refresh response was incomplete')
        }
        // Keep the document API lazy, but resolve its module before the first state mutation so
        // an import/preload failure has the same all-or-nothing behavior as a malformed payload.
        const primeDocumentOverview = expected.includes('documents')
          ? (await import('../../lib/api/documents')).primeDocumentOverview
          : undefined
        if (hasCore) {
          // `hasCore` validates this group atomically above. TypeScript cannot carry the
          // relationship from that boolean into each optional response member.
          const dbData = partial.dashboard!
          const insights = partial.insights!
          const failedOps = getFailedOps()
          const failedOpIds = new Set(failedOps.map(op => op.id))
          const requestSettingOps = activeOpsAtRequestStart.filter(op => !failedOpIds.has(op.id))
          const effectiveSetting = reconcileFinancialSetting(dbData.setting,
            [...requestSettingOps, ...getActiveOps()], failedOps, unconfirmedSettingWritesRef.current)
          const mergedDashboard: DashboardData = {
            ...dbData,
            setting: effectiveSetting,
            categoryLimitAverages: insights.categoryLimitAverages,
            last3CategoryBreakdown: insights.last3CategoryBreakdown,
            last6CategoryBreakdown: insights.last6CategoryBreakdown,
            yearlyCategoryBreakdown: insights.yearlyCategoryBreakdown,
            availableYears: insights.availableYears,
            stats: {
              ...dbData.stats,
              pastThreeMonthsRewardsAverage: insights.pastThreeMonthsRewardsAverage,
              hasRewardsHistory: insights.hasRewardsHistory,
            },
          }
          const txs = partial.transactions!
          setWalletBalance(partial.walletBalance!)
          setDashboardData(mergedDashboard)
          setTransactions(txs)
          setAccounts(partial.accounts!)
          setAutocompleteSuggestions(partial.autocomplete!)
          setSelectedMonth(effectiveSetting.selectedMonth)
          setSelectedYear(effectiveSetting.selectedYear)
          setCachedJSON(CACHE_KEYS.walletBalance, partial.walletBalance!)
          setCachedJSON(CACHE_KEYS.dashboardData, mergedDashboard)
          setCachedJSON(CACHE_KEYS.transactions, txs)
          setCachedJSON(CACHE_KEYS.accounts, partial.accounts!)
          window.setTimeout(() => {
            if (!isStale()) {
              setCachedCycleSnapshot(effectiveSetting.selectedMonth, effectiveSetting.selectedYear, mergedDashboard, txs)
            }
          }, 0)

          setDarkMode(effectiveSetting.darkMode ?? null)
          resolveHideSensitive(effectiveSetting.hideSensitive ?? true)
        }
        if (partial.recurringPayments !== undefined) {
          setRecurringPayments(partial.recurringPayments)
          setCachedJSON(CACHE_KEYS.recurringPayments, partial.recurringPayments)
        }
        if (partial.categories !== undefined) {
          setCategoriesList(partial.categories)
          setCachedJSON(CACHE_KEYS.categories, partial.categories)
        }
        if (partial.wishlist !== undefined) {
          setWishlist(partial.wishlist)
          setCachedJSON(CACHE_KEYS.wishlist, partial.wishlist)
        }
        if (partial.savingsGoals !== undefined) {
          setSavingsGoals(partial.savingsGoals)
          setCachedJSON(CACHE_KEYS.savingsGoals, partial.savingsGoals)
        }
        if (partial.loans !== undefined) {
          setLoans(partial.loans)
        }
        if (expected.includes('investments')) {
          setCachedJSON(CACHE_KEYS.investmentAllocation, investmentAllocation!)
        }
        if (expected.includes('documents')) {
          primeDocumentOverview!(documentOverview!)
        }

        const coordinatorWork: Promise<void>[] = []
        if (partial.investments !== undefined) {
          const acknowledgements: Promise<void>[] = []
          window.dispatchEvent(new CustomEvent('investment-sync', {
            detail: {
              allocation: partial.investments.allocation,
              acknowledge: (work: Promise<void>) => { acknowledgements.push(work) },
            },
          }))
          coordinatorWork.push(...acknowledgements)
        }
        if (partial.documents !== undefined) {
          const acknowledgements: Promise<void>[] = []
          window.dispatchEvent(new CustomEvent('documents-sync', {
            detail: {
              overview: partial.documents,
              acknowledge: (work: Promise<void>) => { acknowledgements.push(work) },
            },
          }))
          coordinatorWork.push(...acknowledgements)
        }
        await Promise.all(coordinatorWork)
        // A newer load may have finished while the views above were reconciling.
        if (!isStale()) noteRefresh(partial.freshness, expected, partial.changed)
        setError(null)
        isServerAwakeRef.current = true
        return true
      }

      // One request for the whole payload (see api/bootstrap.ts). The fan-out below is the
      // fallback for a server that predates /api/bootstrap — a deployed PWA can outlive the
      // API version it shipped against, and an install that only ever gets a 404 here would
      // otherwise be permanently unable to load.
      noteBootstrapStarted()
      const bootstrapped = await fetchBootstrapPayload(month, year, ac.signal)

      const [dbData, txs, recs, cats, wishes, autoSuggests, wallet, insights, goals, bootAccounts, bootAiConfigured, freshness] = bootstrapped ?? await (async () => {
        const dashboardPromise = api.fetchDashboard(month, year, ac.signal)
        const transactionsPromise = (month && year !== undefined)
          ? api.fetchTransactions(month, year, undefined, ac.signal)
          : dashboardPromise.then(d => api.fetchTransactions(d.setting.selectedMonth, d.setting.selectedYear, undefined, ac.signal))
        const insightsPromise = (month && year !== undefined)
          ? api.fetchDashboardInsights(month, year, ac.signal)
          : dashboardPromise.then(d => api.fetchDashboardInsights(d.setting.selectedMonth, d.setting.selectedYear, ac.signal))

        return Promise.all([
          dashboardPromise,
          transactionsPromise,
          api.fetchRecurringPayments(ac.signal),
          api.fetchCategories(ac.signal),
          api.fetchWishlist(ac.signal).catch((wishlistError: unknown) => {
            if (getErrorName(wishlistError) === 'AbortError' || rethrowOnError) throw wishlistError
            console.warn('Could not refresh wishlist; keeping the last known local copy.', wishlistError)
            return null
          }),
          api.fetchAutocompleteSuggestions(ac.signal).catch(() => []),
          api.fetchWalletBalance(ac.signal).catch(() => null),
          insightsPromise,
          // Dynamic import keeps the savings-goal API module out of the eager bundle; this fan-out
          // is only the fallback path for a server without /api/bootstrap.
          import('../../lib/api/savingsGoals').then(m => m.fetchSavingsGoals(ac.signal)).catch((goalsError: unknown) => {
            if (getErrorName(goalsError) === 'AbortError' || rethrowOnError) throw goalsError
            console.warn('Could not refresh savings goals; keeping the last known local copy.', goalsError)
            return null
          }),
          import('../../lib/api/accounts').then(m => m.fetchLedgerAccounts(ac.signal)).catch((accountsError: unknown) => {
            if (getErrorName(accountsError) === 'AbortError' || rethrowOnError) throw accountsError
            console.warn('Could not refresh ledger accounts; keeping the last known local copy.', accountsError)
            return null
          }),
          true,
          undefined,
        ] as const)
      })()

      if (isStale() || shouldCommit?.() === false) {
        if (rethrowOnError) throw new DOMException('Superseded refresh', 'AbortError')
        return
      }
      setAiConfigured?.(bootAiConfigured)
      if (wallet !== null) {
        setWalletBalance(wallet)
        setCachedJSON(CACHE_KEYS.walletBalance, wallet)
      }
      // Read directly from the outbox refs at commit time. React's activeOps state
      // can still be one render behind when a user changes a preference while this
      // request is in flight.
      const failedOps = getFailedOps()
      const failedOpIds = new Set(failedOps.map(op => op.id))
      const requestSettingOps = activeOpsAtRequestStart.filter(op => !failedOpIds.has(op.id))
      const effectiveSetting = reconcileFinancialSetting(dbData.setting,
        [...requestSettingOps, ...getActiveOps()], failedOps, unconfirmedSettingWritesRef.current)
      const effectiveHideSensitive = effectiveSetting.hideSensitive ?? true
      const mergedDashboard: DashboardData = {
        ...dbData,
        setting: effectiveSetting,
        categoryLimitAverages: insights.categoryLimitAverages,
        last3CategoryBreakdown: insights.last3CategoryBreakdown,
        last6CategoryBreakdown: insights.last6CategoryBreakdown,
        yearlyCategoryBreakdown: insights.yearlyCategoryBreakdown,
        availableYears: insights.availableYears,
        stats: {
          ...dbData.stats,
          pastThreeMonthsRewardsAverage: insights.pastThreeMonthsRewardsAverage,
          hasRewardsHistory: insights.hasRewardsHistory
        }
      }
      setSelectedMonth(effectiveSetting.selectedMonth)
      setSelectedYear(effectiveSetting.selectedYear)
      setDashboardData(mergedDashboard)
      setTransactions(txs)
      setRecurringPayments(recs)
      setCategoriesList(cats)
      if (wishes !== null) {
        setWishlist(wishes)
      }
      if (Array.isArray(goals)) {
        setSavingsGoals(goals)
      }
      if (Array.isArray(bootAccounts)) {
        setAccounts(bootAccounts)
      }
      setAutocompleteSuggestions(autoSuggests)
      setError(null)
      isServerAwakeRef.current = true

      setCachedJSON(CACHE_KEYS.dashboardData, mergedDashboard)
      setCachedJSON(CACHE_KEYS.transactions, txs)
      setCachedJSON(CACHE_KEYS.recurringPayments, recs)
      setCachedJSON(CACHE_KEYS.categories, cats)
      if (wishes !== null) {
        setCachedJSON(CACHE_KEYS.wishlist, wishes)
      }
      if (Array.isArray(goals)) {
        setCachedJSON(CACHE_KEYS.savingsGoals, goals)
      }
      if (Array.isArray(bootAccounts)) {
        setCachedJSON(CACHE_KEYS.accounts, bootAccounts)
      }
      // This snapshot duplicates the two large payloads just written above. Let React paint
      // the fresh screen before serialising and rotating the offline cycle history.
      window.setTimeout(() => {
        if (!isStale()) {
          setCachedCycleSnapshot(effectiveSetting.selectedMonth, effectiveSetting.selectedYear, mergedDashboard, txs)
        }
      }, 0)

      setDarkMode(effectiveSetting.darkMode ?? null)
      resolveHideSensitive(effectiveHideSensitive)
      noteBootstrap(freshness)
      return true
    } catch (err: unknown) {
      if (getErrorName(err) === 'AbortError' || isStale() || shouldCommit?.() === false) {
        if (rethrowOnError) throw err
        return
      }
      console.error(err)
      const isJustLoggedIn = Date.now() - lastUnlockedTimeRef.current < JUST_LOGGED_IN_WINDOW_MS
      if (isAuthError(err)) {
        if (rethrowOnError) throw err
        if (!isJustLoggedIn) {
          void handleLogout()
        } else {
          setError(null)
        }
      } else if (isLockError(err)) {
        if (rethrowOnError) throw err
        markSessionLocked()
      } else {
        setError('Could not connect to the database API server. Running in offline view mode.')
        isServerAwakeRef.current = false
        markSensitivePreferenceUnavailable()
        if (rethrowOnError) throw err
      }
    } finally {
      if (!isStale()) {
        setLoading(false)
        setIsBackgroundSyncing(false)
      }
    }
  }, [token, lastUnlockedTimeRef, handleLogout, markSessionLocked, setDarkMode, resolveHideSensitive, markSensitivePreferenceUnavailable, loadAllAbortRef, setSelectedMonth, setSelectedYear, getActiveOps, getFailedOps])

  /**
   * Coalesces concurrent background refreshes of the same cycle onto one request.
   *
   * Several mutations landing together each asked for a full reload; because loadAll aborts
   * the previous request before starting its own, that produced a burst of started-then-
   * cancelled fetches and only the last one's data. Callers awaiting an aborted reload also
   * returned before the new data arrived. Now the second caller awaits the first request.
   *
   * Only plain background refreshes are shared. A foreground load drives the loading skeleton,
   * and `rethrowOnError`/`shouldCommit` callers have per-call semantics that a shared promise
   * cannot honour, so those always get their own request.
   */
  // Resolves true only when the request committed its data; the catch-up retries otherwise.
  const activeLoadRef = useRef<{ key: string | null; promise: Promise<true | undefined> } | null>(null)
  const getActiveLoad = useCallback(() => activeLoadRef.current?.promise ?? null, [])

  /** Like `loadAll`, but resolves true only when the request committed its data. */
  const loadAllReportingCommit = useCallback(async (
    month?: string,
    year?: number,
    isBackground = false,
    rethrowOnError = false,
    shouldCommit?: () => boolean,
    refreshSlices?: readonly RefreshSlice[],
  ) => {
    const isShareable = isBackground && !rethrowOnError && !shouldCommit && !refreshSlices
    const key = isShareable ? `${month ?? ''}:${year ?? ''}` : null
    const inFlight = activeLoadRef.current
    if (isShareable && inFlight?.key === key) return inFlight.promise

    const promise = loadAllInner(month, year, isBackground, rethrowOnError, shouldCommit, refreshSlices).finally(() => {
      if (activeLoadRef.current?.promise === promise) activeLoadRef.current = null
    })
    activeLoadRef.current = { key, promise }
    return promise
  }, [loadAllInner])

  const loadAll = useCallback(async (
    month?: string,
    year?: number,
    isBackground = false,
    rethrowOnError = false,
    shouldCommit?: () => boolean,
    refreshSlices?: readonly RefreshSlice[],
  ): Promise<void> => {
    await loadAllReportingCommit(month, year, isBackground, rethrowOnError, shouldCommit, refreshSlices)
  }, [loadAllReportingCommit])

  return { loadAll, loadAllReportingCommit, getActiveLoad }
}
