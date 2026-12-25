import React from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { useIsExpanded } from '../../lib/breakpoints'
import { getCategoryDotClass } from '../../lib/categoryColors'
import { BottomSheet } from '../ui/BottomSheet'
import { Button } from '../ui/Button'
import { ChipGroup, FilterChip } from '../ui/FilterChip'
import { CustomSelect } from '../ui/CustomSelect'
import { Toolbar } from '../ui/Toolbar'

const BUCKETS = ['Essentials', 'Growth', 'Stability', 'Rewards'] as const

interface RecurringFilterBarProps {
  selectedCategories: string[]
  sortOrder: string
  onToggleCategoryFilter: (cat: string) => void
  onClearFilters: () => void
  onSortChange: (value: string) => void
  allLabel?: string
  filterAriaLabel?: string
  sortAriaLabel?: string
  sortOptions?: Array<{ value: string; label: string }>
}

/**
 * Filter and sort as one row: the four buckets are chips you toggle in place (any mix of them, or
 * All), with the sort order beside them. Phones and tablets have no room for that row on one line, so
 * there the same controls open from one button, which counts the buckets it is filtering by.
 */
export const RecurringFilterBar: React.FC<RecurringFilterBarProps> = ({
  selectedCategories,
  sortOrder,
  onToggleCategoryFilter,
  onClearFilters,
  onSortChange,
  allLabel = 'All',
  filterAriaLabel = 'Filter recurring payment categories',
  sortAriaLabel = 'Sort recurring payments',
  sortOptions = [
    { value: 'amount-desc', label: 'Amount, high to low' },
    { value: 'amount-asc', label: 'Amount, low to high' },
    { value: 'name-asc', label: 'Name, A to Z' },
    { value: 'due-date', label: 'Due day of the month' },
  ],
}) => {
  const isExpanded = useIsExpanded()
  const [sheetOpen, setSheetOpen] = React.useState(false)
  const activeCount = selectedCategories.length

  const buckets = (
    <ChipGroup label={filterAriaLabel}>
      <FilterChip selected={activeCount === 0} onClick={onClearFilters}>
        {allLabel}
      </FilterChip>
      {BUCKETS.map(bucket => (
        <FilterChip
          key={bucket}
          selected={selectedCategories.includes(bucket)}
          dotClassName={getCategoryDotClass(bucket)}
          onClick={() => onToggleCategoryFilter(bucket)}
        >
          {bucket}
        </FilterChip>
      ))}
    </ChipGroup>
  )
  const sort = (
    <CustomSelect
      ariaLabel={sortAriaLabel}
      value={sortOrder}
      onChange={onSortChange}
      options={sortOptions}
      className="w-full"
    />
  )

  if (!isExpanded) {
    return (
      <>
        <Button
          variant={activeCount > 0 ? 'secondary' : 'tertiary'}
          size="sm"
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          aria-label={activeCount > 0 ? `Filter and sort, ${activeCount} on` : 'Filter and sort'}
          onClick={() => setSheetOpen(true)}
          className="shrink-0 gap-1.5"
        >
          <SlidersHorizontal className="size-3.5" aria-hidden="true" />
          Filter
          {activeCount > 0 && <span className="tabular-nums">{activeCount}</span>}
        </Button>
        <BottomSheet
          isOpen={sheetOpen}
          onClose={() => setSheetOpen(false)}
          title="Filter and sort"
          footer={<Button variant="primary" className="w-full" onClick={() => setSheetOpen(false)}>Done</Button>}
        >
          <div className="space-y-5">
            <div className="space-y-2.5">
              <h3 className="text-label font-medium text-muted-foreground">Bucket</h3>
              {buckets}
            </div>
            <div className="space-y-2.5">
              <h3 className="text-label font-medium text-muted-foreground">Sort by</h3>
              {sort}
            </div>
          </div>
        </BottomSheet>
      </>
    )
  }

  return (
    <Toolbar aria-label="Recurring filters" className="flex-nowrap items-center justify-between gap-3">
      <div className="min-w-0 flex-1">{buckets}</div>
      <div className="w-52 shrink-0">{sort}</div>
    </Toolbar>
  )
}
