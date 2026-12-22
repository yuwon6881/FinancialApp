import { describe, expect, it } from 'vitest'
import type { SavingsGoal } from '../types'
import { commitmentParts, describeDeadline, summarizeCommitmentsCycle } from './commitmentProgress'
import { computePace, summarizePool } from './savingsGoals'

const today = new Date(2026, 6, 15)
const goal = (overrides: Partial<SavingsGoal> = {}): SavingsGoal => ({
  id: 1, name: 'Goal', fundingBucket: 'Rewards', targetAmount: 500, earmarkedAmount: 120, targetDate: '2026-09-15',
  priority: 'Medium', status: 'active', isRecurring: false, recurrenceMonths: 12, cycleFundedKey: '2026-07', cycleFundedAmount: 20,
  createdAt: '2026-01-01T00:00:00.000Z', ...overrides,
})
const paceOf = (item: SavingsGoal) => computePace(item, today, 1, '2026-07')

describe('commitmentParts', () => {
  it('splits the target into before, this cycle, due now and later', () => {
    const item = goal()
    // 400 was left at the start of the cycle over 3 cycles: 133.34 each, 20 of it in.
    expect(commitmentParts(item, paceOf(item))).toEqual({ before: 100, thisCycle: 20, dueNow: 113.34, later: 266.66 })
  })

  it('always adds up to the target, whatever the tally says', () => {
    for (const item of [
      goal({ earmarkedAmount: 5, cycleFundedAmount: 80 }),
      goal({ earmarkedAmount: 500, cycleFundedAmount: 90 }),
      goal({ earmarkedAmount: 0, cycleFundedAmount: 0, targetDate: '2026-06-01' }),
    ]) {
      const parts = commitmentParts(item, paceOf(item))
      expect(parts.before + parts.thisCycle + parts.dueNow + parts.later).toBeCloseTo(item.targetAmount, 2)
      expect(Math.min(...Object.values(parts))).toBeGreaterThanOrEqual(0)
    }
  })
})

describe('describeDeadline', () => {
  it('says how many cycles are left, and stops counting once it is ready or late', () => {
    const at = (overrides: Partial<SavingsGoal>) => { const item = goal(overrides); return describeDeadline(item, paceOf(item)) }
    expect(at({})).toBe('by Sep 15, 2026 · 3 cycles left')
    expect(at({ targetDate: '2026-07-30' })).toBe('by Jul 30, 2026 · last cycle')
    expect(at({ targetDate: '2026-06-30' })).toBe('was due Jun 30, 2026')
    expect(at({ earmarkedAmount: 500 })).toBe('for Sep 15, 2026')
  })
})

describe('summarizeCommitmentsCycle', () => {
  it('adds the buckets up and lists deadlines soonest first across them', () => {
    const goals = [
      goal({ id: 1, targetDate: '2026-12-01', cycleFundedAmount: 0, cycleFundedKey: null, earmarkedAmount: 0, targetAmount: 600 }),
      goal({ id: 2, fundingBucket: 'Growth', targetDate: '2026-07-20', earmarkedAmount: 300, cycleFundedAmount: 100 }),
    ]
    const pools = (['Rewards', 'Growth'] as const).map(bucket => summarizePool(goals, 1000, today, 1, 0, bucket))
    const summary = summarizeCommitmentsCycle(pools)
    // 600 over 6 cycles is 100; the other needs its last 300 of which 100 is in.
    expect(summary).toMatchObject({ required: 400, covered: 100, outstanding: 300, percent: 25, held: 300, activeCount: 2 })
    expect(summary.upcoming.map(entry => entry.goal.id)).toEqual([2, 1])
  })

  it('reads as complete when nothing is asked for', () => {
    expect(summarizeCommitmentsCycle([])).toMatchObject({ required: 0, outstanding: 0, percent: 100, upcoming: [] })
  })
})
