import type { ReactNode } from 'react'
import { CheckCircle2, ChevronRight, Filter } from 'lucide-react'
import type { TaxReliefCategorySummary } from '../../../types'
import type { SharedCapGroup } from '../../../lib/taxReliefTotals'
import { cn } from '../../../lib/utils'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Meter } from '../../ui/Meter'
import { Skeleton } from '../../ui/Skeleton'

interface TaxReliefRowsProps {
  /** The reliefs that count on their own. */
  categories: TaxReliefCategorySummary[]
  /** The reliefs that share a cap, under it. */
  groups: SharedCapGroup[]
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
export function TaxReliefRows({ categories, groups, isLoading, currency, hideSensitive, money, selectedIds, onShowDocuments }: TaxReliefRowsProps) {
  // A handful of plain rows: a memo cache for each costs every install more than drawing them again.
  'use no memo'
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

  const row = (category: TaxReliefCategorySummary, group?: SharedCapGroup) => (
    <ReliefRow
      key={category.id}
      category={category}
      group={group}
      currency={currency}
      hideSensitive={hideSensitive}
      money={money}
      isFiltered={selectedIds.includes(category.id)}
      onShowDocuments={onShowDocuments}
    />
  )

  return (
    <ul aria-label="Tax relief categories" className="divide-y divide-border/60">
      {groups.map(group => {
        const { cap, claimed } = group
        const isFull = claimed >= cap.limit && !hideSensitive
        return (
          <li key={cap.id} className="py-2.5" data-testid={`relief-cap-${cap.id}`}>
            <div className={ROW_GRID}>
              <LimitFigures
                name={cap.name}
                nameClassName="font-semibold"
                isFull={isFull}
                claimed={claimed}
                limit={cap.limit}
                hideSensitive={hideSensitive}
                money={money}
                left={isFull ? 'Shared cap reached' : `${money(cap.limit - claimed)} left to share`}
              />
            </div>
            <ul aria-label={`Reliefs that share ${cap.name}`} className="mt-1 divide-y divide-border/60 border-l-2 border-border pl-3 @2xl:border-l-0 @2xl:pl-0">
              {group.reliefs.map(category => row(category, group))}
            </ul>
          </li>
        )
      })}
      {categories.map(category => row(category))}
    </ul>
  )
}

const ROW_GRID = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 @2xl:grid-cols-[minmax(8rem,12rem)_minmax(0,1fr)_auto_6.5rem] @2xl:gap-x-5'

interface LimitFiguresProps {
  name: string
  nameClassName: string
  badge?: ReactNode
  isFull: boolean
  claimed: number
  limit: number
  hideSensitive: boolean
  money: (value: number) => string
  /** What is still open under the bar, in words. */
  left: string
  notes?: ReactNode
}

/** A limit's name, its bar and its figures: the same three cells for a relief and for a cap it shares. */
function LimitFigures({ name, nameClassName, badge, isFull, claimed, limit, hideSensitive, money, left, notes }: LimitFiguresProps) {
  'use no memo'
  const progress = limit > 0 ? Math.min(100, claimed / limit * 100) : 0
  return (
    <>
      {/* Name and claimed figure share the first line on a phone; from @2xl they are
          columns either side of the bar. */}
      <div className="flex min-w-0 items-baseline justify-between gap-3 @2xl:contents">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className={cn('truncate text-body text-foreground', nameClassName)} title={name}>{name}</span>
          {isFull && <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-label="Relief limit reached" />}
          {badge}
        </span>
        <span className="shrink-0 text-right text-label tabular-nums @2xl:order-3">
          <span className="font-semibold text-foreground">{money(claimed)}</span>
          <span className="hidden text-muted-foreground @2xl:inline"> of {money(limit)}</span>
        </span>
      </div>
      <div className="col-start-1 mt-1.5 min-w-0 @2xl:col-start-auto @2xl:order-2 @2xl:mt-0">
        <Meter
          size="sm"
          percent={progress}
          tone={isFull ? 'bg-emerald-500' : 'bg-primary'}
          valueHidden={hideSensitive}
          label={hideSensitive ? `${name} confirmed amount hidden` : `${name} confirmed amount`}
        />
        <p className="mt-1 flex flex-wrap gap-x-2 text-caption text-muted-foreground">
          <span className={cn(isFull && 'font-medium text-emerald-600 dark:text-emerald-400')}>
            {left}
            <span className="@2xl:hidden">{isFull ? ' · ' : ' of '}{money(limit)}</span>
          </span>
          {notes}
        </p>
      </div>
    </>
  )
}

interface ReliefRowProps extends Pick<TaxReliefRowsProps, 'currency' | 'hideSensitive' | 'money' | 'onShowDocuments'> {
  category: TaxReliefCategorySummary
  /** The shared cap this relief counts towards, which can leave it less room than its own limit does. */
  group?: SharedCapGroup
  isFiltered: boolean
}

function ReliefRow({ category, group, currency, hideSensitive, money, isFiltered, onShowDocuments }: ReliefRowProps) {
  'use no memo'
  const isFull = category.limit > 0 && category.confirmedAmount >= category.limit && !hideSensitive
  const ownRoom = Math.max(0, category.limit - category.confirmedAmount)
  const sharedRoom = group ? group.cap.limit - group.claimed : ownRoom
  const isSharedFull = !isFull && sharedRoom <= 0 && ownRoom > 0 && !hideSensitive
  const count = category.documentCount ?? 0
  return (
    <li
      data-filtered={isFiltered || undefined}
      className={cn(ROW_GRID, 'py-2.5')}
      data-testid={`relief-row-${category.id}`}
    >
      <LimitFigures
        name={category.name}
        nameClassName={cn('font-medium', group && '@2xl:pl-4')}
        badge={isFiltered && (
          <Badge tone="accent" className="shrink-0">
            <Filter className="size-3" aria-hidden="true" />
            Filtering
          </Badge>
        )}
        isFull={isFull}
        claimed={category.confirmedAmount}
        limit={category.limit}
        hideSensitive={hideSensitive}
        money={money}
        left={isFull ? 'Limit reached' : isSharedFull ? 'No room left in the shared cap' : `${money(Math.min(ownRoom, sharedRoom))} left`}
        notes={<>
          {category.pendingReviewAmount > 0 && <span className="font-medium text-amber-700 dark:text-amber-300">+{money(category.pendingReviewAmount)} review</span>}
          {Boolean(category.otherCurrencyDocumentCount && category.otherCurrencyDocumentCount > 0) && (
            <span>{category.otherCurrencyDocumentCount} not in {currency}</span>
          )}
        </>}
      />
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
}
