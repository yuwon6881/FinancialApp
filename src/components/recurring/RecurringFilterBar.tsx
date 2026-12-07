import React from 'react'
import { getCategoryDotClass } from '../../lib/categoryColors'
import { ChipRail, FilterChip } from '../ui/FilterChip'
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
 * All), with the sort order beside them. Four choices never needed a popover to hide them in.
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
  return (
    <Toolbar aria-label="Recurring filters" className="flex-nowrap items-center justify-between gap-3 max-sm:flex-col max-sm:items-stretch">
      <div className="min-w-0 flex-1">
        <ChipRail label={filterAriaLabel}>
          <FilterChip selected={selectedCategories.length === 0} onClick={onClearFilters}>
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
        </ChipRail>
      </div>

      <div className="w-full shrink-0 sm:w-52">
        <CustomSelect
          ariaLabel={sortAriaLabel}
          value={sortOrder}
          onChange={onSortChange}
          options={sortOptions}
          className="w-full"
        />
      </div>
    </Toolbar>
  )
}
