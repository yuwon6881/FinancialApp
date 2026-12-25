import React from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RecurringFilterBar } from './RecurringFilterBar'

function renderFilterBar(overrides: Partial<React.ComponentProps<typeof RecurringFilterBar>> = {}) {
  const props: React.ComponentProps<typeof RecurringFilterBar> = {
    selectedCategories: [],
    sortOrder: 'amount-desc',
    onToggleCategoryFilter: vi.fn(),
    onClearFilters: vi.fn(),
    onSortChange: vi.fn(),
    ...overrides,
  }

  return { ...render(<RecurringFilterBar {...props} />), props }
}

const jsdomWidth = window.innerWidth

describe('RecurringFilterBar below the expanded tier', () => {
  afterEach(() => { window.innerWidth = jsdomWidth })

  it.each([390, 768])('at %d px keeps every control behind one button that says how many buckets it is filtering by', width => {
    window.innerWidth = width
    const { props } = renderFilterBar({ selectedCategories: ['Growth', 'Rewards'] })
    expect(screen.queryByRole('group')).toBeNull()
    expect(screen.queryByRole('combobox')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Filter and sort, 2 on' }))
    const sheet = screen.getByRole('dialog', { name: 'Filter and sort' })
    expect(within(sheet).getByRole('combobox', { name: 'Sort recurring payments' })).toBeTruthy()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Essentials' }))
    expect(props.onToggleCategoryFilter).toHaveBeenCalledWith('Essentials')

    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('RecurringFilterBar', () => {
  it('shows every bucket as a chip, with All pressed while nothing is filtered', () => {
    renderFilterBar()
    const group = screen.getByRole('group', { name: 'Filter recurring payment categories' })
    expect(group.querySelectorAll('button')).toHaveLength(5)
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Rewards' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('toggles a bucket and clears back to All', () => {
    const { props } = renderFilterBar({ selectedCategories: ['Growth'] })
    expect(screen.getByRole('button', { name: 'Growth' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(screen.getByRole('button', { name: 'Essentials' }))
    expect(props.onToggleCategoryFilter).toHaveBeenCalledWith('Essentials')
    fireEvent.click(screen.getByRole('button', { name: 'All' }))
    expect(props.onClearFilters).toHaveBeenCalled()
  })
})
