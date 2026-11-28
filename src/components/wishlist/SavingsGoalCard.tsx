import React from 'react'
import { CheckCircle2, ChevronDown, Edit2, Minus, Plus, Trash2, TrendingUp } from 'lucide-react'
import type { SavingsGoal } from '../../types'
import type { GoalPace, GoalPaceStatus } from '../../lib/savingsGoals'
import { MONTH_NAMES } from '../../lib/cycle'
import { parseGoalDate } from '../../lib/savingsGoals'
import { cn } from '../../lib/utils'
import { Button } from '../ui/Button'
import { IconButton } from '../ui/IconButton'
import { ProgressRing } from '../ui/ProgressRing'
import { OverflowMenu } from '../ui/OverflowMenu'
import { RowSyncStatus } from '../ui/RowSyncBadge'
import { getCategoryChartColor } from '../../lib/categoryColors'

interface SavingsGoalCardProps {
  goal: SavingsGoal
  pace: GoalPace
  status: GoalPaceStatus
  formatSensitive: (value: number) => React.ReactNode
  hideSensitive: boolean
  isSyncing: boolean
  isDeleting: boolean
  /** DOM id the shared highlight helper scrolls to when search jumps to this commitment. */
  elementId?: string
  onEdit: (goal: SavingsGoal) => void
  onDelete: (id: number) => void
  onComplete: (id: number) => void
  onTopUp: (goal: SavingsGoal) => void
  onRelease: (goal: SavingsGoal) => void
  onAddInterest?: (goal: SavingsGoal) => void
}

// Pace, not percent, is the signal. 3% of a six-year house fund is fine; 33% of a three-month car
// service is a problem — a percentage alone cannot tell those apart.
const STATUS: Record<GoalPaceStatus, { label: string; text: string; ring?: string }> = {
  funded: { label: 'Ready', text: 'text-emerald-700 dark:text-emerald-300', ring: 'var(--color-emerald-500)' },
  onPace: { label: 'On pace', text: 'text-muted-foreground' },
  needsFunding: { label: 'Needs funding', text: 'text-muted-foreground' },
  overdue: { label: 'Overdue', text: 'text-destructive', ring: 'var(--destructive)' },
}

function formatDeadline(targetDate: string): string {
  const date = parseGoalDate(targetDate)
  return `${MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}`
}

function describeHorizon(pace: GoalPace): string {
  if (pace.isFunded) return 'fully funded'
  if (pace.cyclesRemaining <= 0) return 'past due'
  if (pace.cyclesRemaining === 1) return 'due this cycle'
  if (pace.cyclesRemaining < 12) return `${pace.cyclesRemaining} cycles left`
  const years = pace.cyclesRemaining / 12
  return `${years.toFixed(years < 10 ? 1 : 0)} years left`
}

/**
 * One commitment as a row of the commitments list: a ring for how much is set aside, the name over
 * its bucket and deadline, saved and target amounts, and the current cycle's funding and status.
 * The rest of the pacing figures fold away behind the row's totals.
 */
export const SavingsGoalCard: React.FC<SavingsGoalCardProps> = ({
  goal,
  pace,
  status,
  formatSensitive,
  hideSensitive,
  isSyncing,
  isDeleting,
  elementId,
  onEdit,
  onDelete,
  onComplete,
  onTopUp,
  onRelease,
  onAddInterest,
}) => {
  const pct = goal.targetAmount > 0
    ? Math.max(0, Math.min(100, (goal.earmarkedAmount / goal.targetAmount) * 100))
    : 0
  const style = STATUS[status]
  const fundingBucket = goal.fundingBucket ?? 'Rewards'
  // Overfunding a goal by hand fills the ring rather than overflowing it.
  const cycleTarget = Math.max(pace.requiredPerCycle, pace.fundedThisCycle)
  const cyclePct = cycleTarget > 0 ? Math.min(100, (pace.fundedThisCycle / cycleTarget) * 100) : 100
  const cycleDone = pace.outstandingThisCycle <= 0
  const isBusy = isSyncing || isDeleting || goal.isPendingSync === true
  const [showDetails, setShowDetails] = React.useState(false)
  const detailsId = React.useId()

  const completeLabel = goal.isRecurring ? `Complete this cycle for ${goal.name}` : `Mark ${goal.name} done`
  const completeHint = goal.earmarkedAmount <= 0
    ? `Set aside some ${fundingBucket.toLowerCase()} money before marking this commitment done`
    : goal.isRecurring
      ? 'Spend the saved amount and roll the deadline forward'
      : 'Spend the saved amount and mark this commitment done'
  // One action on the row, chosen by what the commitment needs next: money while it is short,
  // completing it once it is fully funded. Everything else is in the menu.
  const completeIsPrimary = pace.isFunded

  return (
    <li id={elementId} className={cn('flex gap-3 py-3 pl-4 pr-2 transition-colors duration-300 sm:pl-5 sm:pr-3', status === 'overdue' && 'bg-destructive/4')}>
      <ProgressRing
        percent={pct}
        size={44}
        thickness={4}
        color={style.ring ?? getCategoryChartColor(fundingBucket)}
        label={`${pct.toFixed(0)}% of this commitment set aside`}
        valueHidden={hideSensitive}
        className="mt-0.5"
      >
        <span className="text-micro font-semibold tabular-nums text-foreground">{hideSensitive ? '•' : `${pct.toFixed(0)}%`}</span>
      </ProgressRing>

      <div className="min-w-0 flex-1">
        {/* The figures are the toggle for the pacing details: one tap on what is being read. */}
        <Button
          variant="tertiary"
          aria-expanded={showDetails}
          aria-controls={detailsId}
          onClick={() => setShowDetails(open => !open)}
          className="block h-auto w-full rounded-control px-0 py-0 pr-2 text-left font-normal hover:bg-transparent lg:h-auto"
        >
          <span className="flex items-start justify-between gap-3">
            <span className="min-w-0">
              <span className="flex min-w-0 items-center gap-1.5 text-body font-medium text-foreground">
                <span className="truncate">{goal.name}</span>
                <RowSyncStatus isDeleting={isDeleting} isSyncing={isSyncing} isPending={goal.isPendingSync} entityLabel="goal" />
              </span>
              <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-caption text-muted-foreground">
                {/* The bucket's dot always; its name once the row has room for it. */}
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: getCategoryChartColor(fundingBucket) }} />
                  <span className="sr-only @xs:not-sr-only">{fundingBucket}</span>
                </span>
                <span aria-hidden="true" className="hidden @xs:inline">·</span>
                <span>by {formatDeadline(goal.targetDate)}</span>
                {status === 'overdue' && <span className="font-medium text-destructive">· {style.label}</span>}
              </span>
            </span>
            <span className="shrink-0 text-right">
              <span className="block text-body font-semibold text-foreground tabular-nums">{formatSensitive(goal.earmarkedAmount)}</span>
              <span className="flex items-center justify-end gap-1 text-caption text-muted-foreground tabular-nums">
                of {formatSensitive(goal.targetAmount)}
                <ChevronDown className={cn('hidden size-3 transition-transform duration-200 @xs:block', showDetails && 'rotate-180')} aria-hidden="true" />
                <span className="sr-only">Details</span>
              </span>
            </span>
          </span>
        </Button>

        <div className="mt-1 flex min-h-11 flex-wrap items-center justify-end gap-x-1 gap-y-1 lg:min-h-9">
          <div className="min-w-0 flex-[1_1_9rem]">
            {!hideSensitive && (
              <p className="text-label text-muted-foreground">
                <span className="font-semibold tabular-nums text-foreground">{formatSensitive(pace.fundedThisCycle)}</span>{' '}
                set aside this cycle
              </p>
            )}
            <p className={cn('text-label', pace.isFunded || cycleDone ? 'font-medium text-emerald-700 dark:text-emerald-300' : style.text)}>
              {pace.isFunded ? (
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5 shrink-0" aria-hidden /> Ready to use
                </span>
              ) : cycleDone ? (
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5 shrink-0" aria-hidden /> Done for this cycle
                </span>
              ) : (
                <><span className="font-semibold text-foreground tabular-nums">{formatSensitive(pace.outstandingThisCycle)}</span> needed this cycle</>
              )}
            </p>
          </div>

          {completeIsPrimary ? (
            <Button
              variant="secondary"
              size="sm"
              className="shrink-0"
              onClick={() => onComplete(goal.id)}
              disabled={isBusy || hideSensitive || goal.earmarkedAmount <= 0}
              aria-label={completeLabel}
              title={completeHint}
            >
              <CheckCircle2 className="size-3.5 shrink-0" /> Done
            </Button>
          ) : (
            <IconButton
              variant="secondary"
              className="shrink-0"
              onClick={() => onTopUp(goal)}
              disabled={isBusy || hideSensitive}
              label={`Add money to ${goal.name}`}
              tooltip={`Move free ${fundingBucket.toLowerCase()} money into this goal`}
            >
              <Plus className="size-3.5" />
            </IconButton>
          )}
          <OverflowMenu
            entityLabel={goal.name}
            disabled={isBusy}
            items={[
              completeIsPrimary
                ? {
                    label: 'Add money',
                    icon: Plus,
                    onSelect: () => onTopUp(goal),
                    disabled: true,
                    hint: 'This goal already has everything it needs',
                  }
                : {
                    label: goal.isRecurring ? 'Complete this cycle' : 'Mark done',
                    icon: CheckCircle2,
                    onSelect: () => onComplete(goal.id),
                    disabled: hideSensitive || goal.earmarkedAmount <= 0,
                    hint: hideSensitive ? 'Unhide balances to complete this commitment' : completeHint,
                  },
              {
                label: 'Release money',
                icon: Minus,
                onSelect: () => onRelease(goal),
                disabled: hideSensitive || goal.earmarkedAmount <= 0,
                hint: hideSensitive
                  ? 'Unhide balances to release money'
                  : `Nothing is set aside in ${goal.name} yet`,
              },
              ...(onAddInterest ? [{
                label: 'Add interest',
                icon: TrendingUp,
                onSelect: () => onAddInterest(goal),
                disabled: hideSensitive || goal.earmarkedAmount >= goal.targetAmount,
                hint: hideSensitive
                  ? 'Unhide balances to add interest'
                  : goal.earmarkedAmount >= goal.targetAmount
                    ? 'Raise the target before adding more'
                    : undefined,
              }] : []),
              {
                label: 'Edit',
                icon: Edit2,
                onSelect: () => onEdit(goal),
                disabled: hideSensitive,
                hint: 'Unhide balances to edit',
              },
              {
                label: 'Delete',
                icon: Trash2,
                tone: 'danger',
                onSelect: () => onDelete(goal.id),
                disabled: hideSensitive,
                hint: 'Unhide balances to delete',
              },
            ]}
          />
        </div>

        {showDetails && (
          <dl id={detailsId} data-detail-body="" className="mb-1 mr-2 mt-1 grid grid-cols-1 gap-x-6 gap-y-1.5 rounded-control inset-group p-3 text-label @lg:grid-cols-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <dt className="text-muted-foreground">Per cycle</dt>
              <dd className="font-medium text-foreground tabular-nums">{formatSensitive(pace.requiredPerCycle)}</dd>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <dt className="text-muted-foreground">Time left</dt>
              <dd className="font-medium text-foreground tabular-nums">{describeHorizon(pace)}</dd>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <dt className="text-muted-foreground">Still to save</dt>
              <dd className="font-medium text-foreground tabular-nums">{formatSensitive(pace.remaining)}</dd>
            </div>
            {goal.isRecurring && (
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <dt className="text-muted-foreground">Repeats</dt>
                <dd className="font-medium text-foreground tabular-nums">Every {goal.recurrenceMonths} months</dd>
              </div>
            )}
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <dt className="shrink-0 text-muted-foreground">This cycle</dt>
              <dd className={cn('ml-auto text-right font-medium tabular-nums', cycleDone ? 'text-emerald-700 dark:text-emerald-300' : 'text-foreground')}>
                {formatSensitive(pace.fundedThisCycle)}
                <span className="font-normal text-muted-foreground"> of {formatSensitive(pace.requiredPerCycle)} · {cyclePct.toFixed(0)}%</span>
              </dd>
            </div>
          </dl>
        )}
      </div>
    </li>
  )
}
