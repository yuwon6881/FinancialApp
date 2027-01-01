import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { DashboardData } from '../types'
import { MONTH_NAMES, cycleKeyOf, getCurrentCycleYearAndMonth, getPreviousCycle } from '../lib/cycle'
import { isDialogInUse, onceDialogsClose } from '../lib/pageIdle'
import { useFinancialToday } from '../lib/useFinancialToday'

export interface CycleSummaryTarget {
  monthIndex: number
  year: number
}

export interface UseCycleSummaryOptions {
  token: string | null
  // Raw (server) dashboard: source of the persisted marker, cycleDay, and selected period.
  dashboardData: DashboardData | null
  onAdvanceCycle?: (month: string, year: number) => void | Promise<void>
  onMarkSummarySeen: (cycleKey: string) => void
}

/**
 * When a cycle's recap opens and for which cycle. What it shows is loaded by `useCycleSummaryData`,
 * which arrives with the recap itself instead of with the app.
 */
export function useCycleSummary(options: UseCycleSummaryOptions) {
  const { token, dashboardData, onMarkSummarySeen, onAdvanceCycle } = options

  const cycleDay = dashboardData?.setting.cycleDay || 28

  const today = useFinancialToday()
  const currentCycle = useMemo(() => getCurrentCycleYearAndMonth(cycleDay, today), [cycleDay, today])
  const currentKey = cycleKeyOf(currentCycle.year, currentCycle.monthIndex)
  // Moving to another cycle closes every open sheet, so the two effects that do it wait for them:
  // the change can also arrive just after start-up, or from another device.
  const [dialogsClosed, setDialogsClosed] = useState(0)
  const retryOnceDialogsClose = () => onceDialogsClose(() => setDialogsClosed(count => count + 1))
  const advancedKeyRef = useRef<string | null>(null)
  const onAdvanceCycleRef = useRef(onAdvanceCycle)
  useEffect(() => { onAdvanceCycleRef.current = onAdvanceCycle }, [onAdvanceCycle])
  const justClosed = useMemo(
    () => getPreviousCycle(currentCycle.year, currentCycle.monthIndex),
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
    if (previousDay != null && previousDay !== cycleDay && isDialogInUse()) return retryOnceDialogsClose()
    lastCycleDayRef.current = cycleDay
    if (previousDay == null || previousDay === cycleDay) return
    const before = getCurrentCycleYearAndMonth(previousDay, today)
    const beforeKey = cycleKeyOf(before.year, before.monthIndex)
    if (beforeKey === currentKey) return
    // Renaming the days is not a cycle ending, so it must not announce one. A recap that was already
    // waiting to be seen still is.
    if (summaryMarker != null && summaryMarker >= beforeKey && summaryMarker < currentKey) {
      dismissedKeyRef.current = currentKey
      onMarkSummarySeenRef.current(currentKey)
    }
    const { selectedMonth, selectedYear: year } = dashboardData.setting
    if (selectedMonth !== MONTH_NAMES[before.monthIndex - 1] || year !== before.year) return
    advancedKeyRef.current = currentKey
    void onAdvanceCycleRef.current?.(MONTH_NAMES[currentCycle.monthIndex - 1], currentCycle.year)
  }, [token, hasDashboard, cycleDay, currentKey, dialogsClosed])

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
      if (isDialogInUse()) return retryOnceDialogsClose()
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
  }, [token, hasDashboard, currentKey, summaryMarker, dialogsClosed])

  const openManual = useCallback((monthIndex: number, year: number) => {
    setManualTarget({ monthIndex, year })
  }, [])

  const closeManual = useCallback(() => setManualTarget(null), [])

  // Manual re-open wins over the auto trigger if both would apply.
  const isManual = manualTarget != null
  const target: CycleSummaryTarget | null = token ? manualTarget ?? (autoOpen ? justClosed : null) : null

  /** `hasFigures`: whether the recap had anything to read when it was closed. */
  const closeAuto = useCallback((hasFigures = false) => {
    dismissedKeyRef.current = currentKey
    if (hasFigures) onMarkSummarySeenRef.current(currentKey)
    setAutoOpen(false)
  }, [currentKey])

  return {
    isOpen: target != null,
    variant: (isManual ? 'manual' : 'auto') as 'manual' | 'auto',
    target,
    cycleDay,
    onClose: isManual ? closeManual : closeAuto,
    openManual,
  }
}
