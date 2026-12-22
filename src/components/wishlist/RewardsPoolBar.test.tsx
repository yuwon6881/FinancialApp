import React from 'react'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { SavingsGoal } from '../../types'
import { summarizePool } from '../../lib/savingsGoals'
import { RewardsPoolBar } from './RewardsPoolBar'

const today = new Date(2026, 7, 10)
const goal = (over: Partial<SavingsGoal> = {}): SavingsGoal => ({
  id: 7, name: 'Car Maintenance', fundingBucket: 'Rewards', targetAmount: 420, earmarkedAmount: 300, targetDate: '2026-08-20',
  priority: 'Medium', status: 'active', isRecurring: false, recurrenceMonths: 12, cycleFundedAmount: 0, createdAt: '2026-01-01T00:00:00.000Z', ...over,
})
const money = (value: number) => `RM ${value.toFixed(2)}`

function renderBar(
  { goals = [goal()], balance = 1050, bills = 50 }: { goals?: SavingsGoal[]; balance?: number; bills?: number } = {},
  props: Partial<React.ComponentProps<typeof RewardsPoolBar>> = {},
) {
  return render(
    <RewardsPoolBar
      summary={summarizePool(goals, balance, today, 1, bills, 'Rewards')}
      formatSensitive={money}
      hideSensitive={false}
      isOffline={false}
      onFundCycle={() => undefined}
      {...props}
    />,
  )
}

const breakdown = () => [...document.querySelectorAll('dl > div')]
  .map(row => [row.querySelector('dt')?.textContent, row.querySelector('dd')?.textContent])

describe('RewardsPoolBar', () => {
  it('spells the breakdown out down to what is safe to spend', () => {
    renderBar()
    expect(breakdown()).toEqual([
      ['Rewards balance', 'RM 1050.00'],
      ['Bills still to pay', '− RM 50.00'],
      ['Set aside for commitments', '− RM 300.00'],
      ['Free to spend', 'RM 700.00'],
      ['Due to commitments', '− RM 120.00'],
      ['Safe to spend', 'RM 580.00'],
    ])
    expect(screen.getByText('RM 580.00', { selector: 'span.text-title' })).toBeTruthy()
  })

  it('leads the bar with free money and marks what this cycle still owes', () => {
    const { container, unmount } = renderBar()
    const keys = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-pool-segment]')].map(item => item.dataset.poolSegment)
    expect(keys(container)).toEqual(['free', 'due', 'committed'])
    unmount()
    expect(keys(renderBar({ goals: [goal({ earmarkedAmount: 420 })] }).container)).toEqual(['free', 'committed'])
  })

  it('offers the amount that will really move, and nothing when nothing can', () => {
    const { unmount } = renderBar()
    expect(screen.getByRole('button', { name: 'Set aside RM 120.00' })).toHaveProperty('disabled', false)
    unmount()

    const partly = renderBar({ balance: 390 })
    expect(screen.getByRole('button', { name: 'Set aside RM 40.00' })).toBeTruthy()
    expect(screen.getByText('Commitments need RM 80.00 more than is free this cycle.')).toBeTruthy()
    partly.unmount()

    const none = renderBar({ balance: 350 })
    expect(screen.queryByRole('button', { name: /^Set aside/ })).toBeNull()
    none.unmount()

    renderBar({ goals: [goal({ earmarkedAmount: 420 })] })
    expect(screen.queryByRole('button', { name: /^Set aside/ })).toBeNull()
  })

  it('names what commitments still need even when nothing is free to give them', () => {
    renderBar({ balance: 350 })
    expect(screen.getByText(/your commitments still need this cycle/).textContent)
      .toBe('RM 0.00 free to spend, less the RM 120.00 your commitments still need this cycle')
    expect(screen.queryByText('Nothing else needs this money this cycle')).toBeNull()
  })

  it('does not read the share set aside aloud while balances are hidden', () => {
    const { unmount } = renderBar()
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('30% of your rewards money is set aside for commitments')
    unmount()
    renderBar({}, { hideSensitive: true })
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('How your rewards money is shared out')
  })

  it('keeps the button while its request is in flight', () => {
    renderBar({ balance: 350 }, { isFunding: true })
    const button = screen.getByRole('button', { name: /^Set aside/ })
    expect(button.getAttribute('aria-busy')).toBe('true')
    expect(button).toHaveProperty('disabled', true)
  })

  it('counts bills and a balance below zero into what is overclaimed', () => {
    const { unmount } = renderBar({ balance: 330 })
    expect(screen.getByText('Bills and commitments claim RM 20.00 more than Rewards holds')).toBeTruthy()
    unmount()
    renderBar({ balance: -10 })
    expect(screen.getByText('Bills and commitments claim RM 360.00 more than Rewards holds')).toBeTruthy()
    expect(breakdown()[0]).toEqual(['Rewards balance', 'RM -10.00'])
  })
})
