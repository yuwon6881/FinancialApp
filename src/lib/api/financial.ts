import type { DashboardCore, DashboardInsights, TrendPoint } from '../../types'
import type {
  WireActiveRecurringPayment,
  WireCategoryBreakdown,
  WireCategorySummary,
  WireDashboardData,
  WireDashboardInsights,
  WirePendingNotification,
  WireTrendPoint,
} from '../apiTypes'
import { deobfuscateActiveRecurringPayment, deobfuscateAmount, obfuscateAmount } from './amounts'
import { cachedGet, freshCached, invalidateCache, jsonBody, request, requestVoid } from './client'

/** Optional insight money field: absent and null both mean "not known", never zero. */
const optionalInsightAmount = (value: string | number | null | undefined): number | undefined =>
  value == null ? undefined : deobfuscateAmount(value)

const deobfuscateNotification = <T extends WirePendingNotification>(notification: T) => ({
  ...notification,
  amount: deobfuscateAmount(notification.amount),
  paidAmount: notification.paidAmount === undefined ? undefined : deobfuscateAmount(notification.paidAmount),
})

const readTrendPoint = (point: WireTrendPoint): TrendPoint => ({
  ...point,
  balance: deobfuscateAmount(point.balance),
  // Left absent when the server did not send them: an unknown balance is not an empty bucket.
  balances: point.balances && Object.fromEntries(
    Object.entries(point.balances).map(([bucket, amount]) => [bucket, deobfuscateAmount(amount)]),
  ) as TrendPoint['balances'],
})

export function fetchDashboard(
  month?: string,
  year?: number,
  signal?: AbortSignal,
  persistSelection = true,
  summaryOnly = false,
): Promise<DashboardCore> {
  const params = new URLSearchParams()
  if (month) params.append('month', month)
  if (year) params.append('year', year.toString())
  if (!persistSelection) params.append('persistSelection', 'false')
  // The recap needs what a plain summary leaves out: what the cycle took from the Stability fund.
  if (summaryOnly) {
    params.append('summaryOnly', 'true')
    params.append('includeRecovery', 'true')
  }
  const query = params.size ? `?${params}` : ''
  const cycleKey = `dashboard:${month || ''}:${year || ''}`

  return cachedGet(`${cycleKey}:${persistSelection}:${summaryOnly}`, async () => {
    // The whole dashboard of that cycle, when a page has just loaded it, holds everything a summary does.
    const whole = summaryOnly && await freshCached<DashboardCore>(...wholeDashboardKeys(cycleKey))
    if (whole) return whole
    const data = await request<WireDashboardData>(`/financial/dashboard${query}`, {
      errorMessage: 'Failed to fetch dashboard data',
    })
    return mapDashboardCore(data, month, year)
  }, { signal })
}

/** The cache keys a cycle's whole dashboard can sit under. */
export const wholeDashboardKeys = (cycleKey: string) => [`${cycleKey}:true:false`, `${cycleKey}:false:false`]

/**
 * Wire -> domain mapping for the dashboard payload (mostly amount deobfuscation).
 *
 * Exported so /api/bootstrap can decode its embedded dashboard slice with exactly this
 * logic instead of a parallel copy; the bootstrap endpoint returns the same payload the
 * dashboard endpoint does, and this keeps that true on the client side too.
 */
export function mapDashboardCore(data: WireDashboardData, month?: string, year?: number): DashboardCore {
  return {
      ...data,
      setting: {
        ...data.setting,
        selectedMonth: month || data.setting.selectedMonth,
        selectedYear: year || data.setting.selectedYear,
        targetStabilityFund: deobfuscateAmount(data.setting.targetStabilityFund),
        planHistory: data.setting.planHistory?.map(({ target, ...revision }) => ({
          ...revision,
          target: deobfuscateAmount(target),
        })),
      },
      categories: (data.categories || []).map((category: WireCategorySummary) => ({
        ...category,
        target: deobfuscateAmount(category.target),
        incomeAllocated: deobfuscateAmount(category.incomeAllocated),
        budget: deobfuscateAmount(category.budget),
        netChange: deobfuscateAmount(category.netChange),
        spent: deobfuscateAmount(category.spent),
        remaining: deobfuscateAmount(category.remaining),
        accounts: (category.accounts || []).map(account => ({
          ...account,
          remaining: deobfuscateAmount(account.remaining),
        })),
      })),
      stats: {
        ...data.stats,
        totalBalance: deobfuscateAmount(data.stats.totalBalance),
        monthlyIncome: deobfuscateAmount(data.stats.monthlyIncome),
        monthlyInflow: deobfuscateAmount(data.stats.monthlyInflow),
        monthlyExpenses: deobfuscateAmount(data.stats.monthlyExpenses),
        activeRecurringTotal: deobfuscateAmount(data.stats.activeRecurringTotal),
        stabilityTargetAtCycleClose: optionalInsightAmount(data.stats.stabilityTargetAtCycleClose),
      },
      activeRecurringPayments: (data.activeRecurringPayments || []).map(
        (payment: WireActiveRecurringPayment) => deobfuscateActiveRecurringPayment(payment),
      ),
      trendPoints: (data.trendPoints || []).map(readTrendPoint),
      last3TrendPoints: (data.last3TrendPoints || []).map(readTrendPoint),
      last6TrendPoints: (data.last6TrendPoints || []).map(readTrendPoint),
      allTimeTrendPoints: (data.allTimeTrendPoints || []).map(readTrendPoint),
      pendingNotifications: (data.pendingNotifications || []).map(deobfuscateNotification),
      skippedBills: data.skippedBills?.map(deobfuscateNotification),
      monthlyCategoryBreakdown: (data.monthlyCategoryBreakdown || []).map((category: WireCategoryBreakdown) => ({
        ...category,
        amount: deobfuscateAmount(category.amount),
      })),
      todayPlanInsights: {
        unpaidRecurringCount: data.todayPlanInsights?.unpaidRecurringCount || 0,
        unpaidRecurringTotal: deobfuscateAmount(data.todayPlanInsights?.unpaidRecurringTotal),
        unpaidEssentialsTotal: deobfuscateAmount(data.todayPlanInsights?.unpaidEssentialsTotal),
        nonRecurringEssentialsSpent: deobfuscateAmount(data.todayPlanInsights?.nonRecurringEssentialsSpent),
        nonRecurringEssentialsDailyAverage: deobfuscateAmount(data.todayPlanInsights?.nonRecurringEssentialsDailyAverage),
        projectedEssentialsEndingBalance: deobfuscateAmount(data.todayPlanInsights?.projectedEssentialsEndingBalance),
      },
      stabilityRecovery: data.stabilityRecovery
        ? {
          isActive: Boolean(data.stabilityRecovery.isActive),
          target: deobfuscateAmount(data.stabilityRecovery.target),
          currentBalance: deobfuscateAmount(data.stabilityRecovery.currentBalance),
          outstandingShortfall: deobfuscateAmount(data.stabilityRecovery.outstandingShortfall),
          openingOutstanding: data.stabilityRecovery.openingOutstanding == null
            ? undefined
            : deobfuscateAmount(data.stabilityRecovery.openingOutstanding),
          openingOldestDate: data.stabilityRecovery.openingOldestDate ?? undefined,
          openingObligations: (data.stabilityRecovery.openingObligations ?? []).map(obligation => ({
            transactionId: obligation.transactionId,
            originalAmount: deobfuscateAmount(obligation.originalAmount),
            remainingAmount: deobfuscateAmount(obligation.remainingAmount),
            date: obligation.date ?? undefined,
            repaymentCycles: obligation.repaymentCycles,
          })),
          openingCorrections: data.stabilityRecovery.openingCorrections == null
            ? undefined
            : deobfuscateAmount(data.stabilityRecovery.openingCorrections),
          cycleKey: data.stabilityRecovery.cycleKey ?? '',
          paymentThisCycle: deobfuscateAmount(data.stabilityRecovery.paymentThisCycle),
          putBackThisCycle: deobfuscateAmount(data.stabilityRecovery.putBackThisCycle),
          dueThisCycle: deobfuscateAmount(data.stabilityRecovery.dueThisCycle),
          paymentNextCycle: deobfuscateAmount(data.stabilityRecovery.paymentNextCycle),
          isDeferred: Boolean(data.stabilityRecovery.isDeferred),
          status: data.stabilityRecovery.status ?? 'clear',
          estimatedCyclesLeft: data.stabilityRecovery.estimatedCyclesLeft || 0,
          estimatedClearCycleKey: data.stabilityRecovery.estimatedClearCycleKey ?? undefined,
          withdrawals: (data.stabilityRecovery.withdrawals ?? []).map(withdrawal => ({
            transactionId: withdrawal.transactionId,
            date: withdrawal.date,
            description: withdrawal.description ?? '',
            originCycleKey: withdrawal.originCycleKey,
            originalAmount: deobfuscateAmount(withdrawal.originalAmount),
            remainingAtStart: deobfuscateAmount(withdrawal.remainingAtStart),
            remainingAmount: deobfuscateAmount(withdrawal.remainingAmount),
            repaymentCycles: withdrawal.repaymentCycles,
            share: deobfuscateAmount(withdrawal.share),
          })),
          clearedAtTargetThisCycle: data.stabilityRecovery.clearedAtTargetThisCycle == null
            ? undefined
            : deobfuscateAmount(data.stabilityRecovery.clearedAtTargetThisCycle),
          recoveryFromDate: data.stabilityRecovery.recoveryFromDate ?? undefined,
          markedTotal: deobfuscateAmount(data.stabilityRecovery.markedTotal),
          repaidTotal: deobfuscateAmount(data.stabilityRecovery.repaidTotal),
          essentialsCommitted: deobfuscateAmount(data.stabilityRecovery.essentialsCommitted),
          rewardsCommitted: deobfuscateAmount(data.stabilityRecovery.rewardsCommitted),
          growthCommitted: data.stabilityRecovery.growthCommitted !== undefined ? deobfuscateAmount(data.stabilityRecovery.growthCommitted) : undefined,
          suggestedDraws: data.stabilityRecovery.suggestedDraws || [],
          planPoints: data.stabilityRecovery.planPoints?.map(point => ({
            effectiveAt: point.effectiveAt,
            target: deobfuscateAmount(point.target),
          })),
        }
        : undefined,
      categoryLimitProgress: (data.categoryLimitProgress || []).map(progress => ({
        ...progress,
        limit: deobfuscateAmount(progress.limit),
        spent: deobfuscateAmount(progress.spent),
        remaining: deobfuscateAmount(progress.remaining),
        pendingCommitted: deobfuscateAmount(progress.pendingCommitted),
        projectedSpend: deobfuscateAmount(progress.projectedSpend),
      })),
      recurringAccountShortfalls: (data.recurringAccountShortfalls || []).map(shortfall => ({
        ...shortfall,
        amount: deobfuscateAmount(shortfall.amount),
        accountBalance: deobfuscateAmount(shortfall.accountBalance),
        shortfall: deobfuscateAmount(shortfall.shortfall),
      })),
      ...(data.cycleSummaryInsights && {
        cycleSummaryInsights: {
          largestExpenseDescription: data.cycleSummaryInsights.largestExpenseDescription ?? undefined,
          // A cycle with no expenses sends these fields as JSON null rather than omitting them.
          // Running a null through deobfuscateAmount yields 0, which the insights card then
          // renders as a real "$0.00 per day" instead of "Unavailable".
          largestExpenseAmount: optionalInsightAmount(data.cycleSummaryInsights.largestExpenseAmount),
          biggestDayDate: data.cycleSummaryInsights.biggestDayDate ?? undefined,
          biggestDayTotal: optionalInsightAmount(data.cycleSummaryInsights.biggestDayTotal),
          avgDailySpend: optionalInsightAmount(data.cycleSummaryInsights.avgDailySpend),
          cycleLengthDays: data.cycleSummaryInsights.cycleLengthDays,
          velocityFirstHalf: optionalInsightAmount(data.cycleSummaryInsights.velocityFirstHalf),
          velocitySecondHalf: optionalInsightAmount(data.cycleSummaryInsights.velocitySecondHalf),
          noSpendDays: data.cycleSummaryInsights.noSpendDays,
          transactionCount: data.cycleSummaryInsights.transactionCount,
          committedSpend: deobfuscateAmount(data.cycleSummaryInsights.committedSpend),
          discretionarySpend: deobfuscateAmount(data.cycleSummaryInsights.discretionarySpend),
        }
      })
  }
}

export function fetchDashboardInsights(month?: string, year?: number, signal?: AbortSignal): Promise<DashboardInsights> {
  const params = new URLSearchParams()
  if (month) params.append('month', month)
  if (year) params.append('year', year.toString())
  const query = params.size ? `?${params}` : ''

  return cachedGet(`dashboard-insights:${month || ''}:${year || ''}`, async () => {
    const data = await request<WireDashboardInsights>(`/financial/dashboard/insights${query}`, {
      errorMessage: 'Failed to fetch dashboard insights',
    })
    return mapDashboardInsights(data)
  }, { signal })
}

/** Wire -> domain mapping for the insights payload. Shared with the bootstrap decoder. */
export function mapDashboardInsights(data: WireDashboardInsights): DashboardInsights {
  const mapBreakdown = (items: WireCategoryBreakdown[]) => (items || []).map(item => ({
    ...item,
    amount: deobfuscateAmount(item.amount),
  }))
  return {
    categoryLimitAverages: mapBreakdown(data.categoryLimitAverages ?? []),
    last3CategoryBreakdown: mapBreakdown(data.last3CategoryBreakdown),
    last6CategoryBreakdown: mapBreakdown(data.last6CategoryBreakdown),
    yearlyCategoryBreakdown: mapBreakdown(data.yearlyCategoryBreakdown),
    pastThreeMonthsRewardsAverage: deobfuscateAmount(data.pastThreeMonthsRewardsAverage),
    hasRewardsHistory: data.hasRewardsHistory,
    availableYears: data.availableYears || [new Date().getFullYear()],
  }
}

export async function fetchWalletBalance(signal?: AbortSignal): Promise<number> {
  const data = await request<{ totalBalance: string | number }>('/financial/wallet-balance', {
    signal,
    errorMessage: 'Failed to fetch wallet balance',
  })
  return deobfuscateAmount(data.totalBalance)
}

interface BudgetSettings {
  targetStabilityFund: number
  essentialsAlloc: number
  growthAlloc: number
  stabilityAlloc: number
  rewardsAlloc: number
  cycleDay: number
  darkMode?: boolean | null
  hideSensitive?: boolean
  currency?: string
  stabilityOverflowRedirect?: string
  /** When the user made the change (an offline save's queue time); the server bounds it. */
  effectiveAt?: string
}

/**
 * `seen` is the settings as they were when this save was made. With it the server keeps what another
 * device changed in the meantime and this save left alone.
 */
export async function updateSettings(settings: BudgetSettings, seen?: Partial<BudgetSettings>): Promise<void> {
  await requestVoid('/financial/settings', {
    method: 'PUT',
    ...jsonBody({
      ...settings,
      targetStabilityFund: obfuscateAmount(settings.targetStabilityFund),
      ...(typeof seen?.targetStabilityFund === 'number'
        ? { seen: { ...seen, targetStabilityFund: obfuscateAmount(seen.targetStabilityFund) } }
        : {}),
    }),
    errorMessage: 'Failed to update financial settings',
  })
  invalidateCache()
}

export async function updateDarkMode(darkMode: boolean | null): Promise<void> {
  await requestVoid('/financial/dark-mode', {
    method: 'PUT',
    ...jsonBody({ darkMode }),
    errorMessage: 'Failed to persist dark mode preference',
  })
  invalidateCache()
}

export async function updateHideSensitive(hideSensitive: boolean): Promise<void> {
  await requestVoid('/financial/hide-sensitive', {
    method: 'PUT',
    ...jsonBody({ hideSensitive }),
    errorMessage: 'Failed to persist hide sensitive preference',
  })
  invalidateCache()
}

// Persist which cycle the user has acknowledged an end-of-cycle summary for. A null/empty
// key clears the marker. Mirrors the dark-mode/hide-sensitive lightweight preference writers.
export async function updateSummarySeen(cycleKey: string | null): Promise<void> {
  await requestVoid('/financial/summary-seen', {
    method: 'PUT',
    ...jsonBody({ cycleKey }),
    errorMessage: 'Failed to persist end-of-cycle summary state',
  })
  invalidateCache()
}

export async function selectPeriod(selectedMonth: string, selectedYear: number): Promise<void> {
  await requestVoid('/financial/select-period', {
    method: 'POST',
    ...jsonBody({ selectedMonth, selectedYear }),
    errorMessage: 'Failed to select active period',
  })
  invalidateCache()
}
