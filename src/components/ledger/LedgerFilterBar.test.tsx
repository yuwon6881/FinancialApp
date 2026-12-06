import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { LedgerFilterBar } from './LedgerFilterBar'

import type { LedgerAccount } from '../../types'

const categories = [
  { id: 'c1', name: 'Food', type: 'outflow' as const },
  { id: 'c2', name: 'Salary', type: 'inflow' as const },
]

const accounts: LedgerAccount[] = [
  { id: 'a1', name: 'CIMB', bucket: 'Essentials', kind: 'Cash', isArchived: false, remaining: 500, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
  { id: 'a2', name: 'Old Card', bucket: 'Essentials', kind: 'CreditCard', isArchived: true, remaining: 0, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
]

function renderFilterBar(overrides: Partial<Parameters<typeof LedgerFilterBar>[0]> = {}) {
  return render(
    <LedgerFilterBar
      showAllCycles={false}
      isMobile={false}
      serverIsFetching={false}
      categories={categories}
      pendingSearchTerm=""
      onPendingSearchChange={vi.fn()}
      onServerSearch={vi.fn()}
      onClearServerSearch={vi.fn()}
      searchTerm=""
      searchMode="contains"
      onSearchModeChange={vi.fn()}
      onSearchTermChange={vi.fn()}
      isFilterDropdownOpen
      onFilterDropdownOpenChange={vi.fn()}
      appliedFilters={[]}
      pendingFilters={[]}
      selectedFilters={['Essentials']}
      onToggleFilter={vi.fn()}
      startDate=""
      onStartDateChange={vi.fn()}
      endDate=""
      onEndDateChange={vi.fn()}
      minAmount=""
      onMinAmountChange={vi.fn()}
      maxAmount=""
      onMaxAmountChange={vi.fn()}
      recurringFilter="all"
      onRecurringFilterChange={vi.fn()}
      wishlistFilter="all"
      onWishlistFilterChange={vi.fn()}
      reloadFilter="all"
      onReloadFilterChange={vi.fn()}
      accounts={accounts}
      accountIds={['a1']}
      onAccountToggle={vi.fn()}
      txType={[]}
      onTxTypeChange={vi.fn()}
      activeAdvancedFilterCount={1}
      onClearFilters={vi.fn()}
      onApplyFilters={vi.fn()}
      sortOrder="date-desc"
      onSortOrderChange={vi.fn()}
      {...overrides}
    />,
  )
}

describe('LedgerFilterBar', () => {
  it('renders selectable pill chips instead of checkboxes for buckets, categories, and accounts', () => {
    const onToggleFilter = vi.fn()
    const onAccountToggle = vi.fn()
    renderFilterBar({ onToggleFilter, onAccountToggle })

    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)

    const essentialsChip = screen.getByRole('button', { name: 'Essentials' })
    expect(essentialsChip.getAttribute('aria-pressed')).toBe('true')

    const foodChip = screen.getByRole('button', { name: 'Food' })
    expect(foodChip.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(foodChip)
    expect(onToggleFilter).toHaveBeenCalledWith('Food')

    const cimbChip = screen.getByRole('button', { name: 'Filter by CIMB' })
    expect(cimbChip.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(cimbChip)
    expect(onAccountToggle).toHaveBeenCalledWith('a1')

    const archivedChip = screen.getByRole('button', { name: 'Filter by Old Card, closed account' })
    expect(archivedChip.getAttribute('aria-pressed')).toBe('false')
  })

  it('includes advanced filters in the Filters trigger accessible label', () => {
    renderFilterBar({
      showAllCycles: true,
      appliedFilters: [],
      selectedFilters: [],
      activeAdvancedFilterCount: 2,
    })

    expect(screen.getByRole('button', { name: '2 filters applied' })).toBeTruthy()
  })
})
