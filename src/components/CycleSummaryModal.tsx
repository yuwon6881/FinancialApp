import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowDownRight,
  ArrowUpRight,
  ChartNoAxesCombined,
  FileBarChart,
  Gauge,
  LoaderCircle,
  TrendingDown,
  TrendingUp,
  Wallet,
  Zap,
} from 'lucide-react'
import type { DashboardData, Loan, Transaction, WishlistItem } from '../types'
import { useAppPrefs } from '../contexts/AppContext'
import { getCategoryBadgeClass } from '../lib/categoryColors'
import { buildCycleSummary, formatRate, savingsRatePointChange } from '../lib/cycleSummary'
import { BottomSheet } from './ui/BottomSheet'
import { Button } from './ui/Button'
import { InfoHint } from './ui/InfoHint'
import { CycleActivitySections, Section, StabilityFundSection } from './cycle-summary/CycleActivitySections'
import { InsightCard, StatTile } from './cycle-summary/CycleSummaryCards'
import { changeTone } from '../lib/cycleSummaryTone'
import { Badge } from './ui/Badge'
import { Meter } from './ui/Meter'
import { RecapStory, type RecapStep } from './cycle-summary/RecapStory'

interface CycleSummaryModalProps {
  isOpen: boolean
  onClose: () => void
  data: DashboardData | null
  previousData: DashboardData | null
  isLoading: boolean
  loadError: string | null
  wishlist: WishlistItem[]
  transactions?: Transaction[]
  loans?: Loan[]
  monthIndex: number
  year: number
  cycleDay: number
  variant: 'auto' | 'manual'
  onViewLedger?: () => void
  onRetry?: () => void
}

export function CycleSummaryModal({
  isOpen,
  onClose,
  data,
  previousData,
  isLoading,
  loadError,
  wishlist,
  transactions,
  loans = [],
  monthIndex,
  year,
  cycleDay,
  variant,
  onViewLedger,
  onRetry,
}: CycleSummaryModalProps) {
  const prefs = useAppPrefs()
  const { formatSensitive } = prefs
  const hideSensitive = prefs.maskPassiveFinancialFigures ?? prefs.hideSensitive
  const headingRef = useRef<HTMLDivElement>(null)
  const summary = useMemo(
    () => data ? buildCycleSummary(data, previousData, wishlist, year, monthIndex, cycleDay, transactions, loans) : null,
    [data, previousData, wishlist, year, monthIndex, cycleDay, transactions, loans],
  )

  const [stepId, setStepId] = useState('net')
  // Every opening, and every other cycle, starts the story from the top.
  useEffect(() => { if (isOpen) setStepId('net') }, [isOpen, monthIndex, year])

  const savingsRateChange = savingsRatePointChange(summary?.savingsRate ?? null, summary?.previousSavingsRate ?? null)

  const showsRecap = !isLoading && summary != null && summary.hasActivity
  const dismissButton = (
    <Button variant="tertiary" size="sm" onClick={onClose}>
      {variant === 'auto' ? 'Got it' : 'Close'}
    </Button>
  )
  const closeActions = (
    <>
      {onViewLedger && summary?.hasActivity && (
        <Button variant="secondary" size="sm" onClick={onViewLedger}>
          View ledger
        </Button>
      )}
      <Button variant="primary" size="sm" onClick={onClose}>
        {variant === 'auto' ? 'Got it' : 'Close'}
      </Button>
    </>
  )

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      maxWidthClassName="max-w-3xl"
      panelClassName="scroll-pb-20"
      initialFocusRef={headingRef}
      ariaLabel="Cycle summary"
      title={
        <div ref={headingRef} tabIndex={-1} className="flex items-center gap-2.5 outline-none">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-accent-ink">
            <ChartNoAxesCombined className="size-4" />
          </span>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-foreground sm:text-base">
              {variant === 'auto' ? 'Your cycle wrapped up' : 'Cycle summary'}
            </div>
            {summary && <div className="truncate text-xs font-medium text-muted-foreground">{summary.cycleLabel}</div>}
          </div>
        </div>
      }
      // The recap carries its own action row; the footer is only for the states that have no recap.
      footer={showsRecap ? undefined : (
        <div className="flex gap-2 sm:justify-end">{closeActions}</div>
      )}
    >
      {isLoading ? (
        <div className="flex min-h-64 flex-col items-center justify-center gap-3 p-8 text-center text-xs text-muted-foreground">
          <LoaderCircle className="size-5 animate-spin text-accent-ink" />
          Loading cycle summary…
        </div>
      ) : !summary ? (
        <div className="flex min-h-64 flex-col items-center justify-center px-6 py-10 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-surface-2 text-muted-foreground">
            <FileBarChart className="size-6" />
          </span>
          <h3 className="mt-4 text-subsection text-foreground">Summary unavailable</h3>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
            {loadError || 'Could not load this cycle. Please close the summary and try again.'}
          </p>
          {onRetry && (
            <Button variant="secondary" size="sm" onClick={onRetry} className="mt-4">
              Retry
            </Button>
          )}
        </div>
      ) : !summary.hasActivity ? (
        <div className="flex min-h-64 flex-col items-center justify-center px-6 py-10 text-center">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
            <FileBarChart className="size-6" />
          </span>
          <h3 className="mt-4 text-subsection text-foreground">No activity recorded</h3>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
            This cycle has no cash activity, bill updates, or claimed rewards to summarize.
          </p>
        </div>
      ) : (
        (() => {
          // The recap as a short story, one chapter at a time: the bottom line first, then the
          // buckets, the guides, how it compares, the moments, and where the money went.
          const steps: RecapStep[] = [
            { id: 'net', title: 'The bottom line', node: (
          <div className="grid gap-3 sm:grid-cols-[1.25fr_1fr]">
            <div className={`rounded-2xl border p-4 sm:p-5 ${summary.positive ? 'border-emerald-500/20 bg-emerald-500/5' : 'border-orange-500/20 bg-orange-500/5'}`}>
              <div className="flex items-center gap-1.5 text-label font-medium text-muted-foreground">
                {summary.positive ? <TrendingUp className="size-3.5 text-emerald-600 dark:text-emerald-400" /> : <TrendingDown className="size-3.5 text-muted-foreground" />}
                Net cash flow
              </div>
              <div className={`mt-2 text-display tabular-nums sm:text-hero ${summary.positive ? 'text-emerald-600 dark:text-emerald-400' : 'text-foreground'}`}>
                {summary.net < 0 ? '−' : '+'}{formatSensitive(Math.abs(summary.net))}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{summary.positive ? 'Left after spending' : 'Spent beyond inflow'}</p>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-1">
              <StatTile icon={<ArrowDownRight className="size-3.5 text-emerald-500" />} label="In" value={formatSensitive(summary.inflow)} />
              <StatTile icon={<ArrowUpRight className="size-3.5 text-muted-foreground" />} label="Out" value={formatSensitive(summary.expenses)} />
              {/* Only when it differs from total inflow: the savings rate divides by income, not
                  by everything that came in, and with refunds or transfers in the mix the two
                  figures disagree. Showing just "In" left that rate impossible to reconcile. */}
              {Math.abs(summary.income - summary.inflow) > 0.005 && (
                <StatTile className="col-span-2 sm:col-span-1" icon={<Wallet className="size-3.5 text-muted-foreground" />} label="Income" value={formatSensitive(summary.income)} />
              )}
            </div>
          </div>
            ) },
            { id: 'buckets', title: 'Your buckets', node: (
          <Section bare title="Envelopes">
            <div className="grid gap-3 sm:grid-cols-2">
              {summary.envelopes.map(envelope => (
                <div key={envelope.name} className="rounded-control inset-group p-3.5">
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-caption font-semibold text-foreground">{envelope.name}</span>
                    {envelope.overspent && (
                      <Badge tone="urgent">
                        Overspent
                      </Badge>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    <div className="flex flex-col gap-0.5 rounded-lg bg-muted dark:bg-card px-2.5 py-2">
                      <span className="text-label font-medium text-muted-foreground">Allocated</span>
                      <span className="truncate text-caption font-semibold text-foreground">{formatSensitive(envelope.allocated)}</span>
                    </div>
                    <div className="flex flex-col gap-0.5 rounded-lg bg-muted dark:bg-card px-2.5 py-2">
                      <span className="text-label font-medium text-muted-foreground">Spent</span>
                      <span className={`min-w-0 truncate text-caption font-semibold ${envelope.overspent ? 'text-destructive' : 'text-foreground'}`}>
                        {formatSensitive(envelope.spent)}
                      </span>
                    </div>
                    <div className={`col-span-2 flex min-w-0 flex-col gap-0.5 rounded-lg px-2.5 py-2 sm:col-span-1 ${
                      envelope.overspent
                        ? 'bg-orange-500/10'
                        : envelope.remaining > 0
                          ? 'bg-emerald-500/10'
                          : 'bg-muted dark:bg-card'
                    }`}>
                      <span className="text-label font-medium text-muted-foreground">Carry forward</span>
                      <span className={`min-w-0 truncate text-caption font-semibold ${
                        envelope.overspent
                          ? 'text-destructive'
                          : envelope.remaining > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-muted-foreground'
                      }`}>
                        {formatSensitive(envelope.remaining)}
                      </span>
                    </div>
                  </div>
                  {envelope.moves !== 0 && (
                    <div className="mt-2.5 flex items-center justify-between gap-3 px-1 text-label">
                      <span className="min-w-0 text-muted-foreground">Moves and adjustments</span>
                      <span className="shrink-0 font-semibold tabular-nums text-foreground">
                        {envelope.moves < 0 ? '−' : '+'}{formatSensitive(Math.abs(envelope.moves))}
                      </span>
                    </div>
                  )}
                  {envelope.accounts.length > 0 && (
                    <div className="mt-3 border-t border-border/40 pt-3">
                      <div className="mb-2 flex items-center gap-1">
                        <span className="text-label font-medium text-muted-foreground">Accounts at cycle close</span>
                        <InfoHint label={`${envelope.name} account balances`} text="These account balances add up to the bucket's carry-forward amount at the end of this cycle." />
                      </div>
                      <div className="space-y-1.5">
                        {envelope.accounts.map(account => (
                          <div key={account.id} className="flex items-center justify-between gap-3 text-xs">
                            <span className="min-w-0 truncate text-muted-foreground">
                              {account.name}
                              {account.isArchived ? ' · Archived' : ''}
                            </span>
                            <span className="shrink-0 font-semibold text-foreground">{formatSensitive(account.remaining)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Section>
            ) },
            ...(summary.categoryLimits.length > 0 ? [{ id: 'guides', title: 'Spending guides', node: (
<Section bare title="Cycle spending guides" icon={<Gauge className="size-3 text-muted-foreground" />}>
              <div className="rounded-control inset-group p-3.5">
                <div className="mb-3 flex items-center justify-between gap-3 border-b border-border/40 pb-3">
                  <div>
                    <p className="text-caption font-semibold text-foreground">
                      {summary.categoryLimitsMet} of {summary.categoryLimits.length} within guide
                    </p>
                  </div>
                  <span className={`rounded-full px-2 py-1 text-label font-medium ${summary.categoryLimitsMet === summary.categoryLimits.length ? 'bg-emerald-500/10 text-emerald-500' : 'bg-orange-500/10 text-orange-500'}`}>
                    {summary.categoryLimitsMet === summary.categoryLimits.length ? 'All met' : `${summary.categoryLimits.length - summary.categoryLimitsMet} over`}
                  </span>
                </div>

                <div className="space-y-3">
                  {summary.categoryLimits.map(limit => {
                    const exceeded = limit.spent > limit.limit
                    return (
                      <div key={limit.category}>
                        <div className="flex items-center justify-between gap-2">
                          <span className={`max-w-32 truncate rounded border px-1.5 py-0.5 text-caption font-semibold ${getCategoryBadgeClass(limit.category)}`}>
                            {limit.category}
                          </span>
                          <span className={`text-caption font-semibold ${exceeded ? 'text-destructive' : 'text-foreground'}`}>
                            {exceeded
                              ? <>{formatSensitive(Math.abs(limit.remaining))} over</>
                              : <>{formatSensitive(limit.remaining)} left</>}
                          </span>
                        </div>
                        <Meter
                          className="mt-1.5"
                          percent={limit.percentUsed * 100}
                          tone={exceeded ? 'bg-red-500' : 'bg-primary'}
                          valueHidden={hideSensitive}
                          label={`${limit.category} limit used`}
                        />
                        <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
                          <span>{formatSensitive(limit.spent)} spent</span>
                          <span>{formatSensitive(limit.limit)} guide</span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </Section>
            ) }] : []),
            ...(summary.previousHasActivity ? [{ id: 'compare', title: 'Since last cycle', node: (
<Section bare title="Since last cycle">
              <div className="grid gap-3 sm:grid-cols-2">
                {summary.spendingDelta !== null && (
                  <InsightCard
                    title="Spending"
                    value={formatSensitive(Math.abs(summary.spendingDelta))}
                    tone={changeTone(summary.spendingDelta, false)}
                    trendUp={summary.spendingDelta === 0 ? undefined : summary.spendingDelta > 0}
                    detail={summary.spendingDelta === 0
                      ? 'Same as last cycle'
                      : summary.spendingDelta < 0 ? 'Less than last cycle' : 'More than last cycle'}
                  />
                )}
                {!hideSensitive && summary.savingsRate !== null && (
                  <InsightCard
                    title="Savings rate"
                    value={formatRate(summary.savingsRate)}
                    // This card sits under "Since last cycle", so it reports a *change* -- but its
                    // tone was an absolute threshold. A rate that fell from 40% to 20% still cleared
                    // 10%, so it was painted green beside a down arrow and the words "Was 40% last
                    // cycle". Direction decides the colour whenever there is a previous cycle to
                    // have moved from; the threshold is only the fallback when there is not.
                    tone={savingsRateChange === null
                      ? (summary.savingsRate >= 0.1 ? 'good' : 'warn')
                      : changeTone(savingsRateChange, true)}
                    trendUp={savingsRateChange === null || savingsRateChange === 0
                      ? undefined
                      : savingsRateChange > 0}
                    detail={savingsRateChange === null
                      ? `${formatRate(summary.savingsRate)} of income saved this cycle`
                      : savingsRateChange === 0
                        ? `Same as last cycle (${formatRate(summary.savingsRate)})`
                        : `Was ${formatRate(summary.previousSavingsRate ?? 0)} last cycle`}
                    tooltipHint="Savings rate = (Income − Spending) ÷ Income"
                  />
                )}
                {summary.biggestCategoryShift && (
                  <InsightCard
                    title="Biggest shift"
                    value={summary.biggestCategoryShift.category}
                    tone={changeTone(summary.biggestCategoryShift.delta, false)}
                    trendUp={summary.biggestCategoryShift.delta === 0
                      ? undefined
                      : summary.biggestCategoryShift.delta > 0}
                    detail={`${formatSensitive(Math.abs(summary.biggestCategoryShift.delta))} ${summary.biggestCategoryShift.delta <= 0 ? 'less' : 'more'} spent`}
                  />
                )}
                {summary.growthDelta !== null && (
                  <InsightCard
                    title="Growth fund"
                    value={`${summary.growthDelta < 0 ? '−' : '+'}${formatSensitive(Math.abs(summary.growthDelta))}`}
                    tone={changeTone(summary.growthDelta, true)}
                    trendUp={summary.growthDelta === 0 ? undefined : summary.growthDelta > 0}
                    // The value is the movement between the two cycles. The old line called it
                    // the ending balance, which named a different number entirely.
                    detail={summary.growthEnding === null
                      ? (summary.growthDelta === 0 ? 'Same as last cycle' : summary.growthDelta > 0 ? 'More than last cycle' : 'Less than last cycle')
                      : <>Ended at {formatSensitive(summary.growthEnding)}</>}
                  />
                )}
              </div>
            </Section>
            ) }] : []),
            ...(((summary.largestTxn || summary.biggestDay || summary.avgDailySpend !== null || summary.velocityFirstHalf !== null || summary.noSpendDays > 0 || summary.transactionCount > 0)) ? [{ id: 'moments', title: 'Spending moments', node: (
<Section bare title="Spending insights" icon={<Zap className="size-3 text-amber-400" />}>
              <div className="grid gap-3 sm:grid-cols-2">
                {summary.largestTxn && (
                  <div className="rounded-control inset-group p-3.5">
                    <p className="text-label font-medium text-muted-foreground">Largest single expense</p>
                    <p className="mt-1 truncate text-caption font-semibold text-foreground" title={summary.largestTxn.description}>{summary.largestTxn.description}</p>
                    <p className="mt-0.5 text-caption font-semibold text-foreground">{formatSensitive(Math.abs(summary.largestTxn.amount))}</p>
                  </div>
                )}
                {summary.biggestDay && (
                  <div className="rounded-control inset-group p-3.5">
                    <p className="text-label font-medium text-muted-foreground">Highest spending day</p>
                    <p className="mt-1 text-caption font-semibold text-foreground">
                      {new Date(summary.biggestDay.date + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                    </p>
                    <p className="mt-0.5 text-caption font-semibold text-foreground">{formatSensitive(summary.biggestDay.total)}</p>
                  </div>
                )}
                {summary.avgDailySpend !== null && (
                  <div className="rounded-control inset-group p-3.5">
                    <p className="text-label font-medium text-muted-foreground">Average daily spend</p>
                    <p className="mt-1 text-caption font-semibold text-foreground">{formatSensitive(summary.avgDailySpend)} / day</p>
                  </div>
                )}
                <div className="rounded-control inset-group p-3.5">
                  <p className="text-label font-medium text-muted-foreground">No-spend days</p>
                  <p className="mt-1 text-caption font-semibold text-emerald-500">{summary.noSpendDays} {summary.noSpendDays === 1 ? 'day' : 'days'}</p>
                </div>
                <div className="rounded-control inset-group p-3.5">
                  <p className="text-label font-medium text-muted-foreground">Expense entries</p>
                  <p className="mt-1 text-display font-semibold tabular-nums text-foreground">{summary.transactionCount}</p>
                </div>
                {summary.committedSpend + summary.discretionarySpend > 0 && (
                  <div className="rounded-control inset-group p-3.5">
                    <p className="text-label font-medium text-muted-foreground">Spending by bill link</p>
                    <div className="mt-2 space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">Linked to bills</span>
                        <span className="font-semibold text-foreground">{formatSensitive(summary.committedSpend)}</span>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">Other expenses</span>
                        <span className="font-semibold text-foreground">{formatSensitive(summary.discretionarySpend)}</span>
                      </div>
                    </div>
                    {!hideSensitive && <div aria-hidden className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div className="bg-primary" style={{ width: `${(summary.committedSpend / (summary.committedSpend + summary.discretionarySpend)) * 100}%` }} />
                      <div className="bg-purple-500" style={{ width: `${(summary.discretionarySpend / (summary.committedSpend + summary.discretionarySpend)) * 100}%` }} />
                    </div>}
                  </div>
                )}
                {summary.velocityFirstHalf !== null && summary.velocitySecondHalf !== null && (
                  <div className="rounded-control inset-group p-3.5 sm:col-span-2">
                    <p className="text-label font-medium text-muted-foreground">Spending by half</p>
                    <div className="mt-2 space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">First half</span>
                        <span className="font-semibold text-foreground">{formatSensitive(summary.velocityFirstHalf)}</span>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">Second half</span>
                        <span className="font-semibold text-foreground">{formatSensitive(summary.velocitySecondHalf)}</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </Section>
            ) }] : []),
            ...(summary.topCategories.length > 0 ? [{
              id: 'where', title: 'Where it went', node: (
                <SpendingBreakdown summary={summary} formatSensitive={formatSensitive} hideSensitive={hideSensitive} />
              ),
            }] : []),
            ...(summary.stabilityTarget > 0 || summary.loanActivity.length > 0 ||
              summary.billsCount > 0 || summary.purchasedThisCycle.length > 0 ? [{
              id: 'activity', title: 'Cycle activity', node: (
                <div className="grid items-start gap-4 sm:grid-cols-2">
                  {summary.stabilityTarget > 0 && (
                    <StabilityFundSection summary={summary} formatSensitive={formatSensitive} hideSensitive={hideSensitive} />
                  )}
                  <CycleActivitySections summary={summary} formatSensitive={formatSensitive} />
                </div>
              ),
            }] : []),
          ]
          const step = Math.max(0, steps.findIndex(item => item.id === stepId))
          return (
            <RecapStory
              steps={steps}
              step={step}
              onStepChange={next => {
                if (next === step) return
                setStepId(steps[next].id)
                headingRef.current?.closest('[role="dialog"]')?.scrollTo({ top: 0, behavior: 'instant' })
              }}
              finalActions={closeActions}
              dismissAction={dismissButton}
            />
          )
        })()
      )}
    </BottomSheet>
  )
}

function SpendingBreakdown({
  summary,
  formatSensitive,
  hideSensitive,
}: {
  summary: ReturnType<typeof buildCycleSummary>
  formatSensitive: (value: number) => ReactNode
  hideSensitive: boolean
}) {
  return (
    <dl className="divide-y divide-border/60 rounded-control inset-group px-3.5 sm:px-4">
      {summary.topCategories.map(category => (
        <div key={category.category} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(6rem,auto)]">
          <dt className="min-w-0">
            <span className={`inline-block max-w-full wrap-anywhere rounded border px-1.5 py-0.5 text-caption font-semibold ${getCategoryBadgeClass(category.category)}`}>
              {category.category}
            </span>
          </dt>
          <dd className="contents">
            <span className="text-right text-label font-semibold tabular-nums text-foreground sm:col-start-3 sm:row-start-1">
              {formatSensitive(category.amount)}
            </span>
            {!hideSensitive && (
              <span aria-hidden className="col-span-2 block h-1.5 overflow-hidden rounded-full bg-foreground/8 sm:col-span-1 sm:col-start-2 sm:row-start-1">
                <span className="block h-full rounded-full bg-foreground/40" style={{ width: `${category.amount / summary.topMax * 100}%` }} />
              </span>
            )}
          </dd>
        </div>
      ))}
      {summary.otherCategoriesCount > 0 && (
        <div className="flex items-center justify-between gap-3 py-2.5 text-label text-muted-foreground">
          <dt>{summary.otherCategoriesCount} smaller {summary.otherCategoriesCount === 1 ? 'category' : 'categories'}</dt>
          <dd className="shrink-0 font-semibold tabular-nums text-foreground">{formatSensitive(summary.otherCategoriesTotal)}</dd>
        </div>
      )}
    </dl>
  )
}
