import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { SavingsGoal } from '../../types'
import { cycleKeyFor } from '../../lib/savingsGoals'
import { financialDate } from '../../lib/financialDate'
import { UnfundedCommitmentsCard } from './UnfundedCommitmentsCard'

function goal(overrides: Partial<SavingsGoal> = {}): SavingsGoal {
  return {
    id: 1,
    name: 'Car Insurance',
    targetAmount: 1200,
    earmarkedAmount: 0,
    fundingBucket: 'Essentials',
    targetDate: '2027-06-01',
    priority: 'High',
    status: 'active',
    isRecurring: false,
    recurrenceMonths: 12,
    cycleFundedKey: null,
    cycleFundedAmount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('UnfundedCommitmentsCard', () => {
  it('renders nothing when every active commitment is funded for the current cycle', () => {
    const today = new Date(`${financialDate()}T00:00:00`)
    const cycleKey = cycleKeyFor(today, 28)
    const { container } = render(
      <UnfundedCommitmentsCard
        savingsGoals={[
          goal({ earmarkedAmount: 1200, cycleFundedKey: cycleKey, cycleFundedAmount: 1200 }),
          goal({ id: 2, status: 'completed' }),
        ]}
        cycleDay={28}
        formatSensitive={v => `RM ${v.toFixed(2)}`}
        onOpenCommitments={vi.fn()}
      />,
    )
    expect(container.firstChild).toBeNull()
  })

  it('surfaces unfunded commitments across buckets and opens Commitments on click', () => {
    const onOpenCommitments = vi.fn()
    render(
      <UnfundedCommitmentsCard
        savingsGoals={[
          goal({ id: 10, name: 'Car Insurance', fundingBucket: 'Essentials', targetAmount: 600 }),
          goal({ id: 11, name: 'Holiday Fund', fundingBucket: 'Growth', targetAmount: 600, priority: 'Medium' }),
        ]}
        cycleDay={28}
        formatSensitive={v => `RM ${v.toFixed(2)}`}
        onOpenCommitments={onOpenCommitments}
      />,
    )

    expect(screen.getByText('2 commitments need funding')).toBeDefined()
    expect(screen.getByText(/Car Insurance \(Essentials\) and 1 other/)).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: /Fund commitments/i }))
    expect(onOpenCommitments).toHaveBeenCalledWith(undefined)
  })

  it('passes the single commitment id when only one commitment needs funding', () => {
    const onOpenCommitments = vi.fn()
    render(
      <UnfundedCommitmentsCard
        savingsGoals={[goal({ id: 42, name: 'Annual Tax', fundingBucket: 'Stability', targetAmount: 600 })]}
        cycleDay={28}
        formatSensitive={v => `RM ${v.toFixed(2)}`}
        onOpenCommitments={onOpenCommitments}
      />,
    )

    expect(screen.getByText('1 commitment needs funding')).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: /Fund commitments/i }))
    expect(onOpenCommitments).toHaveBeenCalledWith(42)
  })
})
