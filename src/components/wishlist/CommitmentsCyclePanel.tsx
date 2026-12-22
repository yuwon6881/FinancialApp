import type { ReactNode } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { formatCommitmentDate, type CommitmentsCycleSummary } from '../../lib/commitmentProgress'
import { getCategoryChartColor } from '../../lib/categoryColors'
import { cn } from '../../lib/utils'
import { Meter } from '../ui/Meter'
import { panelClass } from '../ui/panelStyles'

interface CommitmentsCyclePanelProps {
  summary: CommitmentsCycleSummary
  formatSensitive: (value: number) => ReactNode
  hideSensitive: boolean
  className?: string
}

const UPCOMING_LIMIT = 4

/**
 * This cycle across every bucket: what is still to set aside, and on wide screens the deadlines in
 * date order, which the bucket-by-bucket list cannot show.
 */
export function CommitmentsCyclePanel({ summary, formatSensitive, hideSensitive, className }: CommitmentsCyclePanelProps) {
  const done = summary.outstanding <= 0
  return (
    <section aria-labelledby="commitments-cycle-heading" className={cn(panelClass, 'overflow-hidden', className)}>
      <div className="space-y-4 px-4 py-4 sm:px-5 sm:py-5">
        <div className="space-y-1">
          <h3 id="commitments-cycle-heading" className="text-label text-muted-foreground">
            {done ? 'This cycle' : 'Still to set aside this cycle'}
          </h3>
          {done ? (
            <p className="flex items-center gap-2 text-title text-foreground">
              <CheckCircle2 className="size-6 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden /> All set aside
            </p>
          ) : (
            <p className="text-title tabular-nums text-foreground">{formatSensitive(summary.outstanding)}</p>
          )}
        </div>
        {summary.required > 0 && (
          <div className="space-y-2">
            <Meter
              percent={summary.percent}
              color={done ? 'var(--color-emerald-500)' : 'var(--foreground)'}
              label={hideSensitive ? 'Share of this cycle set aside' : `${summary.percent}% of this cycle set aside`}
              valueHidden={hideSensitive}
            />
            <p className="flex items-baseline justify-between gap-3 text-caption text-muted-foreground">
              <span><span className="tabular-nums">{formatSensitive(summary.covered)}</span> of <span className="tabular-nums">{formatSensitive(summary.required)}</span></span>
              {!hideSensitive && <span className="tabular-nums">{summary.percent}%</span>}
            </p>
          </div>
        )}
        <p className="text-label text-muted-foreground">
          <span className="font-medium tabular-nums text-foreground">{formatSensitive(summary.held)}</span>
          {' held for '}{summary.activeCount} {summary.activeCount === 1 ? 'commitment' : 'commitments'}
        </p>
      </div>

      {summary.upcoming.length > 1 && (
        <div className="hidden border-t border-border/60 px-5 py-4 @5xl:block">
          <h4 className="text-label font-medium text-foreground">Next deadlines</h4>
          <ol className="mt-3 space-y-3">
            {summary.upcoming.slice(0, UPCOMING_LIMIT).map(({ goal, pace }) => (
              <li key={goal.id} className="flex items-baseline justify-between gap-3 text-label">
                <span className="flex min-w-0 items-baseline gap-2">
                  <span className="size-2 shrink-0 translate-y-[-1px] rounded-full" style={{ backgroundColor: getCategoryChartColor(goal.fundingBucket) }} aria-hidden />
                  <span className="min-w-0">
                    <span className="block truncate text-foreground">{goal.name}</span>
                    <span className={cn('block text-caption', pace.isOverdue ? 'text-destructive' : 'text-muted-foreground')}>{formatCommitmentDate(goal.targetDate)}</span>
                  </span>
                </span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {pace.isFunded ? 'Ready' : <>{formatSensitive(pace.remaining)} left</>}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  )
}
