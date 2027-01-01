import React from 'react'
import { BellRing, ChevronRight } from 'lucide-react'
import type { AppNavigationOptions } from '../lib/appLocation'
import type { DashboardData, SavingsGoal, WishlistItem, AppTab, InvestmentAllocationOverview, RecurringAccountShortfall } from '../types'
import { CycleSkeleton } from './ui/CycleSkeleton'
import { useAppPrefs } from '../contexts/AppContext'
import { CategoryWatchExceptionCard } from './dashboard/CategoryWatchExceptionCard'
import { useDashboardView } from './dashboard/useDashboardView'
import { Button } from './ui/Button'
import { PageHeader } from './ui/PageHeader'
import { getCycleProgress, MONTH_NAMES } from '../lib/cycle'
import { InvestmentPlanExceptionCard } from './dashboard/InvestmentPlanExceptionCard'
import { StabilityRecoveryExceptionCard } from './dashboard/StabilityRecoveryExceptionCard'
import { StabilityTargetClearedNotice } from './dashboard/StabilityTargetClearedNotice'
import { RecurringAccountShortfallCard } from './dashboard/RecurringAccountShortfallCard'
import { UnfundedCommitmentsCard } from './dashboard/UnfundedCommitmentsCard'
import { NoticeCard } from './ui/NoticeCard'
import { TodayHero } from './dashboard/TodayHero'
import { RewardGoalCard } from './dashboard/RewardGoalCard'
import { UpcomingBills } from './dashboard/UpcomingBills'
import { getDocumentRetentionReview } from '../lib/api/documents'
import { useFinancialCatchUpTick } from '../lib/financialCatchUpEvents'
import { useFinancialToday } from '../lib/useFinancialToday'
import { EMPTY_RETENTION_REVIEW } from '../lib/documentRetention'
import { VaultRetentionNotice } from './documents/VaultRetentionNotice'
import type { DocumentRetentionReview } from '../types'

interface DashboardViewProps {
  dashboardData: DashboardData | null
  account?: string
  onNavigate: (tab: AppTab, options?: AppNavigationOptions) => void
  hideSensitive?: boolean
  hideBalanceAmounts: boolean
  onToggleBalanceAmounts: () => void
  pendingNotificationCount: number
  onOpenNotifications: () => void
  wishlist?: WishlistItem[]
  savingsGoals?: SavingsGoal[]
  isSwitchingCycle?: boolean
  investmentAllocation?: InvestmentAllocationOverview | null
  /** Opens Reports focused on the category limit breakdown and, when supplied, its category card. */
  onNavigateToCategoryLimits?: (category: string) => void
  onNavigateToTransfer?: (shortfall?: RecurringAccountShortfall) => void
  onNavigateToAccounts?: (accountId: string) => void
  onNavigateToRecurring?: (recurringId: string) => void
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  dashboardData,
  account,
  onNavigate,
  hideSensitive: hideSensitiveProp,
  hideBalanceAmounts,
  onToggleBalanceAmounts,
  pendingNotificationCount,
  onOpenNotifications,
  wishlist = [],
  savingsGoals = [],
  isSwitchingCycle = false,
  investmentAllocation = null,
  onNavigateToCategoryLimits,
  onNavigateToTransfer,
  onNavigateToAccounts,
  onNavigateToRecurring,
}) => {
  const [retentionReview, setRetentionReview] = React.useState<DocumentRetentionReview>(EMPTY_RETENTION_REVIEW)
  // Documents filed or deleted on another device change what the retention notice asks for.
  const retentionCatchUpTick = useFinancialCatchUpTick(true, 'documents')
  React.useEffect(() => {
    let cancelled = false
    void getDocumentRetentionReview()
      .then(review => { if (!cancelled) setRetentionReview(review) })
      .catch(() => { if (!cancelled) setRetentionReview(EMPTY_RETENTION_REVIEW) })
    return () => { cancelled = true }
  }, [retentionCatchUpTick])
  const { hideSensitive: contextHideSensitive } = useAppPrefs()
  const hideSensitive = hideSensitiveProp ?? contextHideSensitive

  const view = useDashboardView({
    dashboardData,
    wishlist,
    savingsGoals,
    hideSensitive,
    hideBalanceAmounts,
  })

  const today = useFinancialToday()
  const cycleProgress = React.useMemo(() => {
    const monthIndex = MONTH_NAMES.indexOf(view.activeSettings.selectedMonth) + 1
    const safeMonthIndex = monthIndex > 0 ? monthIndex : today.getMonth() + 1
    return getCycleProgress(view.activeSettings.selectedYear || today.getFullYear(), safeMonthIndex, view.activeSettings.cycleDay || 28, today)
  }, [today, view.activeSettings.cycleDay, view.activeSettings.selectedMonth, view.activeSettings.selectedYear])

  if (isSwitchingCycle) {
    return <CycleSkeleton variant="dashboard" />
  }

  const currency = view.activeSettings.currency || 'USD'
  const openBill = onNavigateToRecurring ?? (() => onNavigate('recurring'))
  const hasOutstandingBills = view.activeRecurring.some(payment => payment.status === 'Pending' || payment.status === 'PartiallyPaid')
  const recovery = dashboardData?.stabilityRecovery

  return (
    <div className="@container space-y-8">
      <PageHeader
        title="Today"
        description={`Current cycle · ${formatCycleRange(view.cycleLabel)}`}
      />

      <TodayHero
        walletBalance={dashboardData?.stats.totalBalance ?? 0}
        currency={currency}
        isMasked={view.areBalanceAmountsMasked}
        hideSensitive={hideSensitive}
        hideBalanceAmounts={hideBalanceAmounts}
        onToggleBalanceAmounts={onToggleBalanceAmounts}
        cycle={cycleProgress}
      />

      {/* Exceptions only, worst first. A clear day draws nothing here -- not even the heading:
          the section hides itself in CSS once none of its notices rendered. */}
      <section aria-labelledby="attention-heading" className="attention-section space-y-3">
        <h2 id="attention-heading" className="flex items-center gap-2 text-section text-foreground">
          <span aria-hidden="true" className="size-2 rounded-full bg-amber-500" />
          Needs attention
        </h2>
        <div className="grid gap-3 @4xl:grid-cols-2 @4xl:[&>*:last-child:nth-child(odd)]:col-span-2">
          <RecurringAccountShortfallCard
            shortfalls={view.recurringAccountShortfalls}
            formatSensitive={view.formatSensitive}
            isBalanceHidden={view.areBalanceAmountsMasked}
            onTransferMoney={onNavigateToTransfer}
            onPayCard={onNavigateToAccounts}
            onNavigateToRecurring={openBill}
          />
          <UnfundedCommitmentsCard
            savingsGoals={savingsGoals}
            cycleDay={view.activeSettings.cycleDay || 28}
            formatSensitive={view.formatSensitive}
            onOpenCommitments={commitmentId => onNavigate('wishlist', {
              search: {
                section: 'commitments',
                commitment: commitmentId !== undefined ? String(commitmentId) : null,
                reward: null,
              },
            })}
          />
          {pendingNotificationCount > 0 && (
            <NoticeCard
              tone="attention"
              icon={<BellRing />}
              titleId="bill-review-heading"
              title={`${pendingNotificationCount} bill${pendingNotificationCount === 1 ? ' needs' : 's need'} review`}
              description="Confirm what was paid so the plan stays true to your accounts."
              actions={(
                <Button variant="primary" size="sm" onClick={onOpenNotifications}>
                  Review bills
                  <ChevronRight className="size-3.5" aria-hidden="true" />
                </Button>
              )}
            />
          )}
          <CategoryWatchExceptionCard
            items={view.categoryLimitProgress}
            formatSensitive={view.formatSensitive}
            isMasked={hideSensitive}
            onOpenCategoryLimits={category => (onNavigateToCategoryLimits ? onNavigateToCategoryLimits(category) : onNavigate('reports'))}
          />
          <StabilityRecoveryExceptionCard
            recovery={recovery}
            formatSensitive={view.formatSensitive}
            onOpenEmergencyFund={() => onNavigate('stability')}
          />
          <StabilityTargetClearedNotice
            recovery={recovery}
            cycleKey={`${view.activeSettings.selectedYear}-${view.activeSettings.selectedMonth}`}
            account={account}
            formatSensitive={view.formatSensitive}
            onChangeTarget={() => onNavigate('budget')}
          />
          <InvestmentPlanExceptionCard allocation={investmentAllocation} hideSensitive={hideSensitive} onNavigate={onNavigate} />
          <VaultRetentionNotice review={retentionReview} onOpenVault={() => onNavigate('documents')} />
        </div>
      </section>

      {(view.wishlistGoal || hasOutstandingBills) && (
        <div className={`grid grid-cols-1 items-start gap-6${view.wishlistGoal && hasOutstandingBills ? ' @3xl:grid-cols-2' : ''}`}>
          {view.wishlistGoal && (
            <RewardGoalCard
              goal={view.wishlistGoal}
              currency={currency}
              hideSensitive={hideSensitive}
              onOpen={() => onNavigate('wishlist', { search: { section: 'rewards', commitment: null } })}
            />
          )}
          <UpcomingBills
            payments={view.activeRecurring}
            currency={currency}
            hideSensitive={hideSensitive}
            onOpenBill={openBill}
            onOpenAll={() => onNavigate('recurring', { search: { section: 'recurring', loan: null } })}
          />
        </div>
      )}
    </div>
  )
}

/** "Jul 28th ~ Aug 27th, 2026" → "Jul 28 – Aug 27, 2026": the ordinals and tilde are the API's. */
function formatCycleRange(label: string): string {
  return label.replace(/(\d+)(st|nd|rd|th)\b/g, '$1').replace(/\s*~\s*/, ' – ')
}
