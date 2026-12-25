import { CheckCircle2, ChevronRight, Filter } from 'lucide-react'
import type { TaxReliefCategorySummary } from '../../../types'
import { cn } from '../../../lib/utils'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Meter } from '../../ui/Meter'
import { Skeleton } from '../../ui/Skeleton'

interface TaxReliefRowsProps {
  categories: TaxReliefCategorySummary[]
  isLoading: boolean
  currency: string
  hideSensitive: boolean
  money: (value: number) => string
  /** The relief categories the document list is currently narrowed to, marked on their rows. */
  selectedIds: string[]
  /** Narrows the document list to one category and brings it into view. */
  onShowDocuments: (categoryId: string) => void
}

/**
 * One row per relief: what is claimed against its limit, as a bar and as figures. The row itself is
 * not a control; its one action is the explicit "n docs" link at the end.
 */
export function TaxReliefRows({ categories, isLoading, currency, hideSensitive, money, selectedIds, onShowDocuments }: TaxReliefRowsProps) {
  if (isLoading) {
    return (
      // The rows themselves, unfilled: a shaded block here was a surface the loaded list never has.
      <div role="status">
        <span className="sr-only">Loading tax relief…</span>
        <ul aria-hidden="true" className="divide-y divide-border/60">
          {[0, 1, 2].map(index => (
            <li key={index} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-2.5 @2xl:grid-cols-[minmax(8rem,12rem)_minmax(0,1fr)_6.5rem] @2xl:gap-x-5">
              <Skeleton className="h-4 w-32 max-w-full" />
              <Skeleton className="h-4 w-20 justify-self-end @2xl:order-3" />
              <div className="col-span-2 space-y-1.5 @2xl:order-2 @2xl:col-span-1">
                <Skeleton className="h-1.5 w-full rounded-full" />
                <Skeleton className="h-3 w-28" />
              </div>
            </li>
          ))}
        </ul>
      </div>
    )
  }

  return (
    <ul aria-label="Tax relief categories" className="divide-y divide-border/60">
      {categories.map(category => {
        const progress = category.limit > 0 ? Math.min(100, category.confirmedAmount / category.limit * 100) : 0
        const full = category.limit > 0 && progress >= 100
        const filtered = selectedIds.includes(category.id)
        const count = category.documentCount ?? 0
        return (
          <li
            key={category.id}
            data-filtered={filtered || undefined}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-2.5 @2xl:grid-cols-[minmax(8rem,12rem)_minmax(0,1fr)_auto_6.5rem] @2xl:gap-x-5"
            data-testid={`relief-row-${category.id}`}
          >
            {/* Name and claimed figure share the first line on a phone; from @2xl they are
                columns either side of the bar. */}
            <div className="flex min-w-0 items-baseline justify-between gap-3 @2xl:contents">
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-body font-medium text-foreground" title={category.name}>{category.name}</span>
                {full && !hideSensitive && <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-label="Relief limit reached" />}
                {filtered && (
                  <Badge tone="accent" className="shrink-0">
                    <Filter className="size-3" aria-hidden="true" />
                    Filtering
                  </Badge>
                )}
              </span>
              <span className="shrink-0 text-right text-label tabular-nums @2xl:order-3">
                <span className="font-semibold text-foreground">{money(category.confirmedAmount)}</span>
                <span className="hidden text-muted-foreground @2xl:inline"> of {money(category.limit)}</span>
              </span>
            </div>
            <div className="col-start-1 mt-1.5 min-w-0 @2xl:col-start-auto @2xl:order-2 @2xl:mt-0">
              <Meter
                size="sm"
                percent={progress}
                tone={full && !hideSensitive ? 'bg-emerald-500' : 'bg-primary'}
                valueHidden={hideSensitive}
                label={hideSensitive ? `${category.name} confirmed amount hidden` : `${category.name} confirmed amount`}
              />
              <p className="mt-1 flex flex-wrap gap-x-2 text-caption text-muted-foreground">
                <span className={cn(full && !hideSensitive && 'font-medium text-emerald-600 dark:text-emerald-400')}>
                  {full && !hideSensitive ? 'Limit reached' : `${money(Math.max(0, category.limit - category.confirmedAmount))} left`}
                  <span className="@2xl:hidden">{full && !hideSensitive ? ' · ' : ' of '}{money(category.limit)}</span>
                </span>
                {category.pendingReviewAmount > 0 && <span className="font-medium text-amber-700 dark:text-amber-300">+{money(category.pendingReviewAmount)} review</span>}
                {Boolean(category.otherCurrencyDocumentCount && category.otherCurrencyDocumentCount > 0) && (
                  <span>{category.otherCurrencyDocumentCount} not in {currency}</span>
                )}
              </p>
            </div>
            {/* A fixed-width slot, with the link and the "No docs" note both starting at the
                same inset, so the column reads as one straight edge whichever a row has. */}
            <div className="col-start-2 row-span-2 row-start-1 flex w-23 @2xl:order-4 @2xl:w-26 @2xl:col-start-auto @2xl:row-span-1 @2xl:row-start-auto">
              {count > 0 ? (
                <Button
                  variant="tertiary"
                  size="sm"
                  type="button"
                  onClick={() => onShowDocuments(category.id)}
                  aria-label={`Show ${count} ${count === 1 ? 'doc' : 'docs'} in ${category.name}`}
                  className="w-full justify-between gap-0.5 px-2.5 text-accent-ink hover:text-accent-ink"
                >
                  <span className="tabular-nums">{count} {count === 1 ? 'doc' : 'docs'}</span>
                  <ChevronRight className="size-4" aria-hidden="true" />
                </Button>
              ) : (
                <span className="inline-flex w-full items-center px-2.5 text-label text-muted-foreground">No docs</span>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
