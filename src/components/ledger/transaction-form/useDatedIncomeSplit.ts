import { useEffect, useMemo, useState } from 'react'
import type { DashboardData, Transaction } from '../../../types'
import { getCachedCycleSnapshot } from '../../../lib/cache'
import { getCurrentCycleYearAndMonth, getCycleYearAndMonthForDate, MONTH_NAMES } from '../../../lib/cycle'
import { bucketAmount } from '../../../lib/bucketAttribution'
import type { IncomeSplitPlan } from '../../../lib/incomeSplit'
import type { TransactionFormState } from './transactionFormReducer'

export function useDatedIncomeSplit(
  state: TransactionFormState,
  cycleDay: number,
  masked: boolean,
  projectedTransactions: Transaction[],
): { required: boolean; plan?: IncomeSplitPlan } {
  const current = getCurrentCycleYearAndMonth(cycleDay)
  const date = new Date(`${state.date}T12:00:00`)
  const posting = getCycleYearAndMonthForDate(date, cycleDay)
  const required = state.showAddForm && state.transactionType === 'inflow' && state.ledgerCategory === 'Income' &&
    Number.isFinite(date.getTime()) && (posting.year !== current.year || posting.monthIndex !== current.monthIndex)
  const month = MONTH_NAMES[posting.monthIndex - 1]
  const year = posting.year
  const [loaded, setLoaded] = useState<{ dashboardData: Pick<DashboardData, 'setting' | 'categories' | 'stabilityRecovery'>; transactions: Transaction[] } | null>(null)

  useEffect(() => {
    if (!required || masked) return
    const controller = new AbortController()
    void import('../../../lib/api').then(async ({ fetchDashboard, fetchTransactions }) => {
      const [dashboardData, transactions] = await Promise.all([
        fetchDashboard(month, year, controller.signal, false),
        fetchTransactions(month, year, undefined, controller.signal),
      ])
      if (!controller.signal.aborted) setLoaded({ dashboardData, transactions })
    }).catch(() => {
      // A cycle cached during an earlier visit can still be used offline.
    })
    return () => controller.abort()
  }, [required, masked, month, year])

  // Memoized because the stored copy is every cached cycle, parsed again on each keystroke while the
  // server's answer is on its way, and for as long as the phone is offline.
  const snapshot = useMemo(() => {
    if (!required || masked) return null
    return loaded?.dashboardData.setting.selectedYear === year && loaded.dashboardData.setting.selectedMonth === month
      ? loaded
      : getCachedCycleSnapshot(month, year)
  }, [required, masked, loaded, month, year])

  if (!required || masked) return { required }
  const balance = snapshot?.dashboardData.categories.find(category => category.name === 'Stability')?.remaining
  if (!snapshot || balance === undefined) return { required }
  const { setting } = snapshot.dashboardData
  const original = state.originalTransaction
  const originalSplit = original && original.ledgerCategory.startsWith('IncomeSplit:')
  const childId = original && `${original.id}-split-Stability`
  const child = snapshot.transactions.find(transaction => transaction.id === childId)
    ?? projectedTransactions.find(transaction => transaction.id === childId)
  const originalDate = original && getCycleYearAndMonthForDate(new Date(`${original.date.slice(0, 10)}T12:00:00`), cycleDay)
  // The cycle's balance still holds the salary at its old date when that date is in this cycle or an
  // earlier one, so its own share comes out either way -- matching the server's "without itself".
  const originalInBalance = originalDate &&
    originalDate.year * 12 + originalDate.monthIndex <= year * 12 + posting.monthIndex
  const originalContribution = originalInBalance && original
    ? child?.amount ?? (originalSplit ? bucketAmount(original, 'Stability') : 0)
    : 0

  return {
    required,
    plan: {
      essentialsAlloc: setting.essentialsAlloc,
      growthAlloc: setting.growthAlloc,
      stabilityAlloc: setting.stabilityAlloc,
      rewardsAlloc: setting.rewardsAlloc,
      stabilityBalance: balance - originalContribution,
      // The plan in force when the salary is posted, which for a new one is today's -- not the
      // target its cycle closed with. An edited salary gets its own time's from planAtPostingTime.
      stabilityTarget: setting.targetStabilityFund,
      stabilityOverflowRedirect: setting.stabilityOverflowRedirect ?? '',
    },
  }
}
