import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { CategoryCleanupSuggestion } from '../../lib/api'
import type { TransactionCategory } from '../../types'
import { CategoryCleanupReviewPanel } from './CategoryCleanupReviewPanel'

const consolidate: CategoryCleanupSuggestion = {
  id: 'cleanup-low-use-coffee', type: 'consolidate', title: 'Consolidate Coffee', summary: 'Used 2 times recently.',
  categories: ['Coffee'], affectedTransactionCount: 400, recentTransactionCount: 2, affectedRecurringPaymentCount: 3,
  spendingGuideCategories: ['Coffee'], confidence: 0.95,
}

const categories: TransactionCategory[] = [
  { id: 'coffee', name: 'Coffee', type: 'outflow' },
  { id: 'dining', name: 'Dining', type: 'outflow' },
  { id: 'salary', name: 'Salary', type: 'inflow' },
  { id: 'misc', name: 'Misc', type: 'both' },
]

const renderPanel = (onDismiss = vi.fn()) => render(
  <CategoryCleanupReviewPanel
    open
    error={null}
    reviewing={false}
    suggestions={[consolidate]}
    editableCategories={categories}
    consolidateTargets={{}}
    setConsolidateTargets={vi.fn()}
    applyingId={null}
    canApply
    onClose={vi.fn()}
    onApply={vi.fn()}
    onDismiss={onDismiss}
  />,
)

describe('CategoryCleanupReviewPanel', () => {
  it('states the lifetime impact and the spending limit a consolidation ends', () => {
    renderPanel()

    expect(screen.getByText('Used 2 times recently. Applying it moves 400 ledger entries and 3 recurring payments.')).toBeTruthy()
    expect(screen.getByText(/Coffee has a spending limit that stops being tracked/)).toBeTruthy()
    expect(screen.getByRole('button', { name: '400 ledger entries move' })).toBeTruthy()
  })

  it('offers only destinations that accept money out', () => {
    renderPanel()

    fireEvent.click(screen.getByRole('combobox', { name: 'Category consolidation target' }))
    const options = screen.getAllByRole('option').map(option => option.textContent)
    expect(options).toContain('Dining')
    expect(options).toContain('Misc')
    expect(options).not.toContain('Salary')
  })

  it('can set a suggestion aside', () => {
    const onDismiss = vi.fn()
    renderPanel(onDismiss)

    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    expect(onDismiss).toHaveBeenCalledWith(consolidate)
  })
})
