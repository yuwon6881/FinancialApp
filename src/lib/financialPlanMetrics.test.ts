import { describe, expect, it } from 'vitest'
import type { CategorySummary } from '../types'
import { calculateEssentialsMetric, calculateGrowthMetric, calculateStabilityMetric, incomeShareShifts } from './financialPlanMetrics'

const category = (overrides: Partial<CategorySummary>): CategorySummary => ({
  name: 'Growth', allocation: .2, target: 100, incomeAllocated: 100,
  budget: 0, netChange: 0, remaining: 0, ...overrides,
})

describe('financial plan metrics', () => {
  it('calculates Growth current and projected percentages before clamping each', () => {
    const result = calculateGrowthMetric(category({ netChange: 150, remaining: 150 }), 25)
    expect(result.currentPct).toBe(1)
    expect(result.safePct).toBe(1)
    expect(result.projectedRemaining).toBe(125)
  })

  it('does not take a balance correction for money kept', () => {
    // An account added with 5,000 already in it, beside 40 of a planned 100.
    expect(calculateGrowthMetric(category({ netChange: 5040, remaining: 5040 }), 10, 5000)).toMatchObject({ currentPct: .4, safePct: .3, projectedRemaining: 5030 })
    // And one that lowers the balance does not undo what was kept.
    expect(calculateGrowthMetric(category({ netChange: 20, remaining: 20 }), 0, -80).currentPct).toBe(1)
  })

  it('keeps projected deficits signed', () => {
    expect(calculateGrowthMetric(category({ remaining: 10 }), 25).projectedRemaining).toBe(-15)
    expect(calculateStabilityMetric(category({ remaining: 10 }), 100, 25).projectedBalance).toBe(-15)
  })

  it('uses opening balance plus actual income added for Essentials', () => {
    const result = calculateEssentialsMetric(category({ budget: 50, target: 100, incomeAllocated: 40, remaining: 45 }), 60)
    expect(result.totalAvailable).toBe(90)
    expect(result.currentPct).toBe(.5)
    expect(result.projectedRemaining).toBe(-15)
    expect(result.projectedPct).toBe(0)
  })

  it.each([
    ['a transfer in before any salary', { budget: 0, incomeAllocated: 0, spent: 0, netChange: 1000, remaining: 1000 }, 1000, 1],
    ['a transfer that lifts it out of the red', { budget: -500, incomeAllocated: 0, spent: 0, netChange: 1000, remaining: 500 }, 500, 1],
    ['a transfer on top of salary', { budget: 100, incomeAllocated: 500, spent: 400, netChange: 1100, remaining: 1200 }, 1600, .75],
    ['money moved out, which stays gone', { budget: 0, incomeAllocated: 1000, spent: 0, netChange: 500, remaining: 500 }, 1000, .5],
    ['nothing at all', { budget: 0, incomeAllocated: 0, spent: 0, netChange: 0, remaining: 0 }, 0, 0],
  ] as const)('measures Essentials against everything it had, with %s', (_, figures, available, share) => {
    const result = calculateEssentialsMetric(category(figures), 0)
    expect(result.totalAvailable).toBe(available)
    expect(result.currentPct).toBe(share)
  })

  describe('where a share of income went', () => {
    const split = (...received: number[]) => ['Essentials', 'Growth', 'Stability', 'Rewards'].map((name, index) =>
      category({ name, target: [500, 250, 150, 100][index], incomeAllocated: received[index] }))

    it('is empty when income was split as planned, to the cent', () => {
      expect(incomeShareShifts(split(500, 250, 150, 100))).toEqual({})
      expect(incomeShareShifts(split(500.01, 249.99, 150, 100))).toEqual({})
    })

    it('follows a full fund passing its share on, and other shares putting money back', () => {
      expect(incomeShareShifts(split(500, 400, 0, 100))).toEqual({ Growth: 150, Stability: -150 })
      expect(incomeShareShifts(split(450, 225, 235, 90))).toEqual({ Essentials: -50, Growth: -25, Stability: 85, Rewards: -10 })
    })

    it('claims nothing when the shares do not add up to the income, or Stability had no part in it', () => {
      expect(incomeShareShifts(split(0, 0, 0, 0))).toEqual({})
      expect(incomeShareShifts(split(600, 150, 150, 100))).toEqual({})
    })
  })
})
