import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { GoalPoolSummary } from '../../lib/savingsGoals'
import type { SavingsGoal } from '../../types'
import { CommitmentsSection } from './CommitmentsSection'

const basePool: GoalPoolSummary = {
  fundingBucket: 'Rewards',
  balance: 5000,
  totalEarmarked: 0,
  unassigned: 5000,
  requiredPerCycleTotal: 0,
  fundedThisCycleTotal: 0,
  outstandingThisCycleTotal: 0,
  paceShortfall: 0,
  hasUnfinishedGoals: false,
  activeGoals: [],
  paces: new Map(),
  currentCycleKey: '2026-12',
}

const completedGoal: SavingsGoal = {
  id: 7,
  name: 'Tokyo trip',
  targetAmount: 3000,
  earmarkedAmount: 0,
  cycleFundedAmount: 0,
  completedAmount: 2240,
  targetDate: '2026-12-31',
  priority: 'Medium',
  status: 'completed',
  isRecurring: false,
  recurrenceMonths: 12,
  fundingBucket: 'Rewards',
  createdAt: '2026-01-01T00:00:00Z',
}

describe('CommitmentsSection', () => {
  it('shows the settled completedAmount on finished commitments and falls back to targetAmount', () => {
    render(
      <CommitmentsSection
        pool={basePool}
        completedGoals={[
          completedGoal,
          { ...completedGoal, id: 8, name: 'Backup camera', completedAmount: undefined, targetAmount: 950 },
        ]}
        formatSensitive={value => `$${value.toFixed(2)}`}
        hideSensitive={false}
        isGoalSyncing={() => false}
        isGoalDeleting={() => false}
        onAddGoal={vi.fn()}
        onEditGoal={vi.fn()}
        onDeleteGoal={vi.fn()}
        onCompleteGoal={vi.fn()}
        onTopUp={vi.fn()}
        onRelease={vi.fn()}
      />,
    )

    expect(screen.getByText('$2240.00')).toBeTruthy()
    expect(screen.queryByText('$3000.00')).toBeNull()
    expect(screen.getByText('$950.00')).toBeTruthy()
  })
})
