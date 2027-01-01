import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as api from '../lib/api'
import { fetchCycleComparison } from '../lib/api/cycleComparison'
import type { CycleComparison, DashboardCore, DashboardData, Transaction } from '../types'
import { MONTH_NAMES, cycleKeyOf, getPreviousCycle } from '../lib/cycle'
import { useFinancialCatchUpTick } from '../lib/financialCatchUpEvents'
import type { QueuedOp } from '../lib/outbox'
import type { CycleSummaryTarget } from './useCycleSummary'
import { useDashboardProjection } from './useOptimisticDashboard'

const NO_OPERATIONS: QueuedOp[] = []
const NO_TRANSACTIONS: Transaction[] = []

function completeDashboard(core: DashboardCore): DashboardData {
  return {
    ...core,
    last3CategoryBreakdown: [],
    last6CategoryBreakdown: [],
    yearlyCategoryBreakdown: [],
    availableYears: [],
    stats: {
      ...core.stats,
      pastThreeMonthsRewardsAverage: 0,
      hasRewardsHistory: false,
    },
  }
}

/** One cycle's figures and entries. */
interface CycleSnapshot {
  key: string
  data: DashboardData
  items: Transaction[]
  /** Waiting changes the server had already taken when it answered. */
  settled: ReadonlySet<string>
}

interface CycleSummaryDataOptions {
  token: string | null
  target: CycleSummaryTarget | null
  /** Raw (server) dashboard: the source of the selected period. */
  dashboardData: DashboardData | null
  /** Live optimistic dashboard for the *selected* cycle -- reflects unsynced edits instantly. */
  optimisticDashboardData: DashboardData | null
  selectedTransactions: Transaction[]
  /** Changes still waiting to sync, for showing them on a cycle other than the selected one. */
  activeOperations?: QueuedOp[]
}

/** The figures and entries behind an open recap, and those of the cycle before it. */
export function useCycleSummaryData(options: CycleSummaryDataOptions) {
  const { token, target, dashboardData, optimisticDashboardData, selectedTransactions, activeOperations = NO_OPERATIONS } = options

  // Is the summary's target the cycle currently loaded into the app? If so we can serve the live
  // optimistic data (updates on every edit); otherwise we fetch that cycle's dashboard fresh.
  const selectedMonthIndex = dashboardData ? MONTH_NAMES.indexOf(dashboardData.setting.selectedMonth) + 1 : 0
  const selectedYear = dashboardData?.setting.selectedYear ?? 0
  const targetIsSelected =
    target != null && target.monthIndex === selectedMonthIndex && target.year === selectedYear

  const fetchedKey = target ? cycleKeyOf(target.year, target.monthIndex) : null
  const previousTarget = target ? getPreviousCycle(target.year, target.monthIndex) : null
  const previousKey = previousTarget ? cycleKeyOf(previousTarget.year, previousTarget.monthIndex) : null

  const [fetched, setFetched] = useState<CycleSnapshot | null>(null)
  const [previous, setPrevious] = useState<{ key: string; data: CycleComparison } | null>(null)
  const [failedPreviousKey, setFailedPreviousKey] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [retryNonce, setRetryNonce] = useState(0)
  const [comparisonRetryNonce, setComparisonRetryNonce] = useState(0)
  // The cycle whose fetched figures are on screen, so a catch-up reload keeps them visible.
  const fetchedKeyRef = useRef<string | null>(null)
  const activeOperationsRef = useRef(activeOperations)
  useEffect(() => { activeOperationsRef.current = activeOperations }, [activeOperations])
  const hasWaiting = activeOperations.length > 0
  const catchUpTick = useFinancialCatchUpTick(target != null)

  // At a rollover the app moves on to the new cycle under an open recap. The recap keeps the closed
  // cycle's last live figures until its own request answers, instead of turning into a spinner.
  // The totals are worked out from the entries, so new entries always arrive with new totals.
  const [lastLive, setLastLive] = useState<Omit<CycleSnapshot, 'settled'> | null>(null)
  if (targetIsSelected && fetchedKey && optimisticDashboardData &&
    (lastLive?.data !== optimisticDashboardData || lastLive.key !== fetchedKey)) {
    setLastLive({ key: fetchedKey, data: optimisticDashboardData, items: selectedTransactions })
  }
  const keptLive = !targetIsSelected && lastLive?.key === fetchedKey ? lastLive : null
  const hasKeptLive = keptLive !== null

  // Fetch the target cycle's dashboard when it isn't the selected cycle. The selected cycle reads
  // optimistic data directly, while a different cycle gets one stable request per target.
  useEffect(() => {
    setLoadError(null)
    if (!token || !target) {
      fetchedKeyRef.current = null
      setFetched(null)
      setLastLive(null)
      return
    }
    if (targetIsSelected) return
    const key = cycleKeyOf(target.year, target.monthIndex)
    const month = MONTH_NAMES[target.monthIndex - 1]
    const ac = new AbortController()
    // A reload of the cycle already on screen refreshes it in place.
    const isShown = fetchedKeyRef.current === key || hasKeptLive
    const settled = new Set(activeOperationsRef.current.filter(operation => operation.isCompleted).map(operation => operation.id))
    void Promise.all([
      api.fetchDashboard(month, target.year, ac.signal, false, true),
      api.fetchTransactions(month, target.year, undefined, ac.signal),
    ]).then(([core, items]) => {
      if (ac.signal.aborted) return
      fetchedKeyRef.current = key
      setFetched({ key, data: completeDashboard(core), items, settled })
    }).catch(error => {
      if (ac.signal.aborted) return
      // The figures on screen are still that cycle's last good answer.
      console.warn(isShown ? 'Could not refresh end-of-cycle summary' : 'Could not load end-of-cycle summary', error)
      if (isShown) return
      fetchedKeyRef.current = null
      setFetched(null)
      setLoadError('Could not load this cycle. Please close the summary and try again.')
    })
    return () => ac.abort()
    // The selected cycle reads optimisticDashboardData directly below. Depending on that object's
    // identity here restarted the requests after every outbox tick and background refresh, which
    // repeatedly hid an already-open summary behind its loading state.
    // Once the last waiting change has synced it leaves the queue, and only the server still has it.
  }, [token, target?.monthIndex, target?.year, targetIsSelected, hasWaiting, catchUpTick, retryNonce])

  // The cycle before it, for the comparison. It hangs on the target alone, so the app moving to
  // another cycle under an open recap neither aborts nor repeats it.
  useEffect(() => {
    setFailedPreviousKey(null)
    if (!token || !previousTarget || !previousKey) {
      setPrevious(null)
      return
    }
    const ac = new AbortController()
    fetchCycleComparison(MONTH_NAMES[previousTarget.monthIndex - 1], previousTarget.year, ac.signal)
      .then(data => { if (!ac.signal.aborted) setPrevious({ key: previousKey, data }) })
      .catch(error => {
        if (ac.signal.aborted) return
        // A failed catch-up reload keeps the comparison already shown for this cycle.
        setFailedPreviousKey(previousKey)
        console.warn('Could not load previous-cycle comparison data', error)
      })
    return () => ac.abort()
  }, [token, previousKey, catchUpTick, retryNonce, comparisonRetryNonce])

  const retry = useCallback(() => setRetryNonce(n => n + 1), [])
  const retryComparison = useCallback(() => setComparisonRetryNonce(n => n + 1), [])

  const shownFetch = !targetIsSelected && fetched && fetched.key === fetchedKey ? fetched : null
  // A change still waiting to sync belongs to this cycle as much as to the one on screen.
  const waiting = useMemo(
    () => shownFetch ? activeOperations.filter(operation => !shownFetch.settled.has(operation.id)) : NO_OPERATIONS,
    [shownFetch, activeOperations],
  )
  const projection = useDashboardProjection(shownFetch?.data ?? null, waiting, selectedTransactions, shownFetch?.items)
  const live = targetIsSelected ? { data: optimisticDashboardData, items: selectedTransactions } : keptLive
  const data = shownFetch ? projection.dashboardData : live?.data ?? null
  const transactions = shownFetch ? projection.transactions ?? shownFetch.items : live?.items ?? NO_TRANSACTIONS

  const previousData = previous && previous.key === previousKey ? previous.data : null
  const comparisonStatus = previousData
    ? 'ready' as const
    : failedPreviousKey === previousKey ? 'failed' as const : 'loading' as const

  return {
    data,
    previousData,
    comparisonStatus,
    transactions,
    isLoading: target != null && data == null && loadError == null,
    loadError,
    retry,
    retryComparison,
  }
}
