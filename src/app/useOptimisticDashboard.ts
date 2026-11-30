import { useEffect, useState } from 'react'
import type { DashboardData, Transaction } from '../types'
import type { QueuedOp } from '../lib/outbox'

interface DashboardProjection {
  dashboardData: DashboardData | null
  transactions?: Transaction[]
}

export function useDashboardProjection(
  dashboardData: DashboardData | null,
  activeOps: QueuedOp[],
  transactions: Transaction[],
  currentTransactions?: Transaction[],
): DashboardProjection {
  const [projected, setProjected] = useState<{ base: DashboardData; data: DashboardProjection } | null>(null)

  useEffect(() => {
    let current = true
    if (!dashboardData || activeOps.length === 0) return () => { current = false }
    void import('../lib/optimisticDashboard').then(({ computeOptimisticDashboard, projectAlternateCycle }) => {
      if (!current) return
      const data = currentTransactions
        ? projectAlternateCycle(dashboardData, activeOps, transactions, currentTransactions)
        : { dashboardData: computeOptimisticDashboard(dashboardData, { activeOps, transactions }) }
      setProjected({ base: dashboardData, data })
    })
    return () => { current = false }
  }, [dashboardData, activeOps, transactions, currentTransactions])

  return activeOps.length > 0 && projected?.base === dashboardData
    ? projected.data
    : { dashboardData, transactions: currentTransactions }
}

export function useOptimisticDashboard(
  dashboardData: DashboardData | null,
  activeOps: QueuedOp[],
  transactions: Transaction[],
) {
  return useDashboardProjection(dashboardData, activeOps, transactions).dashboardData
}
