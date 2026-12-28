import type { ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { cn } from '../../lib/utils'

/**
 * One figure on its way to another: the old value steps back once there is a new one. Unchanged, it
 * is just the figure. The caller formats and masks both.
 */
export function BeforeAfter({ before, after, changed, afterClassName, className }: {
  before: ReactNode
  after: ReactNode
  changed: boolean
  afterClassName?: string
  className?: string
}) {
  if (!changed) return <span className={cn('font-semibold tabular-nums text-foreground', className)}>{before}</span>
  return (
    <span className={cn('inline-flex flex-wrap items-center justify-end gap-x-1.5 tabular-nums', className)}>
      <span className="text-muted-foreground">{before}</span>
      <ArrowRight className="size-3 shrink-0 text-muted-foreground" aria-label="becomes" />
      <span className={cn('font-semibold text-foreground', afterClassName)}>{after}</span>
    </span>
  )
}
