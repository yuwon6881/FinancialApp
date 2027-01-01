import { useEffect, useMemo, useRef, useState } from 'react'
import type { DashboardData, Transaction } from '../types'
import * as api from '../lib/api'
import { getCachedCycleSnapshot } from '../lib/cache'
import { getCurrentCycleYearAndMonth, MONTH_NAMES } from '../lib/cycle'
import { getErrorName } from '../lib/errors'
import { useFinancialCatchUpTick } from '../lib/financialCatchUpEvents'
import { hasServerCore } from '../lib/financialFreshness'
import type { QueuedOp } from '../lib/outbox'
import { useFinancialToday } from '../lib/useFinancialToday'
import { useDashboardProjection } from './useOptimisticDashboard'

const NO_OPERATIONS: QueuedOp[] = []
const NO_TRANSACTIONS: Transaction[] = []

/** The one queued change that moves no figure: remembering which month is on screen. */
export const isPeriodChoice = (operation: QueuedOp) =>
  operation.entity === 'settings' && operation.targetId === 'selectedPeriod'

interface CurrentCycleSnapshot {
  dashboard: DashboardData
  transactions: Transaction[] | null
  acknowledged: Set<string>
  /**
   * The catch-up count this copy is up to date with, when it is the server's answer with nothing
   * saved on top of it. Absent for a copy from storage, or one that a change here has overtaken.
   */
  liveAt?: number
}

interface UseCurrentCycleDashboardOptions {
  token: string | null
  optimisticDashboardData: DashboardData | null
  selectedDashboard?: DashboardData | null
  selectedTransactions?: Transaction[]
  activeOperations?: QueuedOp[]
  /**
   * True while the outbox holds a write the server has not acknowledged. Only the fetching branch
   * below consults it: the base dashboard is projected locally, so a request
   * started while a write is still queued is guaranteed to commit pre-write figures and then be
   * corrected once the drain refreshes. Failed ops move to their own list, so a rejected write
   * cannot hold this true forever.
   */
  hasQueuedWrites: boolean
}

export function useCurrentCycleDashboard({
  token,
  optimisticDashboardData,
  selectedDashboard,
  selectedTransactions = NO_TRANSACTIONS,
  activeOperations = NO_OPERATIONS,
  hasQueuedWrites,
}: UseCurrentCycleDashboardOptions) {
  const [currentCycle, setCurrentCycle] = useState<CurrentCycleSnapshot | null>(null)
  const currentCycleRef = useRef<CurrentCycleSnapshot | null>(null)
  const activeOperationsRef = useRef(activeOperations)
  useEffect(() => { activeOperationsRef.current = activeOperations }, [activeOperations])
  const [isCurrentCycleLoading, setIsCurrentCycleLoading] = useState(false)
  // Only the separate snapshot needs it; the selected current cycle is the shared data itself.
  const catchUpTick = useFinancialCatchUpTick(Boolean(token))
  const hasDashboard = optimisticDashboardData != null
  const currentCycleDay = optimisticDashboardData?.setting.cycleDay || 28
  const currentCyclePeriod = getCurrentCycleYearAndMonth(currentCycleDay, useFinancialToday())
  const currentCycleMonth = MONTH_NAMES[currentCyclePeriod.monthIndex - 1]
  const currentCycleYear = currentCyclePeriod.year
  const selectedCycleIsCurrent = optimisticDashboardData?.setting.selectedMonth === currentCycleMonth
    && optimisticDashboardData?.setting.selectedYear === currentCycleYear

  const matchesCurrentCycle = (data: DashboardData | null) =>
    data?.setting.selectedMonth === currentCycleMonth && data.setting.selectedYear === currentCycleYear

  // The selected cycle already *is* the current one, so Today reads the shared optimistic value
  // (see todayDashboardData below) and owes no request at all. Mirroring it here only seeds the
  // placeholder the fetching branch shows if the user later moves to another cycle.
  //
  // Only the ref is written here. Mirroring into state re-rendered the app, which re-derived
  // optimisticDashboardData as a new object, which re-ran this effect: an update loop that React
  // stopped with "Maximum update depth exceeded" on every launch in development. The fetching
  // branch below publishes the seeded value to state the moment it is actually needed.
  useEffect(() => {
    if (!optimisticDashboardData || !selectedCycleIsCurrent) return
    const dashboard = selectedDashboard ?? optimisticDashboardData
    const previous = currentCycleRef.current
    // The request for the next month starts while this one is still selected, and clears the mark.
    const cameFromServer = hasServerCore() || (previous?.liveAt !== undefined && previous.dashboard === dashboard)
    const isSettled = activeOperationsRef.current.every(isPeriodChoice)
    currentCycleRef.current = {
      dashboard,
      transactions: selectedTransactions,
      acknowledged: new Set(activeOperationsRef.current.filter(operation => operation.isCompleted).map(operation => operation.id)),
      liveAt: selectedDashboard && cameFromServer && isSettled ? catchUpTick : undefined,
    }
    setIsCurrentCycleLoading(false)
  }, [optimisticDashboardData, selectedDashboard, selectedTransactions, selectedCycleIsCurrent, catchUpTick])

  // Viewing another cycle: Today cannot use the selected-cycle data, so fetch the current cycle on
  // its own. Keyed on primitives rather than on optimisticDashboardData, which is re-derived on
  // every optimistic projection — depending on the object re-ran this effect for each queued op,
  // each completion, and each completed-op expiry, spending a pair of requests every time and
  // aborting the pair before it.
  useEffect(() => {
    if (!token || !hasDashboard || selectedCycleIsCurrent) return

    if (!matchesCurrentCycle(currentCycleRef.current?.dashboard ?? null)) {
      const cached = getCachedCycleSnapshot(currentCycleMonth, currentCycleYear)
      currentCycleRef.current = cached && matchesCurrentCycle(cached.dashboardData)
        ? { dashboard: cached.dashboardData, transactions: cached.transactions, acknowledged: new Set() }
        : null
    }
    if (currentCycleRef.current) setCurrentCycle(currentCycleRef.current)

    // A queued write has not reached the server yet, and the drain refreshes once it lands, so
    // fetching now buys pre-write figures plus a visible jump moments later. Wait for the queue to
    // settle instead — unless there is nothing on screen at all, where stale beats a skeleton.
    const held = currentCycleRef.current
    if (hasQueuedWrites && held) {
      currentCycleRef.current = { ...held, liveAt: undefined }
      setIsCurrentCycleLoading(false)
      return
    }
    // Leaving the current month with what the server last said about it still in hand, and nothing
    // saved or reported since: the same three answers would come back.
    if (held?.liveAt === catchUpTick) {
      setIsCurrentCycleLoading(false)
      return
    }

    setIsCurrentCycleLoading(!held)
    const abortController = new AbortController()
    const acknowledged = new Set(activeOperationsRef.current.filter(operation => operation.isCompleted).map(operation => operation.id))
    Promise.all([
      api.fetchDashboard(currentCycleMonth, currentCycleYear, abortController.signal, false),
      api.fetchDashboardInsights(currentCycleMonth, currentCycleYear, abortController.signal),
      api.fetchTransactions(currentCycleMonth, currentCycleYear, undefined, abortController.signal).catch(() => null),
    ]).then(([core, insights, transactions]) => {
      if (abortController.signal.aborted) return
      const merged: DashboardData = {
        ...core,
        setting: {
          ...core.setting,
          selectedMonth: currentCycleMonth,
          selectedYear: currentCycleYear,
        },
        categoryLimitAverages: insights.categoryLimitAverages,
        last3CategoryBreakdown: insights.last3CategoryBreakdown,
        last6CategoryBreakdown: insights.last6CategoryBreakdown,
        yearlyCategoryBreakdown: insights.yearlyCategoryBreakdown,
        availableYears: insights.availableYears,
        stats: {
          ...core.stats,
          pastThreeMonthsRewardsAverage: insights.pastThreeMonthsRewardsAverage,
          hasRewardsHistory: insights.hasRewardsHistory,
        },
      }
      const snapshot: CurrentCycleSnapshot = { dashboard: merged, transactions, acknowledged }
      currentCycleRef.current = snapshot
      setCurrentCycle(snapshot)
    }).catch(error => {
      if (getErrorName(error) !== 'AbortError') {
        console.warn('Could not load the current-cycle Today view', error)
      }
    }).finally(() => {
      if (!abortController.signal.aborted) setIsCurrentCycleLoading(false)
    })

    return () => abortController.abort()
    // catchUpTick reloads the snapshot when another device changes this account; the current
    // snapshot stays on screen meanwhile, so the reload never shows a skeleton.
  }, [token, hasDashboard, selectedCycleIsCurrent, currentCycleMonth, currentCycleYear, hasQueuedWrites, catchUpTick])

  const currentSnapshot = currentCycle && matchesCurrentCycle(currentCycle.dashboard) ? currentCycle : null
  const operations = useMemo(() => {
    if (selectedCycleIsCurrent || !currentSnapshot?.transactions) return NO_OPERATIONS
    return activeOperations.filter(operation => !currentSnapshot.acknowledged.has(operation.id))
  }, [selectedCycleIsCurrent, currentSnapshot, activeOperations])
  const projection = useDashboardProjection(
    currentSnapshot?.dashboard ?? null, operations, selectedTransactions, currentSnapshot?.transactions ?? undefined,
  )
  const todayDashboardData = selectedCycleIsCurrent ? optimisticDashboardData : projection.dashboardData

  // Authoritative money actions still wait for the shared pool to settle on the server.
  const isCurrentCycleStale = !selectedCycleIsCurrent && hasQueuedWrites

  return {
    currentCycleMonth,
    currentCyclePeriod,
    isCurrentCycle: selectedCycleIsCurrent,
    isCurrentCycleLoading,
    isCurrentCycleStale,
    todayDashboardData,
    currentCycleTransactions: selectedCycleIsCurrent ? undefined : projection.transactions,
  }
}
