import { describe, expect, it } from 'vitest'
import type { InvestmentPortfolio } from '../types'
import { projectPortfolioAllocation, projectQueuedAllocation } from './investmentAllocationProjection'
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

describe('projectQueuedAllocation', () => {
  it('keeps an investment the queued order does not name at the end, as the server does', () => {
    const assignment = (instrumentId: string, order: number) => ({ instrumentId, symbol: instrumentId, name: instrumentId, order })
    const projected = projectQueuedAllocation(
      { ...portfolio.allocation, assignments: [assignment('new', 0), assignment('a', 1), assignment('b', 2)] },
      [{ id: 'order', entity: 'investmentAllocationOrder', type: 'update', targetId: 'classification', createdAt: 1, retryCount: 0, payload: { instrumentIds: ['b', 'a'] } }],
    )
    expect(projected.assignments.map(item => [item.instrumentId, item.order])).toEqual([['b', 0], ['a', 1], ['new', 2]])
  })
})

describe('projectPortfolioAllocation', () => {
  it('keeps the usual deposit while a plan change waits to sync, but not how to split it', () => {
    const queued = { id: 'q', entity: 'investmentPlan', type: 'update', targetId: 'three-fund', createdAt: 1, retryCount: 0, payload: { watchDrift: 4 } } as QueuedOp
    const { allocation } = projectPortfolioAllocation(portfolio, [queued])
    expect(allocation.plan.watchDrift).toBe(4)
    expect(allocation.contributionPlan?.routineContribution).toBe(500)
    expect(allocation.contributionPlan?.sleeves).toEqual([])
  })
})
