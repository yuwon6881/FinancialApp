import React from 'react'
import { cn } from '../../lib/utils'
import { Skeleton } from './Skeleton'
import {
  CardSkeleton,
  ReportsHeaderSkeleton,
  RewardsPoolSkeleton,
  RecurringHeaderSkeleton,
  BillCycleCardSkeleton,
  ReportBucketsSkeleton,
  ReportResultSkeleton,
  ReportSpendingSkeleton,
  CommitmentPoolSkeleton,
  CommitmentsCycleSkeleton,
  RewardsListSkeleton,
  CycleCalendarSkeleton,
  LoansSectionSkeleton,
} from './skeletons/FeatureSkeletons'
import { insightsSectionOf } from '../../lib/appLocation'
import { panelClass } from './panelStyles'
import { PageHeader } from './PageHeader'
import { AccountsPageSkeleton, BudgetSkeleton, SettingsPageSkeleton } from './skeletons/SettingsPageSkeletons'
import { InvestmentPageSkeleton, VaultPageSkeleton } from './skeletons/WealthPageSkeletons'
import { ForecastPageSkeleton } from './skeletons/ForecastPageSkeleton'
import { EmergencyFundPageSkeleton } from './skeletons/EmergencyFundPageSkeleton'

const LedgerToolbarSkeleton: React.FC = () => (
  <PageHeader
    title={<Skeleton className="h-7 w-32 sm:h-[34px] sm:w-40" />}
    titleActions={<Skeleton className="h-13 w-44 rounded-full lg:h-11" />}
    actionsClassName="hidden sm:flex"
    actions={<><Skeleton className="h-11 w-28 rounded-full lg:h-9" /><Skeleton className="h-11 w-36 rounded-full lg:h-9" /></>}
  />
)

const LedgerFilterSkeleton: React.FC = () => (
  <div className="flex flex-wrap gap-2 py-2">
    <Skeleton className="h-11 min-w-36 flex-1 rounded-full" />
    <Skeleton className="h-11 w-11 rounded-full max-sm:block sm:hidden" />
    <Skeleton className="h-11 w-11 rounded-full lg:w-24" />
  </div>
)

const ListRowSkeleton: React.FC = () => (
  <div className="flex min-w-0 items-center gap-3 px-4 py-3.5">
    <Skeleton className="size-10 shrink-0 rounded-control" />
    <div className="min-w-0 flex-1 space-y-2">
      <Skeleton className="h-3.5 w-40 max-w-full" />
      <Skeleton className="h-3 w-24 max-w-full" />
    </div>
    <Skeleton className="h-3.5 w-16 shrink-0" />
  </div>
)

const DraftRowSkeleton: React.FC = () => (
  <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 rounded-2xl border border-border/60 bg-card p-3 shadow-xs sm:gap-x-3 sm:p-4">
    <Skeleton className="size-11 shrink-0 rounded-xl sm:size-9" />
    <div className="min-w-0 space-y-1.5">
      <Skeleton className="h-4 w-40 max-w-full" />
      <div className="flex flex-wrap items-center gap-1.5">
        <Skeleton className="h-5 w-20 rounded-md" />
        <Skeleton className="h-4 w-20 rounded-md" />
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-5 w-16 rounded-full" />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Skeleton className="h-5 w-24 rounded-md" />
        <Skeleton className="h-4 w-16" />
      </div>
    </div>
    <Skeleton className="h-4 w-16 max-w-full self-center" />
  </div>
)

export type PageSkeletonVariant = 'dashboard' | 'reports' | 'ledger' | 'recurring' | 'wishlist' | 'drafts' | 'settings' | 'budget' | 'budget-categories' | 'accounts' | 'loans' | 'investments' | 'documents' | 'forecast' | 'emergency-fund'

const PanelSkeleton = ({ height = 'h-40' }: { height?: string }) => (
  <div className={`${panelClass} p-5`}>
    <Skeleton className="h-4 w-40" />
    <Skeleton className={cn('mt-5 w-full rounded-xl', height)} />
  </div>
)

interface CycleSkeletonProps {
  variant: PageSkeletonVariant
  fullPage?: boolean
  goalsTab?: 'commitments' | 'rewards'
  /** Drafts live on this device, so their number is known before the page is. */
  draftCount?: number
}

export const CycleSkeleton: React.FC<CycleSkeletonProps> = ({ variant, fullPage = false, goalsTab = 'commitments', draftCount = 1 }) => {
  if (variant === 'dashboard') {
    // Mirrors Today's layout -- title, hero, plan tiles beside the reward and bills column -- so
    // the page settles into place rather than reflowing when the data lands.
    return (
      <div data-testid="dashboard-skeleton" className="@container space-y-8">
        <div className="space-y-2.5 pt-1"><Skeleton className="h-8 w-32" /><Skeleton className="h-4 w-60 max-w-full" /></div>
        <div className={cn(panelClass, 'flex flex-col gap-6 p-5 sm:p-7 @xl:flex-row @xl:items-end @xl:justify-between')}>
          <div className="space-y-3"><Skeleton className="h-4 w-28" /><Skeleton className="h-11 w-64 max-w-full @3xl:h-14 @3xl:w-80" /></div>
          <div className="flex items-center gap-4"><Skeleton className="size-16 rounded-full" /><div className="space-y-2"><Skeleton className="h-3.5 w-24" /><Skeleton className="h-4 w-28" /><Skeleton className="h-3 w-40" /></div></div>
        </div>
        <div className="grid gap-8 @4xl:grid-cols-12 @4xl:gap-6">
          <div className="space-y-3 @4xl:col-span-8">
            <Skeleton className="h-5 w-32" />
            <div className="grid gap-3 @lg:grid-cols-2">
              {Array.from({ length: 6 }, (_, index) => (
                <div key={index} className={cn(panelClass, 'space-y-2.5 p-5')}><Skeleton className="h-3.5 w-32" /><Skeleton className="h-6 w-36" /><Skeleton className="h-3 w-44 max-w-full" /></div>
              ))}
            </div>
          </div>
          <div className="grid content-start gap-6 @2xl:grid-cols-2 @4xl:col-span-4 @4xl:grid-cols-1 @4xl:pt-14">
            <CardSkeleton />
            <PanelSkeleton height="h-48" />
          </div>
        </div>
      </div>
    )
  }

  if (variant === 'reports') {
    // Mirrors Insights, which shows one of its three sections: the address says which.
    const section = insightsSectionOf(window.location.search)
    return (
      <div data-testid="reports-skeleton" data-section={section} className="@container space-y-8">
        <ReportsHeaderSkeleton />
        {section === 'overview' && <><ReportResultSkeleton /><ReportBucketsSkeleton /></>}
        {section === 'spending' && <><ReportSpendingSkeleton /><CycleCalendarSkeleton /></>}
        {section === 'trends' && (
          <div className="grid gap-8 @4xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @4xl:gap-6">
            {['h-104', 'h-96'].map(height => (
              <div key={height} className="space-y-3">
                <div className="space-y-2"><Skeleton className="h-5 w-40" /><Skeleton className="h-3.5 w-48" /></div>
                <PanelSkeleton height={height} />
              </div>
            ))}
          </div>
        )}
      </div>
    )
  }

  if (variant === 'ledger') {
    return (
      <div data-testid="ledger-skeleton" className="space-y-6 w-full min-w-0 overflow-hidden">
        <LedgerToolbarSkeleton />
        <LedgerFilterSkeleton />
        <div className="min-w-0 divide-y divide-border/60 overflow-hidden rounded-panel border border-border/70 bg-card">
          {[1, 2, 3, 4, 5, 6].map(i => <ListRowSkeleton key={i} />)}
        </div>
        <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-border/60 bg-card p-4 sm:flex-row"><Skeleton className="h-4 w-48" /><div className="flex gap-2"><Skeleton className="h-8 w-20 rounded-lg" /><Skeleton className="h-8 w-24 rounded-lg" /><Skeleton className="h-8 w-20 rounded-lg" /></div></div>
      </div>
    )
  }

  if (variant === 'loans') {
    return (
      <div data-testid="loans-skeleton" className="space-y-6">
        <RecurringHeaderSkeleton loans />
        <LoansSectionSkeleton />
      </div>
    )
  }

  if (variant === 'recurring') {
    return (
      <div data-testid="recurring-skeleton" className="space-y-6">
        <RecurringHeaderSkeleton />
        <BillCycleCardSkeleton />
        <div className="hidden items-center justify-between gap-3 lg:flex">
          <div className="flex min-w-0 gap-1.5 overflow-hidden">{[1, 2, 3, 4, 5].map(i => <Skeleton key={i} className="h-9 w-20 shrink-0 rounded-full" />)}</div>
          <Skeleton className="h-10 w-52 rounded-full" />
        </div>
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(20rem,24rem)]">
          <div className="min-w-0">
            <div className="flex h-8 items-center px-1 lg:h-7 lg:items-start"><Skeleton className="h-4 w-28" /></div>
            <div data-skeleton="bill-list" className="divide-y divide-border/60 rounded-panel border border-border/60 bg-card">
              {[1, 2, 3, 4, 5, 6].map(i => (
                <div key={i} className="flex items-center gap-3 px-4 py-3">
                  <Skeleton className="size-9 shrink-0 rounded-full" />
                  <div className="min-w-0 flex-1 space-y-1.5"><Skeleton className="h-4 w-32" /><Skeleton className="h-3 w-24" /></div>
                  <Skeleton className="h-4 w-16" />
                </div>
              ))}
            </div>
          </div>
          <div className="hidden space-y-4 rounded-panel border border-border/60 bg-card p-5 xl:block">
            <div className="flex items-center gap-3"><Skeleton className="size-10 rounded-full" /><Skeleton className="h-5 w-32" /></div>
            <Skeleton className="h-8 w-36" />
            {[1, 2, 3, 4].map(row => <div key={row} className="flex justify-between gap-3"><Skeleton className="h-3 w-20" /><Skeleton className="h-3 w-28" /></div>)}
          </div>
        </div>
      </div>
    )
  }

  if (variant === 'wishlist') {
    return (
      <div data-testid="wishlist-skeleton" className="@container space-y-5">
        {fullPage && (
          <PageHeader
            title={<Skeleton className="h-7 w-36 sm:h-[34px]" />}
            titleActions={<Skeleton className="h-11 w-32 rounded-full lg:h-9" />}
            actionsClassName="hidden lg:flex"
            actions={goalsTab === 'commitments' && <Skeleton className="h-9 w-40 rounded-full" />}
          />
        )}
        <div className="grid min-w-0 items-start gap-5 @5xl:grid-cols-[minmax(0,1fr)_22rem] @5xl:gap-6">
          <div className="space-y-3 @5xl:col-start-2 @5xl:row-start-1">
            {goalsTab === 'commitments' ? <CommitmentsCycleSkeleton /> : <RewardsPoolSkeleton />}
          </div>
          <div className="min-w-0 @5xl:col-start-1 @5xl:row-start-1">
            {goalsTab === 'commitments' ? <CommitmentPoolSkeleton /> : <RewardsListSkeleton />}
          </div>
        </div>
      </div>
    )
  }

  if (variant === 'settings') return <SettingsPageSkeleton />
  if (variant === 'budget' || variant === 'budget-categories') return <BudgetSkeleton categories={variant === 'budget-categories'} />
  if (variant === 'accounts') return <AccountsPageSkeleton />
  if (variant === 'investments') return <InvestmentPageSkeleton />
  if (variant === 'documents') return <VaultPageSkeleton />
  if (variant === 'forecast') return <ForecastPageSkeleton />
  if (variant === 'emergency-fund') return <EmergencyFundPageSkeleton />

  return (
    <section data-testid="drafts-skeleton" className="max-w-5xl space-y-4 sm:space-y-5" aria-label="Loading draft transactions">
      <PageHeader
        title={<Skeleton className="h-7 w-36 sm:h-[34px]" />}
        titleActionsAtEnd
        titleActions={<Skeleton className="h-11 w-28 rounded-full lg:h-9" />}
        description={draftCount > 1 && <Skeleton className="h-5 w-64 max-w-full" />}
      />
      {draftCount > 1 && (
        <div className={cn(panelClass, 'flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3.5 sm:px-5')}>
          <div className="mr-auto space-y-1"><Skeleton className="h-4 w-20" /><Skeleton className="h-7 w-28" /></div>
          <Skeleton className="h-4 w-20" /><Skeleton className="h-4 w-24" />
        </div>
      )}
      <div className="space-y-3">
        {Array.from({ length: Math.min(4, Math.max(1, draftCount)) }, (_, i) => <DraftRowSkeleton key={i} />)}
      </div>
    </section>
  )
}
