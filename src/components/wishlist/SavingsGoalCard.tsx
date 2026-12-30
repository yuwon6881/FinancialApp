import React from 'react'
import { CheckCircle2, Edit2, Minus, Plus, Repeat, Trash2, TrendingUp } from 'lucide-react'
import type { SavingsGoal } from '../../types'
import type { GoalPace } from '../../lib/savingsGoals'
import { describeDeadline } from '../../lib/commitmentProgress'
import { cn } from '../../lib/utils'
import { IconButton } from '../ui/IconButton'
import { OverflowMenu } from '../ui/OverflowMenu'
import { RowSyncStatus } from '../ui/RowSyncBadge'
import { getCategoryChartColor } from '../../lib/categoryColors'
import { CommitmentProgress } from './CommitmentProgress'

interface SavingsGoalCardProps {
  goal: SavingsGoal
  pace: GoalPace
  /** The bucket holds less than its bills and commitments claim, so no commitment can be completed. */
  isBucketShort?: boolean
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

function describeRecurrence(months: number): string {
  if (months === 12) return 'repeats yearly'
  if (months === 1) return 'repeats monthly'
  if (months % 12 === 0) return `repeats every ${months / 12} years`
  return `repeats every ${months} months`
}

/**
 * One commitment as a row under its bucket: the name over its deadline, its progress, and the one
 * action it needs next. Every row has the same shape at every width; the rest is in the menu.
 */
export const SavingsGoalCard: React.FC<SavingsGoalCardProps> = ({
  goal,
  pace,
  isBucketShort = false,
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
  const bucket = goal.fundingBucket
  // A change that waits for a connection can still be corrected; one on its way cannot. Money only
  // moves on what the server already holds.
  const isInFlight = isSyncing || isDeleting
  const isPending = goal.isPendingSync === true
  const isBusy = isInFlight || isPending
  const pendingHint = 'Your last change has to sync first'

  const completeLabel = goal.isRecurring ? `Complete this cycle for ${goal.name}` : `Mark ${goal.name} done`
  // The server refuses both of these; saying why here beats a rejected request.
  const canComplete = goal.earmarkedAmount > 0 && !isBucketShort
  const completeHint = goal.earmarkedAmount <= 0
    ? `Set aside some ${bucket.toLowerCase()} money before marking this commitment done`
    : isBucketShort
      ? `${bucket} holds less than its bills and commitments need`
      : goal.isRecurring
      ? 'Spend the saved amount and roll the deadline forward'
      : 'Spend the saved amount and mark this commitment done'
  // One action on the row, chosen by what the commitment needs next: money while it is short,
  // completing it once it is fully funded. Everything else is in the menu.
  const completeIsPrimary = pace.isFunded

  return (
    <li id={elementId} className="px-4 py-4 transition-colors duration-300 sm:px-5">
      {/* A phone stacks the progress under the name and actions; a wide list gives it a fixed column,
          so the bars line up from row to row. */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-3 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,20rem)_auto] @2xl:items-center @2xl:gap-x-6">
        <div className="min-w-0">
          <h4 className="flex min-w-0 items-center gap-1.5 text-body font-medium text-foreground">
            <span className="line-clamp-2 break-words" title={goal.name}>{goal.name}</span>
            {goal.isRecurring && (
              <span className="inline-flex shrink-0 text-muted-foreground" title={describeRecurrence(goal.recurrenceMonths)}>
                <Repeat className="size-3.5" aria-hidden />
                <span className="sr-only">{describeRecurrence(goal.recurrenceMonths)}</span>
              </span>
            )}
            <RowSyncStatus isDeleting={isDeleting} isSyncing={isSyncing} isPending={goal.isPendingSync} entityLabel="goal" />
          </h4>
          <p className={cn('mt-0.5 text-caption', pace.isOverdue ? 'font-medium text-destructive' : 'text-muted-foreground')}>
            {describeDeadline(goal, pace)}
          </p>
        </div>

        <CommitmentProgress
          goal={goal}
          pace={pace}
          color={getCategoryChartColor(bucket)}
          formatSensitive={formatSensitive}
          hideSensitive={hideSensitive}
          className="col-span-2 row-start-2 @2xl:col-span-1 @2xl:col-start-2 @2xl:row-start-1"
        />

        <div className="col-start-2 row-start-1 -mr-1.5 flex items-center gap-1 @2xl:col-start-3">
          {/* One action, chosen by what the commitment needs next, at the same size either way. */}
          {completeIsPrimary ? (
            <IconButton
              variant="secondary"
              onClick={() => onComplete(goal.id)}
              disabled={isBusy || hideSensitive || !canComplete}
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
              tooltip={hideSensitive ? 'Unhide balances to add money' : `Move free ${bucket.toLowerCase()} money into this commitment`}
            >
              <Plus className="size-4" />
            </IconButton>
          )}
          <OverflowMenu
            entityLabel={goal.name}
            disabled={isInFlight}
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
                    disabled: hideSensitive || isPending || !canComplete,
                    hint: hideSensitive ? 'Unhide balances to complete this commitment' : isPending ? pendingHint : completeHint,
                  },
              {
                label: 'Release money',
                icon: Minus,
                onSelect: () => onRelease(goal),
                disabled: hideSensitive || isPending || goal.earmarkedAmount <= 0,
                hint: hideSensitive
                  ? 'Unhide balances to release money'
                  : isPending ? pendingHint : `Nothing is set aside in ${goal.name} yet`,
              },
              ...(onAddInterest ? [{
                label: 'Add interest',
                icon: TrendingUp,
                onSelect: () => onAddInterest(goal),
                disabled: hideSensitive || isPending || goal.earmarkedAmount >= goal.targetAmount,
                hint: hideSensitive
                  ? 'Unhide balances to add interest'
                  : isPending ? pendingHint : goal.earmarkedAmount >= goal.targetAmount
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
