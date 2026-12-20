import React from 'react'
import { CheckCircle2, Edit2, Minus, Plus, Repeat, Trash2, TrendingUp } from 'lucide-react'
import type { SavingsGoal } from '../../types'
import type { GoalPace, GoalPaceStatus } from '../../lib/savingsGoals'
import { MONTH_NAMES } from '../../lib/cycle'
import { goalProgressPercent, parseGoalDate } from '../../lib/savingsGoals'
import { cn } from '../../lib/utils'
import { IconButton } from '../ui/IconButton'
import { ProgressRing } from '../ui/ProgressRing'
import { OverflowMenu } from '../ui/OverflowMenu'
import { RowSyncStatus } from '../ui/RowSyncBadge'
import { getCategoryChartColor } from '../../lib/categoryColors'
import { CycleFundingStrip } from './CycleFundingStrip'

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

// Pace, not percent, is the signal: the ring turns green once everything is set aside and red once
// the date has passed, and otherwise keeps the Rewards colour.
const RING: Partial<Record<GoalPaceStatus, string>> = {
  funded: 'var(--color-emerald-500)',
  overdue: 'var(--destructive)',
}

function formatDeadline(targetDate: string): string {
  const date = parseGoalDate(targetDate)
  return `${MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}`
}

function describeRecurrence(months: number): string {
  if (months === 12) return 'repeats yearly'
  if (months === 1) return 'repeats monthly'
  if (months % 12 === 0) return `repeats every ${months / 12} years`
  return `repeats every ${months} months`
}

/**
 * One commitment as a row of the commitments list: a ring for how much is set aside, the name over
 * the saved total and deadline, one action, and this cycle's strip. Every row has the same shape --
 * one title line, one meta line, one strip -- so the list reads as a column of equal rows at every
 * width; the rest lives in the menu and the edit sheet.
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
  const pct = goalProgressPercent(goal.targetAmount, goal.targetAmount - goal.earmarkedAmount)
  const bucket = goal.fundingBucket ?? 'Rewards'
  const bucketColor = getCategoryChartColor(bucket)
  const isBusy = isSyncing || isDeleting || goal.isPendingSync === true

  const completeLabel = goal.isRecurring ? `Complete this cycle for ${goal.name}` : `Mark ${goal.name} done`
  const completeHint = goal.earmarkedAmount <= 0
    ? `Set aside some ${bucket.toLowerCase()} money before marking this commitment done`
    : goal.isRecurring
      ? 'Spend the saved amount and roll the deadline forward'
      : 'Spend the saved amount and mark this commitment done'
  // One action on the row, chosen by what the commitment needs next: money while it is short,
  // completing it once it is fully funded. Everything else is in the menu.
  const completeIsPrimary = pace.isFunded

  return (
    <li id={elementId} className={cn('py-3.5 pl-4 pr-2 transition-colors duration-300 sm:pl-5 sm:pr-3', status === 'overdue' && 'bg-destructive/4')}>
      {/* One grid for every width. A phone stacks the strip under the ring, title and actions; a wide
          list gives it a fixed column so the strips line up from row to row. The ring and the
          actions centre on the title block, so a ready row and a row still saving sit the same way. */}
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2.5 @2xl:grid-cols-[auto_minmax(0,1fr)_minmax(0,19rem)_auto] @2xl:gap-x-4">
        <ProgressRing
          percent={pct}
          size={44}
          thickness={4}
          color={RING[status] ?? bucketColor}
          label={`${pct}% of this commitment set aside`}
          valueHidden={hideSensitive}
        >
          <span className="text-micro font-semibold tabular-nums text-foreground">{hideSensitive ? '•' : `${pct}%`}</span>
        </ProgressRing>

        <div className="min-w-0">
          <h4 className="flex min-w-0 items-center gap-1.5 text-body font-medium text-foreground">
            <span className="line-clamp-2 break-words @md:line-clamp-1" title={goal.name}>{goal.name}</span>
            {goal.isRecurring && (
              <span className="inline-flex shrink-0 text-muted-foreground" title={describeRecurrence(goal.recurrenceMonths)}>
                <Repeat className="size-3.5" aria-hidden />
                <span className="sr-only">{describeRecurrence(goal.recurrenceMonths)}</span>
              </span>
            )}
            <RowSyncStatus isDeleting={isDeleting} isSyncing={isSyncing} isPending={goal.isPendingSync} entityLabel="goal" />
          </h4>
          <p className="mt-0.5 text-caption text-muted-foreground @md:truncate">
            <span className="font-medium tabular-nums text-foreground">{formatSensitive(goal.earmarkedAmount)}</span>
            {' of '}
            <span className="tabular-nums">{formatSensitive(goal.targetAmount)}</span>
            <span aria-hidden="true"> · </span>
            <span>{bucket}</span>
            <span aria-hidden="true"> · </span>
            <span className={cn(status === 'overdue' && 'font-medium text-destructive')}>
              {status === 'overdue' ? `was due ${formatDeadline(goal.targetDate)}` : `by ${formatDeadline(goal.targetDate)}`}
            </span>
          </p>
        </div>

        <CycleFundingStrip
          pace={pace}
          color={bucketColor}
          formatSensitive={formatSensitive}
          hideSensitive={hideSensitive}
          className="col-span-3 row-start-2 @2xl:col-span-1 @2xl:col-start-3 @2xl:row-start-1"
        />

        <div className="col-start-3 row-start-1 flex items-center gap-1 @2xl:col-start-4">
          {/* One action, chosen by what the commitment needs next, at the same size either way. */}
          {completeIsPrimary ? (
            <IconButton
              variant="secondary"
              onClick={() => onComplete(goal.id)}
              disabled={isBusy || hideSensitive || goal.earmarkedAmount <= 0}
              label={completeLabel}
              tooltip={completeHint}
            >
              <CheckCircle2 className="size-4 text-emerald-700 dark:text-emerald-300" />
            </IconButton>
          ) : (
            <IconButton
              variant="secondary"
              onClick={() => onTopUp(goal)}
              disabled={isBusy || hideSensitive}
              label={`Add money to ${goal.name}`}
              tooltip="Move free rewards money into this goal"
            >
              <Plus className="size-4" />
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
      </div>
    </li>
  )
}
