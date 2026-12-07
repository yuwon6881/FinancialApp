import React, { useState } from 'react'
import { Search } from 'lucide-react'
import type { TransactionCategory } from '../../types'
import { getCategoryDotClass } from '../../lib/categoryColors'
import { LEDGER_BUCKETS } from '../../lib/transactionFilters'
import { Input } from '../ui/Input'
import { ChipGroup, ChipRail, FilterChip } from '../ui/FilterChip'

/** Past this many categories the list is long enough that finding one by eye is slower than typing. */
export const CATEGORY_SEARCH_THRESHOLD = 12

export interface LedgerCategoryChecklistProps {
  checkboxFilters: string[]
  availableCategories: TransactionCategory[]
  onToggleFilter: (filterName: string) => void
}

export const LedgerCategoryChecklist: React.FC<LedgerCategoryChecklistProps> = ({
  checkboxFilters,
  availableCategories,
  onToggleFilter,
}) => {
  const [query, setQuery] = useState('')
  const showSearch = availableCategories.length > CATEGORY_SEARCH_THRESHOLD
  const needle = showSearch ? query.trim().toLocaleLowerCase() : ''
  const visibleCategories = needle
    ? availableCategories.filter(category => category.name.toLocaleLowerCase().includes(needle))
    : availableCategories
  const categoryNames = new Set(availableCategories.map(category => category.name))
  // Counted over every category, not just the matches, so a search never hides that a filter is on.
  const selectedCategoryCount = checkboxFilters.filter(name => categoryNames.has(name)).length

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex min-w-0 flex-col gap-2">
        <span className="block text-label font-medium text-muted-foreground">Ledger categories</span>
        <ChipGroup label="Ledger Categories">
          {LEDGER_BUCKETS.map(bucket => (
            <FilterChip
              key={bucket}
              selected={checkboxFilters.includes(bucket)}
              dotClassName={getCategoryDotClass(bucket)}
              onClick={() => onToggleFilter(bucket)}
            >
              {bucket}
            </FilterChip>
          ))}
        </ChipGroup>
      </div>

      {availableCategories.length > 0 && (
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-label font-medium text-muted-foreground">Categories</span>
            {selectedCategoryCount > 0 && (
              <span className="text-caption text-muted-foreground tabular-nums">{selectedCategoryCount} selected</span>
            )}
          </div>
          {showSearch && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                type="text"
                enterKeyHint="search"
                value={query}
                onChange={event => setQuery(event.target.value)}
                onClear={() => setQuery('')}
                clearLabel="Clear category search"
                placeholder={`Find among ${availableCategories.length} categories`}
                aria-label="Find a category"
                controlSize="sm"
                className="pl-8"
              />
            </div>
          )}
          {visibleCategories.length > 0 ? (
            <ChipRail label="Categories" count={visibleCategories.length} maxRows={3}>
              {visibleCategories.map(category => (
                <FilterChip
                  key={category.id}
                  selected={checkboxFilters.includes(category.name)}
                  dotClassName={getCategoryDotClass(category.name)}
                  onClick={() => onToggleFilter(category.name)}
                >
                  {category.name}
                </FilterChip>
              ))}
            </ChipRail>
          ) : (
            <p role="status" className="py-2 text-caption text-muted-foreground">No category matches “{query.trim()}”.</p>
          )}
        </div>
      )}
    </div>
  )
}
