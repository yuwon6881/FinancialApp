import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CycleSkeleton } from './CycleSkeleton'

describe('CycleSkeleton', () => {
  it.each(['dashboard', 'reports', 'ledger', 'recurring', 'loans', 'wishlist', 'drafts', 'settings', 'budget', 'budget-categories', 'accounts', 'investments', 'documents'] as const)(
    'provides a layout-specific placeholder for %s',
    variant => {
      render(<CycleSkeleton variant={variant} />)
      expect(screen.getByTestId(`${variant}-skeleton`)).toBeTruthy()
    },
  )

  it('shows the selected goals layout with the one Rewards pool', () => {
    const { container, rerender } = render(<CycleSkeleton variant="wishlist" />)
    expect(screen.getAllByTestId('wishlist-pool-skeleton')).toHaveLength(1)
    expect(container.querySelector('header')).toBeNull()
    expect(container.querySelectorAll('section')).toHaveLength(1)
    expect(container.querySelector('section [data-kind="commitments"][class*="@2xl:grid-cols"]')).toBeTruthy()
    rerender(<CycleSkeleton variant="wishlist" goalsTab="rewards" />)
    expect(screen.getAllByTestId('wishlist-pool-skeleton')).toHaveLength(1)
    // Rewards share the commitment row's grid, strip column included, so both lists line up.
    expect(container.querySelector('section [data-kind="rewards"][class*="@2xl:grid-cols"]')).toBeTruthy()
  })

  it('includes the header and one goals panel for a full-page wishlist skeleton', () => {
    const { container } = render(<CycleSkeleton variant="wishlist" fullPage />)

    expect(container.querySelector('header')).toBeTruthy()
    expect(container.querySelectorAll('section')).toHaveLength(1)
  })
})
