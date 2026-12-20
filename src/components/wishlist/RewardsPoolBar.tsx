import React from 'react'
import { AlertTriangle, CheckCircle2, ChevronDown, History, Loader2 } from 'lucide-react'
import { CommitmentIcon } from '../semanticIcons'
import { Button } from '../ui/Button'
import { CategoryIcon } from '../ui/CategoryIcon'
import { OverflowMenu } from '../ui/OverflowMenu'
import { panelClass } from '../ui/panelStyles'
import { cn } from '../../lib/utils'
import { useDetailDisclosure } from '../../lib/useDetailDisclosure'
import { goalProgressPercent, type GoalPoolSummary } from '../../lib/savingsGoals'
import { getCategoryChartColor } from '../../lib/categoryColors'
import { Meter } from '../ui/Meter'
import { PoolBreakdown, type PoolBreakdownLine } from './PoolBreakdown'

const toCents = (value: number) => Math.round(value * 100) / 100

interface RewardsPoolBarProps {
  summary: GoalPoolSummary
  activeView?: 'commitments' | 'rewards'
  /** This cycle's Rewards budget — what commitments are paced against. */
  expectedInflow: number
  formatSensitive: (value: number) => React.ReactNode
  hideSensitive: boolean
  isOffline: boolean
  isFunding?: boolean
  onFundCycle: () => void
  onViewRewardsHistory?: () => void
}

/**
 * One stacked bar over one balance.
 *
 * The split *is* the explanation: commitments and spending are not two pots, they are two claims on
 * the same bucket money. Showing them as separate totals is what let the old page report a laptop
 * and a watch as simultaneously affordable out of a balance that could only cover one.
 */
export const RewardsPoolBar: React.FC<RewardsPoolBarProps> = ({
  summary,
  activeView = 'commitments',
  expectedInflow,
  formatSensitive,
  hideSensitive,
  isOffline,
  isFunding = false,
  onFundCycle,
  onViewRewardsHistory,
}) => {
  const bucketLabel = summary.fundingBucket ?? 'Rewards'
  const committedColor = getCategoryChartColor(bucketLabel)
  // Free money is the absence of a claim, so it is drawn as quiet track rather than a second hue.
  const freeColor = 'color-mix(in srgb, var(--foreground) 20%, transparent)'
  // Money this cycle's commitments still need: the same bucket hue, lighter, because it is a claim
  // that has not been made yet.
  const dueColor = `color-mix(in srgb, ${committedColor} 40%, transparent)`
  const {
    rewardsBalance: bucketBalance,
    billsReserved = 0,
    totalEarmarked,
    unassigned,
    requiredPerCycleTotal,
    outstandingThisCycleTotal,
    paceShortfall,
  } = summary

  const isRewardsView = activeView === 'rewards'
  const hasGoals = summary.activeGoals.length > 0
  const balanceBeforeBills = toCents(bucketBalance + billsReserved)
  // What the free money looks like once this cycle's commitments have taken their share: the figure
  // a reward should be judged against, since claiming past it leaves a commitment short this cycle.
  const dueThisCycle = toCents(Math.max(0, Math.min(outstandingThisCycleTotal, unassigned)))
  const safeToSpend = toCents(Math.max(0, unassigned - outstandingThisCycleTotal))

  // Percentages drive only the bar widths; a zero or negative balance collapses to an empty track.
  const pctOf = (amount: number) => bucketBalance > 0 ? Math.min(100, Math.max(0, (amount / bucketBalance) * 100)) : 0
  const committedPct = pctOf(totalEarmarked)
  const duePct = Math.min(100 - committedPct, pctOf(dueThisCycle))

  // Earmarks are bookkeeping on money that already exists, but nothing stops the bucket balance
  // from falling under them afterwards — an expense, a correction, or a budget adjustment. The
  // free remainder floors at zero, so without saying this the page reports "Free to spend 0" and
  // goal cards that still claim money the pool no longer holds, with nothing connecting the two.
  const overCommitted = toCents(totalEarmarked - bucketBalance)

  // Extra funding on one goal cannot satisfy another goal's requirement.
  const cycleCovered = Math.max(0, requiredPerCycleTotal - outstandingThisCycleTotal)
  const cycleDone = outstandingThisCycleTotal <= 0
  const cyclePct = goalProgressPercent(requiredPerCycleTotal, outstandingThisCycleTotal)
  const detail = useDetailDisclosure()

  // A paced cycle reports as a quiet status rather than a disabled primary button: a filled button
  // is the loudest thing on the card, and pointing it at a no-op teaches the eye to ignore it.
  const canFund = unassigned > 0
  // What the tap will actually move. The waterfall grants min(outstanding, free), so labelling the
  // button with the outstanding figure promised money the pool did not have and moved less.
  const fundableNow = Math.min(outstandingThisCycleTotal, unassigned)
  const showFundButton = hasGoals && summary.hasUnfinishedGoals && !cycleDone && (fundableNow > 0 || isFunding)
  const fundTitle = isOffline
    ? `Funding needs a connection — it checks your real ${bucketLabel} balance`
    : hideSensitive
      ? 'Unhide balances to fund your commitments'
      : unassigned <= 0
        ? `No free ${bucketLabel.toLowerCase()} money left to set aside`
        : 'Set aside what your commitments still need this cycle'

  const detailsId = React.useId()
  const detailsOpen = detail.isOpen || !detail.isMobile

  const segments = [
    { key: 'committed', width: committedPct, color: committedColor },
    { key: 'due', width: duePct, color: dueColor },
    { key: 'free', width: Math.max(0, 100 - committedPct - duePct), color: freeColor },
  ].filter(segment => segment.key !== 'due' || segment.width > 0)
  const orderedSegments = isRewardsView ? [...segments].reverse() : segments

  const breakdown: PoolBreakdownLine[] = [
    { key: 'balance', label: `${bucketLabel} balance`, amount: balanceBeforeBills },
    ...(billsReserved > 0 ? [{ key: 'bills', label: 'Bills still to pay', amount: billsReserved, minus: true }] : []),
    { key: 'committed', label: 'Set aside for commitments', amount: totalEarmarked, minus: true, color: committedColor },
    { key: 'available', label: 'Free to spend', amount: unassigned, strong: true },
    ...(dueThisCycle > 0
      ? [
          { key: 'due', label: 'Due to commitments', amount: dueThisCycle, minus: true, color: dueColor },
          { key: 'safe', label: 'Safe to spend', amount: safeToSpend, strong: true },
        ]
      : []),
  ]

  return (
    <div className="space-y-4 px-4 py-4 sm:px-5">
      <div className="flex items-start gap-3">
        <CategoryIcon category={bucketLabel} size="sm" className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <span className="block text-label text-muted-foreground">
            {isRewardsView ? 'Safe to spend on rewards' : `${bucketLabel} commitments this cycle`}
          </span>
          {isRewardsView ? (
            <span className="block text-title text-foreground tabular-nums">{formatSensitive(safeToSpend)}</span>
          ) : !hasGoals ? (
            <span className="block text-body text-muted-foreground">No commitments yet</span>
          ) : cycleDone ? (
            <span className="flex items-center gap-1.5 text-title text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="size-5 shrink-0" aria-hidden /> Funded this cycle
            </span>
          ) : (
            <span className="flex flex-wrap items-baseline gap-x-1.5">
              <span className="text-title text-foreground tabular-nums">{formatSensitive(outstandingThisCycleTotal)}</span>
              <span className="text-label text-muted-foreground">still to set aside</span>
            </span>
          )}
        </div>
        {onViewRewardsHistory && (
          <OverflowMenu
            className="-mr-2 -mt-1"
            entityLabel={`your ${bucketLabel.toLowerCase()} pool`}
            items={[{ label: 'View history', icon: History, onSelect: onViewRewardsHistory }]}
          />
        )}
      </div>

      {isRewardsView ? (
        <div className="space-y-2">
          {/* One stacked bar over one balance: commitments and spending are two claims on the same
              money, so the split is the explanation. The selected view leads the bar. */}
          <div
            className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-foreground/8"
            role="img"
            aria-label={hasGoals
              ? `${committedPct.toFixed(0)}% of your ${bucketLabel.toLowerCase()} money is set aside for commitments`
              : `No ${bucketLabel.toLowerCase()} money set aside for commitments yet`}
          >
            {orderedSegments.map(segment => (
              <div
                key={segment.key}
                data-pool-segment={segment.key}
                className="h-full transition-[width] duration-500"
                style={{ width: `${segment.width}%`, backgroundColor: segment.color }}
              />
            ))}
          </div>
          <p className="text-caption text-muted-foreground">
            {dueThisCycle > 0
              ? <>{formatSensitive(unassigned)} free to spend, less the {formatSensitive(dueThisCycle)} your commitments still need this cycle</>
              : <>Nothing else needs this money this cycle</>}
          </p>
        </div>
      ) : hasGoals && requiredPerCycleTotal > 0 ? (
        <div className="space-y-2">
          <Meter
            percent={cycleDone ? 100 : cyclePct}
            color={cycleDone ? 'var(--color-emerald-500)' : committedColor}
            label={hideSensitive ? 'Share of this cycle set aside' : `${cyclePct}% of this cycle set aside`}
            valueHidden={hideSensitive}
          />
          <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-caption text-muted-foreground">
            <span>
              <span className="font-medium text-foreground tabular-nums">{formatSensitive(cycleCovered)}</span>
              {' '}of {formatSensitive(requiredPerCycleTotal)} set aside
            </span>
            {!hideSensitive && <span className="font-medium text-foreground tabular-nums">{cyclePct}%</span>}
          </p>
        </div>
      ) : null}

      {/* Worst news first: an over-commitment or an unreachable pace matters more than the cycle's
          bookkeeping, so it is said straight under the headline. */}
      {overCommitted > 0 ? (
        <p className="flex items-start gap-2 text-label font-medium text-destructive">
          <AlertTriangle className="size-3.5 shrink-0 mt-px" aria-hidden />
          <span>Commitments claim {formatSensitive(overCommitted)} more than your {bucketLabel.toLowerCase()} holds</span>
        </p>
      ) : paceShortfall > 0 ? (
        <p className="flex items-start gap-2 text-label font-medium text-amber-700 dark:text-amber-300">
          <AlertTriangle className="size-3.5 shrink-0 mt-px" aria-hidden />
          <span>
            Commitments need {formatSensitive(requiredPerCycleTotal)} a cycle —{' '}
            {formatSensitive(paceShortfall)} over budget
          </span>
        </p>
      ) : null}

      {/* The pool's one action sits on the trailing edge; on narrow screens the breakdown toggle
          takes the leading edge of the same row. */}
      {(showFundButton || detail.isMobile) && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {detail.isMobile && (
            <Button
              variant="tertiary"
              size="sm"
              aria-expanded={detail.isOpen}
              aria-controls={detailsId}
              onClick={() => detail.setOpen(!detail.isOpen)}
              className="-ml-2 mr-auto shrink-0 gap-1 text-muted-foreground hover:text-foreground"
            >
              Breakdown
              <ChevronDown className={cn('size-3.5 transition-transform duration-200', detail.isOpen && 'rotate-180')} aria-hidden="true" />
            </Button>
          )}
          {showFundButton && (
            <Button
              size="sm"
              onClick={onFundCycle}
              disabled={hideSensitive || isOffline || !canFund || isFunding}
              aria-busy={isFunding}
              title={fundTitle}
              className="shrink-0"
            >
              {isFunding ? <Loader2 className="size-3 animate-spin" /> : <CommitmentIcon className="size-3" aria-hidden />}
              {isFunding ? 'Setting aside…' : <>Set aside {formatSensitive(fundableNow)}</>}
            </Button>
          )}
        </div>
      )}

      {/* Kept mounted and hidden rather than unmounted, so a breakpoint change re-opens it in place. */}
      <div id={detailsId} data-detail-body="" hidden={!detailsOpen} className="space-y-2">
        <PoolBreakdown lines={breakdown} formatSensitive={formatSensitive} />
        {expectedInflow > 0 && (
          <p className="px-1 text-caption text-muted-foreground">
            About {formatSensitive(expectedInflow)} comes into {bucketLabel} each cycle.
          </p>
        )}

        {overCommitted > 0 && (
          <p className="text-label text-destructive">
            Something has been spent from {bucketLabel} since it was set aside — release money from a commitment, or let this cycle&rsquo;s {bucketLabel.toLowerCase()} money refill the pool.
          </p>
        )}

        {paceShortfall > 0 && (
          <p className="text-label text-amber-700 dark:text-amber-300">
            Extend a deadline, lower a target, or raise your {bucketLabel} share.
          </p>
        )}
      </div>
    </div>
  )
}

interface PoolsPanelProps {
  children: React.ReactNode
  className?: string
}

/**
 * The Rewards pool as a panel of rows rather than a tall card, so it reads as the page's summary
 * column beside the list.
 */
export const PoolsPanel: React.FC<PoolsPanelProps> = ({ children, className }) => (
  <div role="region" aria-label="Pools" className={cn(panelClass, 'divide-y divide-border/60 overflow-hidden', className)}>
    {children}
  </div>
)
