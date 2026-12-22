import { describe, expect, it } from 'vitest'
import type { SavingsGoal } from '../types'
import { summarizePool } from './savingsGoals'

const today = new Date(2026, 6, 15)

function goal(overrides: Partial<SavingsGoal> = {}): SavingsGoal {
  return {
    id: 1,
    name: 'Goal',
    fundingBucket: 'Rewards',
    targetAmount: 1000,
    earmarkedAmount: 0,
    targetDate: '2026-08-05',
    priority: 'Medium',
    status: 'active',
    isRecurring: false,
    recurrenceMonths: 12,
    cycleFundedAmount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('summarizePool', () => {
  it('can fund the cycle from free money', () => {
    const summary = summarizePool([goal()], 5000, today, 1, 0, 'Rewards')

    expect(summary.balance).toBe(5000)
    expect(summary.totalEarmarked).toBe(0)
    expect(summary.unassigned).toBe(5000)
    expect(summary.requiredPerCycleTotal).toBe(500)
    expect(summary.outstandingThisCycleTotal).toBe(500)
    expect(summary.fundableNow).toBe(500)
    expect(summary.uncoveredThisCycle).toBe(0)
  })

  it('says how much of this cycle the bucket cannot give yet, before and after funding what it can', () => {
    const before = summarizePool([goal()], 200, today, 1, 0, 'Rewards')
    expect(before).toMatchObject({ outstandingThisCycleTotal: 500, fundableNow: 200, uncoveredThisCycle: 300 })

    const after = summarizePool(
      [goal({ earmarkedAmount: 200, cycleFundedKey: before.currentCycleKey, cycleFundedAmount: 200 })], 200, today, 1, 0, 'Rewards')
    expect(after).toMatchObject({ outstandingThisCycleTotal: 300, fundableNow: 0, uncoveredThisCycle: 300 })
  })

  it('counts bills and a balance below zero into what is overclaimed', () => {
    const held = [goal({ earmarkedAmount: 300 })]
    expect(summarizePool(held, 450, today, 1, 150, 'Rewards').overclaimed).toBe(0)
    expect(summarizePool(held, 400, today, 1, 150, 'Rewards')).toMatchObject({ overclaimed: 50, unassigned: 0 })
    expect(summarizePool(held, -20, today, 1, 150, 'Rewards')).toMatchObject({ ledgerBalance: -20, balance: 0, overclaimed: 470 })
    // Bills alone are the bucket's problem, not a commitment's.
    expect(summarizePool([goal()], 100, today, 1, 150, 'Rewards').overclaimed).toBe(0)
  })

  it('holds pending Rewards bills and excludes completed commitments', () => {
    const summary = summarizePool([
      goal({ id: 1, earmarkedAmount: 300 }),
      goal({ id: 2, status: 'completed', earmarkedAmount: 200 }),
    ], 1000, today, 1, 150, 'Rewards')

    expect(summary.balance).toBe(850)
    expect(summary.totalEarmarked).toBe(300)
    expect(summary.unassigned).toBe(550)
    expect(summary.activeGoals.map(item => item.id)).toEqual([1])
  })
})
