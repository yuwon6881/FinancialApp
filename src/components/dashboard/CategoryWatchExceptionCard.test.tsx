import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { CategoryLimitProgress } from '../../types'
import { CategoryWatchExceptionCard } from './CategoryWatchExceptionCard'

const formatCurrency = (amount: number) => `RM ${amount.toFixed(2)}`

function makeProgress(overrides: Partial<CategoryLimitProgress>): CategoryLimitProgress {
  return {
    category: 'Food',
    limit: 400,
    spent: 20,
    remaining: 380,
    pendingCommitted: 0,
    projectedSpend: 600,
    percentUsed: 0.05,
    status: 'Watch',
    ...overrides,
  }
}

describe('CategoryWatchExceptionCard', () => {
  it('describes low-spend early-cycle watch items by pace rather than budget proximity', () => {
    render(
      <CategoryWatchExceptionCard
        items={[makeProgress({})]}
        formatSensitive={formatCurrency}
        onOpenCategoryLimits={vi.fn()}
      />,
    )

    expect(screen.getByText('Food is pacing over its budget')).toBeTruthy()
    expect(screen.queryByText(/close to its budget/)).toBeNull()
    expect(screen.getByText('Spent RM 20.00 of RM 400.00; at this pace, finish near RM 600.00.')).toBeTruthy()
  })

  it('describes zero-spend watch items driven by upcoming bills accurately', () => {
    render(
      <CategoryWatchExceptionCard
        items={[makeProgress({ category: 'Utilities', spent: 0, remaining: 400, pendingCommitted: 450, projectedSpend: 450, percentUsed: 0 })]}
        formatSensitive={formatCurrency}
        onOpenCategoryLimits={vi.fn()}
      />,
    )

    expect(screen.getByText('Utilities is projected over its budget')).toBeTruthy()
    expect(screen.getByText('Nothing spent yet; RM 450.00 in upcoming bills against RM 400.00.')).toBeTruthy()
  })

  it('ranks watch items by projected overshoot ratio before percent spent', () => {
    const onOpenCategoryLimits = vi.fn()
    render(
      <CategoryWatchExceptionCard
        items={[
          makeProgress({ category: 'Transport', limit: 400, spent: 340, remaining: 60, projectedSpend: 440, percentUsed: 0.85 }),
          makeProgress({ category: 'Food', limit: 400, spent: 20, remaining: 380, projectedSpend: 600, percentUsed: 0.05 }),
        ]}
        formatSensitive={formatCurrency}
        onOpenCategoryLimits={onOpenCategoryLimits}
      />,
    )

    expect(screen.getByText('Food is pacing over its budget')).toBeTruthy()
    expect(screen.getByText(/1 more needs a look\./)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'See categories' }))
    expect(onOpenCategoryLimits).toHaveBeenCalledWith('Food')
  })

  it('leads with exceeded categories before pacing watch items', () => {
    render(
      <CategoryWatchExceptionCard
        items={[
          makeProgress({ category: 'Food', limit: 400, spent: 20, projectedSpend: 800, percentUsed: 0.05, status: 'Watch' }),
          makeProgress({ category: 'Dining', limit: 200, spent: 240, remaining: -40, projectedSpend: 240, percentUsed: 1.2, status: 'Exceeded' }),
        ]}
        formatSensitive={formatCurrency}
        onOpenCategoryLimits={vi.fn()}
      />,
    )

    expect(screen.getByText('Dining is over its budget')).toBeTruthy()
    expect(screen.getByText(/Spent RM 240\.00 of RM 200\.00 — RM 40\.00 over\./)).toBeTruthy()
  })
})
