import React from 'react'
import { cn } from '../../lib/utils'
import { Meter } from '../ui/Meter'

interface GoalRowStripProps {
  /** The figures line: what the bar measures, said in words. */
  summary: React.ReactNode
  /** The short status at the end of the bar: what is left, or that nothing is. */
  status: React.ReactNode
  statusClassName?: string
  percent: number
  color: string
  meterLabel: string
  valueHidden: boolean
  className?: string
}

/**
 * The inset strip a goals row carries: one line of figures over a bar with its status beside it.
 * Exactly two lines in every state, for commitments and rewards alike, so a ready row is the same
 * size as one still saving and the strips line up down the list.
 */
export const GoalRowStrip: React.FC<GoalRowStripProps> = ({
  summary,
  status,
  statusClassName,
  percent,
  color,
  meterLabel,
  valueHidden,
  className,
}) => (
  <div data-goal-strip className={cn('flex min-w-0 flex-col justify-center gap-1 rounded-control inset-group px-3 py-2 text-label', className)}>
    <div className="min-w-0 text-muted-foreground [overflow-wrap:anywhere]">{summary}</div>
    <div className="flex min-w-0 items-center gap-3">
      <Meter size="sm" percent={percent} color={color} label={meterLabel} valueHidden={valueHidden} className="min-w-0 flex-1" />
      <p data-figure="status" className={cn('inline-flex shrink-0 items-center gap-1 font-medium tabular-nums', statusClassName)}>{status}</p>
    </div>
  </div>
)
