import React from 'react'
import { AlertTriangle, ChevronDown, History } from 'lucide-react'
import { CommitmentIcon } from '../semanticIcons'
import { Button } from '../ui/Button'
import { CategoryIcon } from '../ui/CategoryIcon'
import { OverflowMenu } from '../ui/OverflowMenu'
import { panelClass } from '../ui/panelStyles'
import { cn } from '../../lib/utils'
import { useDetailDisclosure } from '../../lib/useDetailDisclosure'
import type { GoalPoolSummary } from '../../lib/savingsGoals'
import { getCategoryChartColor } from '../../lib/categoryColors'
import { PoolBreakdown, type PoolBreakdownLine } from './PoolBreakdown'

const toCents = (value: number) => Math.round(value * 100) / 100

interface RewardsPoolBarProps {
  summary: GoalPoolSummary
  formatSensitive: (value: number) => React.ReactNode
  hideSensitive: boolean
  isOffline: boolean
  isFunding?: boolean
  onFundCycle: () => void
  onViewRewardsHistory?: () => void
}

/**
 * What is safe to spend on rewards, over one stacked bar of the Rewards balance.
 *
 * The split *is* the explanation: commitments and spending are not two pots, they are two claims on
 * the same bucket money. Showing them as separate totals is what let the old page report a laptop
 * and a watch as simultaneously affordable out of a balance that could only cover one.
 */
export const RewardsPoolBar: React.FC<RewardsPoolBarProps> = ({
  summary,
  formatSensitive,
  hideSensitive,
  isOffline,
  isFunding = false,
  onFundCycle,
  onViewRewardsHistory,
}) => {
  const bucketLabel = summary.fundingBucket
  const committedColor = getCategoryChartColor(bucketLabel)
  // Free money is the absence of a claim, so it is drawn as quiet track rather than a second hue.
  const freeColor = 'color-mix(in srgb, var(--foreground) 20%, transparent)'
  // Money this cycle's commitments still need: the same bucket hue, lighter, because it is a claim
  // that has not been made yet.
  const dueColor = `color-mix(in srgb, ${committedColor} 40%, transparent)`
  const {
    balance: bucketBalance,
    billsReserved,
    totalEarmarked,
    unassigned,
    outstandingThisCycleTotal,
    fundableNow,
    overclaimed,
    uncoveredThisCycle,
  } = summary

  const hasGoals = summary.activeGoals.length > 0
  // What the free money looks like once this cycle's commitments have taken their share: the figure
  // a reward should be judged against, since claiming past it leaves a commitment short this cycle.
  const dueThisCycle = toCents(Math.max(0, fundableNow))
  const safeToSpend = toCents(Math.max(0, unassigned - outstandingThisCycleTotal))

  // Percentages drive only the bar widths; a zero or negative balance collapses to an empty track.
  const pctOf = (amount: number) => bucketBalance > 0 ? Math.min(100, Math.max(0, (amount / bucketBalance) * 100)) : 0
  const committedPct = pctOf(totalEarmarked)
  const duePct = Math.min(100 - committedPct, pctOf(dueThisCycle))

  const detail = useDetailDisclosure()

  // The amount named is the amount that will move, which stops at what is free.
  const showFundButton = outstandingThisCycleTotal > 0 && (fundableNow > 0 || isFunding)
  const fundTitle = isOffline
    ? `Funding needs a connection — it checks your real ${bucketLabel} balance`
    : hideSensitive
      ? 'Unhide balances to fund your commitments'
      : 'Set aside what your commitments still need this cycle'

  const detailsId = React.useId()
  const detailsOpen = detail.isOpen || !detail.isMobile

  const segments = [
    { key: 'free', width: Math.max(0, 100 - committedPct - duePct), color: freeColor },
    { key: 'due', width: duePct, color: dueColor },
    { key: 'committed', width: committedPct, color: committedColor },
  ].filter(segment => segment.key !== 'due' || segment.width > 0)

  const breakdown: PoolBreakdownLine[] = [
    { key: 'balance', label: `${bucketLabel} balance`, amount: summary.ledgerBalance },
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
          <span className="block text-label text-muted-foreground">Safe to spend on rewards</span>
          <span className="block text-title text-foreground tabular-nums">{formatSensitive(safeToSpend)}</span>
        </div>
        {onViewRewardsHistory && (
          <OverflowMenu
            className="-mr-2 -mt-1"
            entityLabel={`your ${bucketLabel.toLowerCase()} pool`}
            items={[{ label: 'View history', icon: History, onSelect: onViewRewardsHistory }]}
          />
        )}
      </div>

      <div className="space-y-2">
        <div
          className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-foreground/8"
          role="img"
          aria-label={hideSensitive
            ? `How your ${bucketLabel.toLowerCase()} money is shared out`
            : hasGoals
            ? `${committedPct.toFixed(0)}% of your ${bucketLabel.toLowerCase()} money is set aside for commitments`
            : `No ${bucketLabel.toLowerCase()} money set aside for commitments yet`}
        >
          {segments.map(segment => (
            <div
              key={segment.key}
              data-pool-segment={segment.key}
              className="h-full transition-[width] duration-500"
              style={{ width: `${segment.width}%`, backgroundColor: segment.color }}
            />
          ))}
        </div>
        <p className="text-caption text-muted-foreground">
          {outstandingThisCycleTotal > 0
            ? <>{formatSensitive(unassigned)} free to spend, less the {formatSensitive(outstandingThisCycleTotal)} your commitments still need this cycle</>
            : <>Nothing else needs this money this cycle</>}
        </p>
      </div>

      {overclaimed > 0 ? (
        <p className="flex items-start gap-2 text-label font-medium text-destructive">
          <AlertTriangle className="size-3.5 shrink-0 mt-px" aria-hidden />
          <span>Bills and commitments claim {formatSensitive(overclaimed)} more than {bucketLabel} holds</span>
        </p>
      ) : uncoveredThisCycle > 0 ? (
        <p className="text-label text-muted-foreground">
          Commitments need {formatSensitive(uncoveredThisCycle)} more than is free this cycle.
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
              disabled={hideSensitive || isOffline}
              loading={isFunding}
              loadingLabel="Setting aside…"
              title={fundTitle}
              className="shrink-0"
            >
              <CommitmentIcon className="size-3" aria-hidden /> Set aside {formatSensitive(fundableNow)}
            </Button>
          )}
        </div>
      )}

      {/* Kept mounted and hidden rather than unmounted, so a breakpoint change re-opens it in place. */}
      <div id={detailsId} data-detail-body="" hidden={!detailsOpen} className="space-y-2">
        <PoolBreakdown lines={breakdown} formatSensitive={formatSensitive} />
      </div>
    </div>
  )
}

interface PoolsPanelProps {
  children: React.ReactNode
  className?: string
}

/**
 * Bucket pools rendered as a panel of rows rather than a tall card, so they read as the page's summary
 * column beside the list.
 */
export const PoolsPanel: React.FC<PoolsPanelProps> = ({ children, className }) => (
  <div role="region" aria-label="Pools" className={cn(panelClass, 'divide-y divide-border/60 overflow-hidden', className)}>
    {children}
  </div>
)
