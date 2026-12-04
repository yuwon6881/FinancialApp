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
import type { SavingsGoalFundingBucket } from '../../types'
import { getCategoryChartColor } from '../../lib/categoryColors'

interface RewardsPoolBarProps {
  summary: GoalPoolSummary
  activeView?: 'commitments' | 'rewards'
  /** The existing bucket budget for this cycle — what its commitments are paced against. */
  bucket?: SavingsGoalFundingBucket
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
  bucket: bucketProp = 'Rewards',
  expectedInflow,
  formatSensitive,
  hideSensitive,
  isOffline,
  isFunding = false,
  onFundCycle,
  onViewRewardsHistory,
}) => {
  const bucket = summary.fundingBucket ?? bucketProp
  const bucketLabel = bucket === 'Essentials' ? 'Essentials' : 'Rewards'
  const committedColor = getCategoryChartColor(bucket)
  // Free money is the absence of a claim, so it is drawn as quiet track rather than a second hue.
  const freeColor = 'color-mix(in srgb, var(--foreground) 20%, transparent)'
  const {
    rewardsBalance: bucketBalance,
    billsReserved = 0,
    totalEarmarked,
    unassigned,
    requiredPerCycleTotal,
    outstandingThisCycleTotal,
    paceShortfall,
  } = summary

  // Percentages drive only the bar widths; a zero or negative balance collapses to an empty track.
  const committedPct = bucketBalance > 0 ? Math.min(100, (totalEarmarked / bucketBalance) * 100) : 0
  const hasGoals = summary.activeGoals.length > 0

  // Earmarks are bookkeeping on money that already exists, but nothing stops the bucket balance
  // from falling under them afterwards — an expense, a correction, or a budget adjustment. The
  // free remainder floors at zero, so without saying this the page reports "Free to spend 0" and
  // goal cards that still claim money the pool no longer holds, with nothing connecting the two.
  const overCommitted = Math.round((totalEarmarked - bucketBalance) * 100) / 100

  // The per-cycle figures live in the detail tail now. They used to sit in an always-open inset
  // here *and* on every commitment card, alongside the Committed legend tile — three renderings of
  // the same number, which with a single commitment was most of the screen.
  // Extra funding on one goal cannot satisfy another goal's requirement.
  const cycleCovered = Math.max(0, requiredPerCycleTotal - outstandingThisCycleTotal)
  const cycleDone = outstandingThisCycleTotal <= 0
  const cyclePct = goalProgressPercent(requiredPerCycleTotal, outstandingThisCycleTotal)
  const detail = useDetailDisclosure()

  // Shown while anything is still unfinished, so it does not vanish the moment a cycle is paced --
  // but a paced cycle reports as a quiet pill rather than a disabled primary button: a filled button
  // is the loudest thing on the card, and pointing it at a no-op teaches the eye to ignore it.
  const showFundAction = hasGoals && summary.hasUnfinishedGoals
  const canFund = unassigned > 0
  // What the tap will actually move. The waterfall grants min(outstanding, free), so labelling the
  // button with the outstanding figure promised money the pool did not have and moved less.
  const fundableNow = Math.min(outstandingThisCycleTotal, unassigned)
  const showFundButton = showFundAction && !cycleDone && (fundableNow > 0 || isFunding)
  const fundTitle = isOffline
    ? `Funding needs a connection — it checks your real ${bucketLabel} balance`
    : hideSensitive
      ? 'Unhide balances to fund your commitments'
      : unassigned <= 0
        ? `No free ${bucketLabel.toLowerCase()} money left to set aside`
        : 'Set aside what your commitments still need this cycle'

  const detailsId = React.useId()
  const detailsOpen = detail.isOpen || !detail.isMobile

  return (
    <div className="space-y-3 px-4 py-4 sm:px-5">
      <div className="flex items-start gap-3">
        <CategoryIcon category={bucketLabel} size="sm" className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <span className="block text-label text-muted-foreground">
            {bucketLabel} pool{!hideSensitive && billsReserved > 0 && ' after bills'}
          </span>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-title text-foreground tabular-nums">{formatSensitive(bucketBalance)}</span>
            {expectedInflow > 0 && (
              <span className="text-caption text-muted-foreground tabular-nums">
                +{formatSensitive(expectedInflow)}/cycle
              </span>
            )}
          </div>
        </div>
        {onViewRewardsHistory && (
          <OverflowMenu
            className="-mr-2 -mt-1"
            entityLabel={`your ${bucketLabel.toLowerCase()} pool`}
            items={[{ label: 'View history', icon: History, onSelect: onViewRewardsHistory }]}
          />
        )}
      </div>

      {/* The selected view leads the bar, matching the tab order above. Both claims use a full,
          distinct colour so the split never depends on a low-contrast opacity difference. */}
      <div
        className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-foreground/8"
        role="img"
        aria-label={hasGoals
          ? `${committedPct.toFixed(0)}% of your ${bucketLabel.toLowerCase()} money is set aside for commitments`
          : `No ${bucketLabel.toLowerCase()} money set aside for commitments yet`}
      >
        {(activeView === 'commitments'
          ? [
              { key: 'committed', width: committedPct, color: committedColor },
              { key: 'free', width: 100 - committedPct, color: freeColor },
            ]
          : [
              { key: 'free', width: 100 - committedPct, color: freeColor },
              { key: 'committed', width: committedPct, color: committedColor },
            ]
        ).map(segment => (
          <div
            key={segment.key}
            data-pool-segment={segment.key}
            className="h-full transition-[width] duration-500"
            style={{ width: `${segment.width}%`, backgroundColor: segment.color }}
          />
        ))}
      </div>

      {/* One status line, worst news first: an over-commitment or an unreachable pace matters more
          than this cycle's bookkeeping, so it takes the line rather than sitting below it. */}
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
      ) : !hasGoals ? (
        <p className="text-label text-muted-foreground">No commitments yet</p>
      ) : cycleDone ? (
        <p className="flex items-center gap-1.5 text-label font-medium text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="size-3.5 shrink-0" aria-hidden /> Funded this cycle
        </p>
      ) : (
        <p className="text-label text-muted-foreground">
          <span className="font-semibold text-foreground tabular-nums">{formatSensitive(outstandingThisCycleTotal)}</span>
          {' '}still to set aside across {summary.activeGoals.length}{' '}
          {summary.activeGoals.length === 1 ? 'commitment' : 'commitments'}
        </p>
      )}

      {/* The pool's one action and its detail toggle share a row, so the card ends on a single
          line instead of a floating pill over a separate disclosure strip. */}
      {(showFundButton || detail.isMobile) && (
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          {showFundButton ? (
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
          ) : <span />}
          {detail.isMobile && (
            <Button
              variant="tertiary"
              size="sm"
              aria-expanded={detail.isOpen}
              aria-controls={detailsId}
              onClick={() => detail.setOpen(!detail.isOpen)}
              className="-mr-2 ml-auto shrink-0 gap-1 text-muted-foreground hover:text-foreground"
            >
              Details
              <ChevronDown className={cn('size-3.5 transition-transform duration-200', detail.isOpen && 'rotate-180')} aria-hidden="true" />
            </Button>
          )}
        </div>
      )}

      {/* Kept mounted and hidden rather than unmounted, so a breakpoint change re-opens it in place. */}
      <div id={detailsId} data-detail-body="" hidden={!detailsOpen} className="space-y-2">
        {/* The one place the Committed figure is spelled out. Keeping it here and nowhere else is
            what stops the pool, the legend and the commitment card from all repeating it. */}
        <div className="space-y-1.5 rounded-control inset-group p-3 text-label">
        <dl className="grid grid-cols-1 gap-y-1.5">
          {(activeView === 'commitments'
            ? [
                { key: 'committed', label: 'Set aside for goals', amount: totalEarmarked, color: committedColor },
                { key: 'free', label: 'Free to spend', amount: unassigned, color: freeColor },
              ]
            : [
                { key: 'free', label: 'Free to spend', amount: unassigned, color: freeColor },
                { key: 'committed', label: 'Set aside for goals', amount: totalEarmarked, color: committedColor },
              ]
          ).map(item => (
            <div key={item.key} className="flex min-w-0 items-center gap-2">
              <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: item.color }} aria-hidden />
              <dt className="min-w-0 text-muted-foreground">{item.label}</dt>
              <dd className="ml-auto shrink-0 font-medium text-foreground tabular-nums">{formatSensitive(item.amount)}</dd>
            </div>
          ))}
        </dl>
          {/* A figure and a share, not another track: the pool's split bar above is the headline. */}
          {requiredPerCycleTotal > 0 && (
              <p className="border-t border-border/60 pt-1.5 text-muted-foreground">
                This cycle:{' '}
                <span className={`font-medium tabular-nums ${cycleDone ? 'text-emerald-600 dark:text-emerald-400' : 'text-foreground'}`}>
                  {formatSensitive(cycleCovered)}
                </span>
                {' '}of {formatSensitive(requiredPerCycleTotal)} set aside
                {' '}<span className="font-medium tabular-nums text-foreground">· {cyclePct}%</span>
              </p>
          )}
        </div>

        {overCommitted > 0 && (
          <p className="text-label text-destructive">
            {bucket === 'Rewards'
              ? <>Something has been spent from Rewards since it was set aside — release money from a commitment, or let this cycle's rewards money refill the pool.</>
              : <>Something has been spent from {bucketLabel} since it was set aside — release money from a commitment, or let this cycle's {bucketLabel.toLowerCase()} money refill the pool.</>}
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
 * The bucket pools as one panel of rows -- Rewards always, Essentials once it funds a commitment --
 * rather than a tall card each.
 */
export const PoolsPanel: React.FC<PoolsPanelProps> = ({ children, className }) => (
  <div role="region" aria-label="Pools" className={cn(panelClass, 'divide-y divide-border/60 overflow-hidden', className)}>
    {children}
  </div>
)
