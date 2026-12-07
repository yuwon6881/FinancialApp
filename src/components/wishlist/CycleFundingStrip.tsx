import React from 'react'
import { CheckCircle2 } from 'lucide-react'
import type { GoalPace } from '../../lib/savingsGoals'
import { goalProgressPercent } from '../../lib/savingsGoals'
import { GoalRowStrip } from './GoalRowStrip'

interface CycleFundingStripProps {
  pace: GoalPace
  /** Bar colour while the cycle is still being funded. */
  color: string
  formatSensitive: (value: number) => React.ReactNode
  hideSensitive: boolean
  className?: string
}

const FUNDED_TONE = 'text-emerald-700 dark:text-emerald-300'
const FUNDED_BAR = 'var(--color-emerald-500)'

/**
 * What one commitment asks of the current cycle: what has gone in out of what the cycle needs,
 * over a bar ending in what is left. A fully funded commitment keeps the same two-line strip.
 */
export const CycleFundingStrip: React.FC<CycleFundingStripProps> = ({
  pace,
  color,
  formatSensitive,
  hideSensitive,
  className,
}) => {
  if (pace.isFunded) {
    return (
      <GoalRowStrip
        className={className}
        summary="Fully set aside"
        status={<><CheckCircle2 className="size-3.5 shrink-0" aria-hidden />Ready to use</>}
        statusClassName={FUNDED_TONE}
        percent={100}
        color={FUNDED_BAR}
        meterLabel="Commitment fully set aside"
        valueHidden={hideSensitive}
      />
    )
  }

  const cycleDone = pace.outstandingThisCycle <= 0
  const cyclePct = cycleDone ? 100 : goalProgressPercent(pace.requiredPerCycle, pace.outstandingThisCycle)

  return (
    <GoalRowStrip
      className={className}
      summary={(
        <p>
          <span data-figure="funded" className="font-semibold tabular-nums text-foreground">{formatSensitive(pace.fundedThisCycle)}</span>
          {' of '}
          <span data-figure="needed" className="tabular-nums">{formatSensitive(pace.requiredPerCycle)}</span>
          {' this cycle'}
        </p>
      )}
      status={cycleDone
        ? <><CheckCircle2 className="size-3.5 shrink-0" aria-hidden />Cycle funded</>
        : <span data-figure="to-go">{formatSensitive(pace.outstandingThisCycle)} to go</span>}
      statusClassName={pace.isOverdue ? 'text-destructive' : cycleDone ? FUNDED_TONE : 'text-foreground'}
      percent={cyclePct}
      color={cycleDone ? FUNDED_BAR : color}
      meterLabel={hideSensitive ? 'Share of this cycle funded' : `${cyclePct}% of this cycle funded`}
      valueHidden={hideSensitive}
    />
  )
}
