import React from 'react'
import { cn } from '../../lib/utils'

export interface PoolBreakdownLine {
  key: string
  label: string
  amount: number
  /** Taken away from the line above it. */
  minus?: boolean
  /** A running total: the figure a reward or a commitment is measured against. */
  strong?: boolean
  /** The bar segment this line matches, when it has one. */
  color?: string
}

interface PoolBreakdownProps {
  lines: PoolBreakdownLine[]
  formatSensitive: (value: number) => React.ReactNode
}

/**
 * A pool's balance read top to bottom as arithmetic: each line's sign says what it does to the
 * balance, and the bold lines are the totals that follow from it.
 */
export const PoolBreakdown: React.FC<PoolBreakdownProps> = ({ lines, formatSensitive }) => (
  <dl className="space-y-1.5 rounded-control inset-group p-3 text-label">
    {lines.map(line => (
      <div
        key={line.key}
        className={cn('flex min-w-0 items-center gap-2', line.strong && 'border-t border-foreground/10 pt-1.5')}
      >
        <span
          className="size-2 shrink-0 rounded-full"
          style={{ backgroundColor: line.color ?? 'transparent' }}
          aria-hidden
        />
        <dt className={cn('min-w-0', line.strong ? 'font-medium text-foreground' : 'text-muted-foreground')}>{line.label}</dt>
        <dd className={cn('ml-auto shrink-0 tabular-nums text-foreground', line.strong && 'font-semibold')}>
          {line.minus && <span className="text-muted-foreground">− </span>}
          {formatSensitive(line.amount)}
        </dd>
      </div>
    ))}
  </dl>
)
