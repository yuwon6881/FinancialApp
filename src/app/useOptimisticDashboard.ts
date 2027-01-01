import { useEffect, useMemo, useState } from 'react'
import type { DashboardData, Transaction } from '../types'
import type { QueuedOp } from '../lib/outbox'

interface DashboardProjection {
  dashboardData: DashboardData | null
  transactions?: Transaction[]
}

type Projector = typeof import('../lib/optimisticDashboard')

// Kept outside React: once the file has arrived, every screen works the totals out while it
// renders. Asking for it again on each change drew the app once with the totals from before the
// change and then a second time with the right ones.
let projector: Projector | null = null
let pendingProjector: Promise<Projector> | null = null

/** Loads the projection on its own, so that it stays out of the files needed to start the app. */
export function loadDashboardProjector(): Promise<Projector> {
  pendingProjector ??= import('../lib/optimisticDashboard').then(
    loaded => (projector = loaded),
    (error: unknown) => {
      // Let go of, so the next change asks for the file again.
      pendingProjector = null
      throw error
    },
  )
  return pendingProjector
}

function project(
  { computeOptimisticDashboard, projectAlternateCycle }: Projector,
  dashboardData: DashboardData,
  activeOps: QueuedOp[],
  transactions: Transaction[],
  currentTransactions: Transaction[] | undefined,
): DashboardProjection {
  try {
    return currentTransactions
      ? projectAlternateCycle(dashboardData, activeOps, transactions, currentTransactions)
      : { dashboardData: computeOptimisticDashboard(dashboardData, { activeOps, transactions }) }
  } catch (error) {
    // One unusual queued change must not take the page down. The saved totals stay until it syncs.
    console.error('Could not apply the waiting changes to the totals', error)
    return { dashboardData, transactions: currentTransactions }
  }
}

export function useDashboardProjection(
  dashboardData: DashboardData | null,
  activeOps: QueuedOp[],
  transactions: Transaction[],
  currentTransactions?: Transaction[],
): DashboardProjection {
  'use no memo' // Kept by hand below, and this is one of the files the app starts with.
  const [loaded, setLoaded] = useState(projector)
  const isNeeded = dashboardData !== null && activeOps.length > 0

  useEffect(() => {
    if (!isNeeded || loaded) return
    let current = true
    loadDashboardProjector().then(
      module => { if (current) setLoaded(module) },
      (error: unknown) => console.warn('Could not load the totals for waiting changes', error),
    )
    return () => { current = false }
    // `activeOps` stands for "try again": after a failed download the next change asks once more.
  }, [isNeeded, loaded, activeOps])

  return useMemo(() => (
    dashboardData && activeOps.length > 0 && loaded
      ? project(loaded, dashboardData, activeOps, transactions, currentTransactions)
      : { dashboardData, transactions: currentTransactions }
  ), [dashboardData, activeOps, transactions, currentTransactions, loaded])
}

export function useOptimisticDashboard(
  dashboardData: DashboardData | null,
  activeOps: QueuedOp[],
  transactions: Transaction[],
) {
  return useDashboardProjection(dashboardData, activeOps, transactions).dashboardData
}
