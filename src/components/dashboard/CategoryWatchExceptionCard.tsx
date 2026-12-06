import React from 'react'
import { AlertTriangle, ChevronRight, Gauge } from 'lucide-react'
import type { CategoryLimitProgress } from '../../types'
import { Button } from '../ui/Button'
import { Meter } from '../ui/Meter'
import { NoticeCard } from '../ui/NoticeCard'
import { CATEGORY_LIMIT_STATUS_RANK } from '../../lib/categoryLimitProjection'

interface CategoryWatchExceptionCardProps {
  items: CategoryLimitProgress[]
  formatSensitive: (value: number) => React.ReactNode
  onOpenCategoryLimits: (category: string) => void
  isMasked?: boolean
}

/**
 * Today only speaks up about category budgets when one actually needs attention.
 * The full breakdown of every tracked category lives in Reports; showing it here
 * as well made the daily view report on categories that were entirely fine.
 */
export function CategoryWatchExceptionCard({
  items,
  formatSensitive,
  onOpenCategoryLimits,
  isMasked = false,
}: CategoryWatchExceptionCardProps) {
  const exceptions = items.filter(item => item.status !== 'OnTrack')
  if (exceptions.length === 0) return null

  const exceeded = exceptions.filter(item => item.status === 'Exceeded')
  // Lead with categories already over budget, then any with nothing left, then whichever is
  // pacing farthest over its limit.
  const rank = CATEGORY_LIMIT_STATUS_RANK
  const worst = [...exceptions].sort((a, b) => {
    if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status]
    if (a.status !== 'Watch') return b.percentUsed - a.percentUsed
    const aPace = a.limit > 0 ? a.projectedSpend / a.limit : 0
    const bPace = b.limit > 0 ? b.projectedSpend / b.limit : 0
    if (bPace !== aPace) return bPace - aPace
    return b.percentUsed - a.percentUsed
  })[0]
  const anyExceeded = exceeded.length > 0
  const pendingBillsOnly = worst.status === 'Watch' && worst.spent <= 0 && worst.pendingCommitted > 0
  // An early-cycle Watch rests on bills already owed, not on a pace that has barely started.
  const committedOnly = worst.status === 'Watch' && worst.confidence === 'Low'
  const others = exceptions.length - 1

  const title = anyExceeded
    ? `${worst.category} is over its budget`
    : worst.status === 'LimitReached'
      ? `${worst.category} has used its whole budget`
      : pendingBillsOnly || committedOnly
      ? `${worst.category} is projected over its budget`
      : `${worst.category} is pacing over its budget`

  return (
    <NoticeCard
      tone={anyExceeded ? 'urgent' : 'attention'}
      icon={anyExceeded ? <AlertTriangle /> : <Gauge />}
      titleId="category-watch-exception"
      title={title}
      description={(
        <>
          {worst.status === 'Exceeded' ? (
            <>Spent {formatSensitive(worst.spent)} of {formatSensitive(worst.limit)} — {formatSensitive(Math.abs(worst.remaining))} over.</>
          ) : worst.status === 'LimitReached' ? (
            <>Spent {formatSensitive(worst.spent)} of {formatSensitive(worst.limit)}; nothing left this cycle.</>
          ) : committedOnly && !pendingBillsOnly ? (
            <>Spent {formatSensitive(worst.spent)} of {formatSensitive(worst.limit)}; bills still due take it to {formatSensitive(worst.spent + worst.pendingCommitted)}.</>
          ) : pendingBillsOnly ? (
            <>Nothing spent yet; {formatSensitive(worst.pendingCommitted)} in upcoming bills against {formatSensitive(worst.limit)}.</>
          ) : (
            <>Spent {formatSensitive(worst.spent)} of {formatSensitive(worst.limit)}; at this pace, finish near {formatSensitive(worst.projectedSpend)}.</>
          )}
          {others > 0 && ` ${others} more ${others === 1 ? 'needs' : 'need'} a look.`}
        </>
      )}
      actions={(
        <Button variant="secondary" size="sm" onClick={() => onOpenCategoryLimits(worst.category)}>
          See categories
          <ChevronRight className="size-3.5" aria-hidden="true" />
        </Button>
      )}
    >
      <Meter
        size="sm"
        percent={Math.min(100, worst.percentUsed * 100)}
        tone={worst.status === 'Exceeded' ? 'bg-red-500' : 'bg-amber-500'}
        label={`${worst.category} budget used`}
        valueHidden={isMasked}
      />
    </NoticeCard>
  )
}
