import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as api from '../lib/api'
import type { DashboardCore, DashboardData, Transaction } from '../types'
import { MONTH_NAMES, getCurrentCycleYearAndMonth } from '../lib/cycle'
import { getErrorName } from '../lib/errors'
import { useFinancialCatchUpTick } from '../lib/financialCatchUpEvents'

// Stable identity for a budget cycle, e.g. { year: 2026, monthIndex: 8 } -> "2026-08".
// This is what the backend persists in FinancialSetting.lastSummaryCycleSeen.
function cycleKeyOf(year: number, monthIndex: number): string {
  return `${year}-${String(monthIndex).padStart(2, '0')}`
}

function prevCycle(year: number, monthIndex: number): { year: number; monthIndex: number } {
  let m = monthIndex - 1
  let y = year
  if (m < 1) {
    m = 12
    y -= 1
  }
  return { year: y, monthIndex: m }
}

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

export interface CycleSummaryTarget {
  monthIndex: number
  year: number
}

export interface UseCycleSummaryOptions {
  token: string | null
  // Raw (server) dashboard: source of the persisted marker, cycleDay, and selected period.
  dashboardData: DashboardData | null
  // Live optimistic dashboard for the *selected* cycle -- reflects unsynced edits instantly.
  optimisticDashboardData: DashboardData | null
  selectedTransactions: Transaction[]
  onAdvanceCycle?: (month: string, year: number) => void | Promise<void>
  onMarkSummarySeen: (cycleKey: string) => void
}

export function useCycleSummary(options: UseCycleSummaryOptions) {
  const { token, dashboardData, optimisticDashboardData, selectedTransactions, onMarkSummarySeen, onAdvanceCycle } = options

  const cycleDay = dashboardData?.setting.cycleDay || 28

  const [rolloverTick, setRolloverTick] = useState(0)
  const currentCycle = useMemo(
    () => getCurrentCycleYearAndMonth(cycleDay),
    [cycleDay, rolloverTick],
  )
  const currentKey = cycleKeyOf(currentCycle.year, currentCycle.monthIndex)
  useEffect(() => {
    if (!token) return
    const check = () => {
      if (document.hidden) return
      const next = getCurrentCycleYearAndMonth(cycleDay)
      if (cycleKeyOf(next.year, next.monthIndex) !== currentKey) {
        setRolloverTick(tick => tick + 1)
      }
    }
    check()
    const timer = window.setInterval(check, 30_000)
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [token, cycleDay, currentKey])
  const advancedKeyRef = useRef<string | null>(null)
  const onAdvanceCycleRef = useRef(onAdvanceCycle)
  useEffect(() => { onAdvanceCycleRef.current = onAdvanceCycle }, [onAdvanceCycle])
  const justClosed = useMemo(
    () => prevCycle(currentCycle.year, currentCycle.monthIndex),
    [currentCycle.year, currentCycle.monthIndex]
  )

  const [autoOpen, setAutoOpen] = useState(false)
  const [manualTarget, setManualTarget] = useState<CycleSummaryTarget | null>(null)
  // Session guard: a cycle whose auto-summary the user already dismissed this session, so a
  // re-render (or the marker's async server round-trip) can never reopen it. The persisted
  // backend marker is the cross-session/device guarantee; this is the in-session one.
  const dismissedKeyRef = useRef<string | null>(null)
  const onMarkSummarySeenRef = useRef(onMarkSummarySeen)
  useEffect(() => {
    onMarkSummarySeenRef.current = onMarkSummarySeen
  }, [onMarkSummarySeen])
  const summaryMarker = dashboardData?.setting.lastSummaryCycleSeen ?? null
  const hasDashboard = dashboardData != null

  // Changing the cycle start day can move today into a differently named cycle. The app was showing
  // the current cycle, so it follows to the new one rather than staying on a name that has become a
  // closed, or not yet started, cycle. A cycle picked on purpose stays put. Runs before the summary
  // trigger so the two never advance twice for one change.
  const lastCycleDayRef = useRef<number | null>(null)
  useEffect(() => {
    if (!token || !dashboardData) {
      lastCycleDayRef.current = null
      return
    }
    const previousDay = lastCycleDayRef.current
    lastCycleDayRef.current = cycleDay
    if (previousDay == null || previousDay === cycleDay) return
    const before = getCurrentCycleYearAndMonth(previousDay)
    if (cycleKeyOf(before.year, before.monthIndex) === currentKey) return
    const { selectedMonth, selectedYear: year } = dashboardData.setting
    if (selectedMonth !== MONTH_NAMES[before.monthIndex - 1] || year !== before.year) return
    advancedKeyRef.current = currentKey
    void onAdvanceCycleRef.current?.(MONTH_NAMES[currentCycle.monthIndex - 1], currentCycle.year)
  }, [token, hasDashboard, cycleDay, currentKey])

  // Once-per-cycle auto trigger. Fires only when the persisted marker lags the current cycle,
  // i.e. a cycle boundary was crossed since the user last acknowledged a summary.
  useEffect(() => {
    if (!token) {
      setAutoOpen(false)
      setManualTarget(null)
      advancedKeyRef.current = null
      dismissedKeyRef.current = null
      return
    }
    if (!dashboardData) return
    if (summaryMarker == null) {
      // First ever run: silently adopt the current cycle -- never show a summary for a cycle
      // the user was never actually present for.
      onMarkSummarySeenRef.current(currentKey)
      return
    }
    if (summaryMarker < currentKey && dismissedKeyRef.current !== currentKey) {
      // Navigate before opening: context navigation dismisses existing sheets.
      // The summary target remains the closed cycle, independent of this selection.
      if (advancedKeyRef.current !== currentKey) {
        advancedKeyRef.current = currentKey
        const month = MONTH_NAMES[currentCycle.monthIndex - 1]
        if (dashboardData.setting.selectedMonth !== month || dashboardData.setting.selectedYear !== currentCycle.year) {
          void onAdvanceCycleRef.current?.(month, currentCycle.year)
        }
      }
      setAutoOpen(true)
    }
  }, [token, hasDashboard, currentKey, summaryMarker])

  const openManual = useCallback((monthIndex: number, year: number) => {
    setManualTarget({ monthIndex, year })
  }, [])

  const closeManual = useCallback(() => setManualTarget(null), [])

  // Manual re-open wins over the auto trigger if both would apply.
  const isManual = manualTarget != null
  const target: CycleSummaryTarget | null = token ? manualTarget ?? (autoOpen ? justClosed : null) : null

  // Is the summary's target the cycle currently loaded into the app? If so we can serve the live
  // optimistic data (updates on every edit); otherwise we fetch that cycle's dashboard fresh.
  const selectedMonthIndex = dashboardData ? MONTH_NAMES.indexOf(dashboardData.setting.selectedMonth) + 1 : 0
  const selectedYear = dashboardData?.setting.selectedYear ?? 0
  const targetIsSelected =
    target != null && target.monthIndex === selectedMonthIndex && target.year === selectedYear

  const [fetched, setFetched] = useState<{ key: string; data: DashboardData } | null>(null)
  const [previous, setPrevious] = useState<{ key: string; data: DashboardData } | null>(null)
  const [fetchedTransactions, setFetchedTransactions] = useState<{ key: string; items: Transaction[] } | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [retryNonce, setRetryNonce] = useState(0)
  // The cycle whose fetched figures are on screen, so a catch-up reload keeps them visible.
  const fetchedKeyRef = useRef<string | null>(null)
  const catchUpTick = useFinancialCatchUpTick(target != null)
  const fetchedKey = target ? cycleKeyOf(target.year, target.monthIndex) : null
  const previousTarget = target ? prevCycle(target.year, target.monthIndex) : null
  const previousKey = previousTarget ? cycleKeyOf(previousTarget.year, previousTarget.monthIndex) : null

  // Fetch the target cycle's dashboard when it isn't the selected cycle. The selected cycle reads
  // optimistic data directly, while a different cycle gets one stable request per target.
  useEffect(() => {
    if (!token || !target) {
      fetchedKeyRef.current = null
      setFetched(null)
      setPrevious(null)
      setFetchedTransactions(null)
      setIsLoading(false)
      setLoadError(null)
      return
    }
    const key = cycleKeyOf(target.year, target.monthIndex)
    const month = MONTH_NAMES[target.monthIndex - 1]
    const prior = prevCycle(target.year, target.monthIndex)
    const priorKey = cycleKeyOf(prior.year, prior.monthIndex)
    const priorMonth = MONTH_NAMES[prior.monthIndex - 1]
    const ac = new AbortController()
    // A selected-cycle summary already has its authoritative optimistic data. Loading only the
    // optional previous-cycle comparison must not replace that visible summary with a spinner.
    // For a different target cycle, keep the loading state until its own data arrives; a
    // catch-up reload of the cycle already on screen refreshes it in place.
    const refreshingShownCycle = fetchedKeyRef.current === key
    setIsLoading(!targetIsSelected && !refreshingShownCycle)
    setLoadError(null)
    if (!targetIsSelected) {
      void Promise.all([
        api.fetchDashboard(month, target.year, ac.signal, false, true),
        api.fetchTransactions(month, target.year, undefined, ac.signal),
      ]).then(([core, items]) => {
        if (ac.signal.aborted) return
        fetchedKeyRef.current = key
        setFetched({ key, data: completeDashboard(core) })
        setFetchedTransactions({ key, items })
      }).catch(error => {
        if (ac.signal.aborted) return
        if (refreshingShownCycle) {
          // The figures on screen are still that cycle's last good answer.
          console.warn('Could not refresh end-of-cycle summary', error)
          return
        }
        fetchedKeyRef.current = null
        setFetched(null)
        setFetchedTransactions(null)
        setLoadError('Could not load this cycle. Please close the summary and try again.')
        console.warn('Could not load end-of-cycle summary', error)
      }).finally(() => {
        if (!ac.signal.aborted) setIsLoading(false)
      })
    }

    void api.fetchDashboard(priorMonth, prior.year, ac.signal, false, true)
      .then(core => {
        if (!ac.signal.aborted) setPrevious({ key: priorKey, data: completeDashboard(core) })
      })
      .catch(error => {
        if (ac.signal.aborted) return
        // A failed catch-up reload keeps the comparison already shown for this cycle.
        setPrevious(current => current?.key === priorKey ? current : null)
        if (getErrorName(error) !== 'AbortError') {
          console.warn('Could not load previous-cycle comparison data', error)
        }
      })
    return () => ac.abort()
    // The selected cycle reads optimisticDashboardData directly below. Depending on that object's
    // identity here restarted all three requests after every outbox tick and background refresh,
    // which repeatedly hid an already-open summary behind its loading state.
  }, [token, target?.monthIndex, target?.year, targetIsSelected, catchUpTick, retryNonce])

  const retry = useCallback(() => setRetryNonce(n => n + 1), [])

  const data: DashboardData | null = targetIsSelected
    ? optimisticDashboardData
    : fetched && fetched.key === fetchedKey
      ? fetched.data
      : null

  const previousData = previous && previous.key === previousKey ? previous.data : null
  const transactions = targetIsSelected
    ? selectedTransactions
    : fetchedTransactions?.key === fetchedKey
      ? fetchedTransactions.items
      : []

  const closeAuto = useCallback(() => {
    dismissedKeyRef.current = currentKey
    if (data && !isLoading) onMarkSummarySeenRef.current(currentKey)
    setAutoOpen(false)
  }, [currentKey, data, isLoading])

  return {
    isOpen: target != null,
    variant: (isManual ? 'manual' : 'auto') as 'manual' | 'auto',
    target,
    data,
    previousData,
    transactions,
    isLoading: isLoading || (target != null && data == null && loadError == null),
    loadError,
    cycleDay,
    onClose: isManual ? closeManual : closeAuto,
    openManual,
    retry,
  }
}
