import type { ReactNode } from 'react'
import { CheckCircle2 } from 'lucide-react'
import type { SavingsGoal } from '../../types'
import { commitmentParts } from '../../lib/commitmentProgress'
import { goalProgressPercent, type GoalPace } from '../../lib/savingsGoals'
import { cn } from '../../lib/utils'
import { SegmentedMeter } from '../ui/SegmentedMeter'

interface CommitmentProgressProps {
  goal: SavingsGoal
  pace: GoalPace
  /** The funding bucket's colour. Lighter shades of it mark money that came later or is still to come. */
  color: string
  formatSensitive: (value: number) => ReactNode
  hideSensitive: boolean
  className?: string
}

const DONE_TONE = 'text-emerald-700 dark:text-emerald-300'
const DONE_BAR = 'var(--color-emerald-500)'

/**
 * One bar over the whole target: what was saved before, what went in this cycle, and what this
 * cycle still asks for. The totals sit above it and this cycle's figures below, so a commitment's
 * long view and its next step are read off the same line.
 */
export function CommitmentProgress({ goal, pace, color, formatSensitive, hideSensitive, className }: CommitmentProgressProps) {
  const parts = commitmentParts(goal, pace)
  const percent = goalProgressPercent(goal.targetAmount, pace.remaining)
  const cycleDone = pace.outstandingThisCycle <= 0
  const shade = (strength: number) => `color-mix(in srgb, ${color} ${strength}%, transparent)`

  return (
    <div className={cn('min-w-0 space-y-1.5', className)}>
      <p className="flex min-w-0 items-baseline justify-between gap-3 text-label text-muted-foreground">
        <span className="min-w-0 [overflow-wrap:anywhere]">
          <span data-figure="saved" className="font-semibold tabular-nums text-foreground">{formatSensitive(goal.earmarkedAmount)}</span>
          {' of '}
          <span className="tabular-nums">{formatSensitive(goal.targetAmount)}</span>
        </span>
        {!hideSensitive && <span className="shrink-0 tabular-nums">{percent}%</span>}
      </p>
      <SegmentedMeter
        total={goal.targetAmount}
        label={hideSensitive ? `How much of ${goal.name} is set aside` : `${percent}% of ${goal.name} set aside`}
        segments={pace.isFunded
          ? [{ value: goal.targetAmount, color: DONE_BAR, label: 'Set aside' }]
          : [
              { value: parts.before, color, label: 'Set aside before this cycle' },
              { value: parts.thisCycle, color: shade(65), label: 'Set aside this cycle' },
              { value: parts.dueNow, color: shade(26), label: 'Still needed this cycle' },
            ]}
      />
      <p className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 text-caption text-muted-foreground">
        {pace.isFunded ? <span>Fully set aside</span> : (
          <span>
            <span data-figure="funded" className="tabular-nums">{formatSensitive(pace.fundedThisCycle)}</span>
            {' of '}
            <span data-figure="needed" className="tabular-nums">{formatSensitive(pace.requiredPerCycle)}</span>
            {' this cycle'}
          </span>
        )}
        <span
          data-figure="status"
          className={cn(
            'inline-flex items-center gap-1 font-medium tabular-nums',
            pace.isOverdue ? 'text-destructive' : cycleDone ? DONE_TONE : 'text-foreground',
          )}
        >
          {pace.isFunded
            ? <><CheckCircle2 className="size-3.5 shrink-0" aria-hidden />Ready to use</>
            : cycleDone
              ? <><CheckCircle2 className="size-3.5 shrink-0" aria-hidden />Done this cycle</>
              : <span data-figure="to-go">{formatSensitive(pace.outstandingThisCycle)} to go</span>}
        </span>
      </p>
    </div>
  )
}
