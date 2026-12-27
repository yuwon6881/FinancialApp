import { describe, expect, it } from 'vitest'
import type { InvestmentPortfolio } from '../types'
import { projectPortfolioAllocation } from './investmentAllocationProjection'
import type { QueuedOp } from './outboxTypes'

const portfolio = {
  instruments: [],
  holdings: [],
  allocation: {
    status: 'OnTrack', appCurrency: 'USD', assignments: [], recommendations: [], incompleteReasons: [],
    plan: { groups: [{ key: 'a', label: 'A', targetPercentage: 100 }], groupingEnabled: true, targetsEnabled: true, watchDrift: 3, alertDrift: 5 },
    sleeves: [],
    contributionPlan: {
      amount: 900, routineContribution: 500, basis: 'median', cyclesObserved: 3, isEstimated: false,
      sleeves: [{ sleeve: 'a', label: 'A', amount: 900, percentageOfContribution: 100, projectedPercentage: 100, projectedDriftPercentagePoints: 0 }],
    },
  },
} as unknown as InvestmentPortfolio

describe('projectPortfolioAllocation', () => {
  it('keeps the usual deposit while a plan change waits to sync, but not how to split it', () => {
    const queued = { id: 'q', entity: 'investmentPlan', type: 'update', targetId: 'three-fund', createdAt: 1, retryCount: 0, payload: { watchDrift: 4 } } as QueuedOp
    const { allocation } = projectPortfolioAllocation(portfolio, [queued])
    expect(allocation.plan.watchDrift).toBe(4)
    expect(allocation.contributionPlan?.routineContribution).toBe(500)
    expect(allocation.contributionPlan?.sleeves).toEqual([])
  })
})
