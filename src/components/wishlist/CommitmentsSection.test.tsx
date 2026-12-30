import React from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { SavingsGoal, SavingsGoalFundingBucket } from '../../types'
import { summarizePool } from '../../lib/savingsGoals'
import { CommitmentsSection } from './CommitmentsSection'

const today = new Date(2026, 7, 10)
const goal = (over: Partial<SavingsGoal> = {}): SavingsGoal => ({
  id: 1, name: 'Car service', fundingBucket: 'Rewards', targetAmount: 500, earmarkedAmount: 200, targetDate: '2026-08-20',
  priority: 'Medium', status: 'active', isRecurring: false, recurrenceMonths: 12, cycleFundedAmount: 0, createdAt: '2026-01-01T00:00:00Z', ...over,
})
const completed = goal({ id: 7, name: 'Tokyo trip', status: 'completed', targetAmount: 3000, earmarkedAmount: 0, completedAmount: 2240, completedAt: '2026-07-31T17:30:00Z' })
const money = (value: number) => `$${value.toFixed(2)}`

function renderSection(
  pools: { bucket: SavingsGoalFundingBucket; balance: number; bills?: number; goals: SavingsGoal[] }[],
  props: Partial<React.ComponentProps<typeof CommitmentsSection>> = {},
) {
  return render(
    <CommitmentsSection
      pools={pools.map(pool => summarizePool(pool.goals, pool.balance, today, 1, pool.bills ?? 0, pool.bucket))}
      completedGoals={[]}
      formatSensitive={money}
      hideSensitive={false}
      isOffline={false}
      isBucketFunding={() => false}
      isGoalSyncing={() => false}
      isGoalDeleting={() => false}
      onAddGoal={vi.fn()}
      onEditGoal={vi.fn()}
      onDeleteGoal={vi.fn()}
      onCompleteGoal={vi.fn()}
      onTopUp={vi.fn()}
      onRelease={vi.fn()}
      onFundCycle={vi.fn()}
      {...props}
    />,
  )
}

describe('CommitmentsSection', () => {
  it('lists each commitment under the bucket that pays for it, with that bucket\'s own figures and action', () => {
    const onFundCycle = vi.fn()
    renderSection([
      { bucket: 'Essentials', balance: 1000, bills: 100, goals: [goal({ id: 2, name: 'Course fees', fundingBucket: 'Essentials' })] },
      { bucket: 'Rewards', balance: 5000, goals: [goal()] },
    ], { onFundCycle })

    const essentials = within(screen.getByRole('region', { name: 'Essentials' }))
    expect(essentials.getByText('Course fees')).toBeTruthy()
    expect(essentials.queryByText('Car service')).toBeNull()
    const claims = [...document.querySelectorAll('section')][0].querySelectorAll('dl > div')
    expect([...claims].map(row => row.textContent)).toEqual(['Set aside$200.00', 'Bills to pay$100.00', 'Free$700.00'])

    fireEvent.click(essentials.getByRole('button', { name: 'Set aside $300.00' }))
    expect(onFundCycle).toHaveBeenCalledExactlyOnceWith('Essentials')
  })

  it('offers no set-aside for a commitment saved in Growth before the rule', () => {
    renderSection([
      { bucket: 'Growth', balance: 1000, goals: [goal({ id: 2, name: 'Course fees', fundingBucket: 'Growth' })] },
    ])
    const growth = within(screen.getByRole('region', { name: 'Growth' }))
    expect(growth.getByText('Course fees')).toBeTruthy()
    expect(growth.queryByRole('button', { name: /Set aside/ })).toBeNull()
  })

  it('names only what can move, and says what the bucket cannot give yet', () => {
    renderSection([{ bucket: 'Rewards', balance: 320, goals: [goal()] }])
    expect(screen.getByRole('button', { name: 'Set aside $120.00' })).toBeTruthy()
    expect(screen.getByText('This cycle needs $180.00 more than Rewards has free right now.')).toBeTruthy()
  })

  it('says a funded cycle is done instead of showing a button with nothing to do', () => {
    renderSection([{ bucket: 'Rewards', balance: 900, goals: [goal({ earmarkedAmount: 500 })] }])
    expect(screen.getByText('Done this cycle')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Set aside/ })).toBeNull()
  })

  it('leads with an overclaimed bucket and holds back completing', () => {
    renderSection([{ bucket: 'Rewards', balance: 450, goals: [goal({ earmarkedAmount: 500 })] }])
    expect(screen.getByText(/claim \$50\.00 more than Rewards holds/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Mark Car service done' })).toHaveProperty('disabled', true)
  })

  it('keeps finished commitments folded, with what they really cost and when', () => {
    renderSection([], { completedGoals: [completed, { ...completed, id: 8, name: 'Backup camera', completedAmount: undefined, targetAmount: 950 }] })
    expect(screen.getByText('Nothing being saved for right now')).toBeTruthy()
    const toggle = screen.getByRole('button', { name: /Completed/ })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('$2240.00')).toBeTruthy()
    expect(screen.queryByText('$3000.00')).toBeNull()
    expect(screen.getByText('$950.00')).toBeTruthy()
    // 17:30 UTC on the 31st is already the 1st in the app's time zone.
    expect(screen.getAllByText('Rewards · Aug 1, 2026')).toHaveLength(2)
  })

  it('opens the finished list when search lands on one of its rows', () => {
    renderSection([], { completedGoals: [completed], highlightedId: '7' })
    expect(screen.getByRole('button', { name: /Completed/ }).getAttribute('aria-expanded')).toBe('true')
  })
})
