import { Button } from './ui/Button'
import { AskAiButton } from './ui/AskAiButton'
import React from 'react'
import { ChartNoAxesCombined } from 'lucide-react'
import type { AppTab, DashboardData, RecurringPayment, SavingsGoal, SavingsGoalFundingBucket, Transaction, WishlistItem } from '../types'
import { useAppPrefs } from '../contexts/AppContext'
import type { InsightsSection } from '../lib/appLocation'
import { formatDateForApi, getCurrentCycleYearAndMonth, getCycleProgress, getCycleRangeDates, getPreviousCycle, MONTH_NAMES } from '../lib/cycle'
import { CycleSkeleton } from './ui/CycleSkeleton'
import { useDashboardView } from './dashboard/useDashboardView'
import { TrendLineChart } from './dashboard/TrendLineChart'
import { CycleCalendar } from './dashboard/CycleCalendar'
import { getCategoryLimitCardId } from './dashboard/types'
import { useHighlightedElement } from './ui/useHighlightedElement'
import { useFinancialToday } from '../lib/useFinancialToday'
import { splitBucketMoves } from '../lib/bucketMoves'
import { calculateGrowthMetric, calculateStabilityMetric } from '../lib/financialPlanMetrics'
import { buildBillTimelineModel } from '../lib/billTimeline'
import { isReportableOutflow } from '../lib/transactionReportSemantics'
import { PageHeader } from './ui/PageHeader'
import { CycleBillsLine } from './reports/CycleBillsLine'
import { CycleReportHero } from './reports/CycleReportHero'
import { BucketsSection } from './reports/BucketsSection'
import { SpendingSection } from './reports/SpendingSection'

interface ReportsViewProps {
  /** Which third of the page the address names. */
  section?: InsightsSection
  dashboardData: DashboardData | null
  transactions: Transaction[]
  recurringPayments?: RecurringPayment[]
  wishlist?: WishlistItem[]
  savingsGoals?: SavingsGoal[]
  hideBalanceAmounts: boolean
  onNavigate?: (tab: AppTab) => void
  onNavigateToAccounts?: (target?: string | null) => void
  onNavigateToLedger?: (options: {
    category?: string | null
    date?: string | null
    startDate?: string | null
    endDate?: string | null
    txType?: 'inflow' | 'outflow' | null
    range?: 'monthly' | '3month' | '6month' | 'yearly'
    highlightedTxId?: string | null
    showAllCycles?: boolean
  }) => void
  isCurrentCycle?: boolean
  isSwitchingCycle?: boolean
  onViewCycleSummary?: (monthIndex: number, year: number) => void
  onExplainWithAi?: (cycleKey: string) => void
  /** Section id arrived at from another tab; scrolled to and briefly highlighted. */
  highlightedSection?: string | null
  /** Optional category card to highlight inside the arrived-at category-limits section. */
  highlightedCategory?: string | null
  onClearHighlightedSection?: () => void
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  section = 'overview',
  dashboardData,
  transactions,
  recurringPayments,
  wishlist = [],
  savingsGoals = [],
  hideBalanceAmounts,
  onNavigate = () => undefined,
  onNavigateToAccounts,
  onNavigateToLedger,
  isCurrentCycle = true,
  isSwitchingCycle = false,
  onViewCycleSummary,
  onExplainWithAi,
  highlightedSection = null,
  highlightedCategory = null,
  onClearHighlightedSection,
}) => {
  const prefs = useAppPrefs()
  const hideSensitive = prefs.maskPassiveFinancialFigures ?? prefs.hideSensitive
  const highlightTargetId = highlightedCategory
    ? getCategoryLimitCardId(highlightedCategory)
    : highlightedSection
      ? `report-section-${highlightedSection}`
      : null
  useHighlightedElement(highlightTargetId, onClearHighlightedSection)
  const view = useDashboardView({
    dashboardData,
    wishlist,
    savingsGoals,
    hideSensitive,
    hideBalanceAmounts,
    isCurrentCycle,
  })

  // The end-of-cycle summary only makes sense for a cycle that has actually closed. A cycle still
  // running offers the one that closed last, so the recap can be read again without leaving it.
  // Reread at midnight, so a page left open past the end of a cycle offers the one that just closed.
  const today = useFinancialToday()
  const selectedMonthIndex = MONTH_NAMES.indexOf(view.activeSettings.selectedMonth) + 1
  const selectedCyclePhase = selectedMonthIndex > 0
    ? getCycleProgress(view.activeSettings.selectedYear, selectedMonthIndex, view.activeSettings.cycleDay, today).phase
    : null
  const selectedCycleEnded = selectedCyclePhase === 'ended'
  const openCycleSummary = () => {
    const current = getCurrentCycleYearAndMonth(view.activeSettings.cycleDay, today)
    const target = selectedCycleEnded
      ? { year: view.activeSettings.selectedYear, monthIndex: selectedMonthIndex }
      : getPreviousCycle(current.year, current.monthIndex)
    onViewCycleSummary?.(target.monthIndex, target.year)
  }
  const reportTransactions = React.useMemo(
    () => transactions.filter(transaction => !transaction.isPendingDelete),
    [transactions],
  )
  const cycleTransactions = React.useMemo(() => {
    if (selectedMonthIndex === 0) return []
    const { start, end } = getCycleRangeDates(view.activeSettings.selectedYear, selectedMonthIndex, view.activeSettings.cycleDay)
    const [startKey, endKey] = [formatDateForApi(start), formatDateForApi(end)]
    return reportTransactions.filter(({ date }) => date.slice(0, 10) >= startKey && date.slice(0, 10) <= endKey)
  }, [reportTransactions, selectedMonthIndex, view.activeSettings.cycleDay, view.activeSettings.selectedYear])
  const selectedCycleRecurring = React.useMemo(() => buildBillTimelineModel({
    activeRecurringPayments: view.activeRecurring,
    allPayments: recurringPayments,
    transactions: reportTransactions,
    selectedMonth: view.activeSettings.selectedMonth,
    selectedYear: view.activeSettings.selectedYear,
    cycleDay: view.activeSettings.cycleDay,
  }).processedPayments, [
    recurringPayments,
    reportTransactions,
    view.activeRecurring,
    view.activeSettings.cycleDay,
    view.activeSettings.selectedMonth,
    view.activeSettings.selectedYear,
  ])

  const largestExpenseTransaction = React.useMemo(() => {
    const insights = dashboardData?.cycleSummaryInsights
    const amount = insights?.largestExpenseAmount
    if (amount == null) return undefined
    // Of two alike, the later one is the one the figures name.
    return cycleTransactions.reduce<Transaction | undefined>((latest, transaction) =>
      isReportableOutflow(transaction) &&
      Math.abs(Math.abs(transaction.amount) - Math.abs(amount)) < 0.005 &&
      (transaction.description || '') === (insights?.largestExpenseDescription || '') &&
      (!latest || transaction.date.slice(0, 10) > latest.date.slice(0, 10)) ? transaction : latest, undefined)
  }, [cycleTransactions, dashboardData?.cycleSummaryInsights])

  const growth = view.categories.find(category => category.name === 'Growth')
  const growthMetric = calculateGrowthMetric(growth, view.pendingDeductionsByCategory.Growth ?? 0, growth
    && splitBucketMoves(growth, cycleTransactions).find(move => move.kind === 'corrections')?.amount)

  const historicalStabilityTarget = dashboardData?.stats?.stabilityTargetAtCycleClose
  const stabilityMetric = historicalStabilityTarget == null ? view.stabilityMetric : calculateStabilityMetric(
    view.categories.find(category => category.name === 'Stability'),
    historicalStabilityTarget,
    view.pendingDeductionsByCategory.Stability ?? 0,
  )
  const currency = view.activeSettings.currency || 'USD'

  // The trend stops at today's cycle, so for a later one the figure above it does too: what is
  // already entered for the future is not on the line.
  const latestTrendPoint = selectedCyclePhase === 'upcoming'
    ? dashboardData?.last3TrendPoints?.at(-1)
    : undefined
  const trendCategories = latestTrendPoint
    ? view.categories.map(category => {
      const latestBalance = latestTrendPoint.balances?.[category.name as SavingsGoalFundingBucket]
        ?? (category.name === 'Growth' ? latestTrendPoint.balance : undefined)
      return latestBalance == null ? category : { ...category, remaining: latestBalance }
    })
    : view.categories

  if (isSwitchingCycle) return <CycleSkeleton variant="reports" />

  return (
    <div className="@container min-w-0 space-y-8">
      <PageHeader
        title="Insights"
        description={view.cycleLabel}
        titleActions={selectedMonthIndex > 0 && <>
          {onViewCycleSummary && (
            <Button
              variant="secondary"
              size="sm"
              onClick={openCycleSummary}
              aria-label={selectedCycleEnded ? 'View cycle summary' : 'View last cycle summary'}
            >
              <ChartNoAxesCombined className="size-3.5" aria-hidden="true" />
              {selectedCycleEnded ? 'Summary' : 'Last cycle summary'}
            </Button>
          )}
          {onExplainWithAi && (
            <AskAiButton
              label="Explain this cycle"
              ariaLabel="Explain this cycle with Ask AI"
              onClick={() => onExplainWithAi(`${view.activeSettings.selectedYear}-${String(selectedMonthIndex).padStart(2, '0')}`)}
            />
          )}
        </>}
      />

      {section === 'overview' && <>
        <div className="space-y-3">
          <CycleReportHero
            stats={view.stats}
            insights={dashboardData?.cycleSummaryInsights}
            stabilitySpent={view.categories.find(category => category.name === 'Stability')?.spent}
            hasEnded={selectedCycleEnded}
            currency={currency}
            isMasked={hideSensitive}
            formatSensitive={view.formatSensitive}
            onNavigateToLedger={onNavigateToLedger}
            onSelectLargestExpense={largestExpenseTransaction ? () => onNavigateToLedger?.({ highlightedTxId: largestExpenseTransaction.id }) : undefined}
          />
          <CycleBillsLine bills={selectedCycleRecurring} onOpen={() => onNavigate('recurring')} />
        </div>

        <BucketsSection
          categories={view.categories}
          isCurrentCycle={isCurrentCycle}
          isUpcomingCycle={selectedCyclePhase === 'upcoming'}
          cycleLabel={view.cycleLabel}
          pendingDeductionsByCategory={view.pendingDeductionsByCategory}
          savingsGoals={savingsGoals}
          cycleTransactions={cycleTransactions}
          stabilityRecovery={dashboardData?.stabilityRecovery}
          currency={currency}
          amountsMasked={view.areBalanceAmountsMasked}
          formatCurrency={view.formatCurrency}
          formatSensitive={view.formatSensitive}
          growthMetric={growthMetric}
          essentialsMetric={view.essentialsMetric}
          stabilityMetric={stabilityMetric}
          targetStabilityFund={historicalStabilityTarget ?? view.activeSettings.targetStabilityFund}
          onNavigateToAccounts={onNavigateToAccounts}
          onNavigateToLedger={onNavigateToLedger}
          onNavigate={onNavigate}
        />
      </>}

      {section === 'spending' && <>
        <SpendingSection
          dashboardData={dashboardData}
          selectedYear={view.activeSettings.selectedYear}
          limits={view.categoryLimitProgress}
          formatSensitive={view.formatSensitive}
          onNavigateToLedger={onNavigateToLedger}
          onNavigate={onNavigate}
          highlightedCategory={highlightedCategory}
        />

        <CycleCalendar
          selectedMonth={view.activeSettings.selectedMonth}
          selectedYear={view.activeSettings.selectedYear}
          cycleDay={view.activeSettings.cycleDay}
          transactions={reportTransactions}
          recurringPayments={view.activeRecurring}
          formatNet={view.formatCompactSensitive}
          hideSensitive={hideSensitive}
          onSelectDate={date => onNavigateToLedger?.({ date })}
          onSelectWeek={week => onNavigateToLedger?.({
            startDate: week.startDate,
            endDate: week.endDate,
            txType: 'outflow',
          })}
        />
      </>}

      {section === 'trends' && (
        <TrendLineChart
          dashboardData={dashboardData}
          categories={trendCategories}
        />
      )}
    </div>
  )
}
