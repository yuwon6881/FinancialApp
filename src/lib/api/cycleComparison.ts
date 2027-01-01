import type { CycleComparison, DashboardCore } from '../../types'
import type { WireDashboardData } from '../apiTypes'
import { deobfuscateAmount } from './amounts'
import { cachedGet, freshCached, request } from './client'
import { wholeDashboardKeys } from './financial'

/**
 * One cycle's money in and out, spending by category and bucket movement, for the recap of the
 * cycle after it. A server that does not know the parameter answers with the whole dashboard, which
 * holds the same fields.
 */
export function fetchCycleComparison(month: string, year: number, signal?: AbortSignal): Promise<CycleComparison> {
  const cycleKey = `dashboard:${month}:${year}`
  return cachedGet<CycleComparison>(`${cycleKey}:comparison`, async () => {
    const known = await freshCached<DashboardCore>(...wholeDashboardKeys(cycleKey), `${cycleKey}:false:true`)
    if (known) return known
    const params = new URLSearchParams({ month, year: String(year), persistSelection: 'false', comparisonOnly: 'true' })
    const { stats, categories, monthlyCategoryBreakdown } = await request<WireDashboardData>(`/financial/dashboard?${params}`, {
      errorMessage: 'Failed to fetch the previous cycle',
    })
    return {
      stats: {
        monthlyIncome: deobfuscateAmount(stats.monthlyIncome),
        monthlyInflow: deobfuscateAmount(stats.monthlyInflow),
        monthlyExpenses: deobfuscateAmount(stats.monthlyExpenses),
      },
      categories: categories.map(({ name, netChange }) => ({ name, netChange: deobfuscateAmount(netChange) })),
      monthlyCategoryBreakdown: monthlyCategoryBreakdown.map(item => ({ ...item, amount: deobfuscateAmount(item.amount) })),
    }
  }, { signal })
}
