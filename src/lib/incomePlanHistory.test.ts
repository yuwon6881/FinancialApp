import { describe, expect, it } from 'vitest'
import type { IncomePlanRevision } from '../types'
import { historicalIncomePlan, planAtPostingTime, sharesForPlan } from './incomePlanHistory'
import { getIncomeSplitAmounts } from './incomeSplitProjection'

const today = { essentialsAlloc: 0.5, growthAlloc: 0.25, stabilityAlloc: 0.05, rewardsAlloc: 0.2, stabilityOverflowRedirect: 'Split: Growth 50%, Rewards 50%' }
const revision = (effectiveAt: string, plan: Partial<IncomePlanRevision>): IncomePlanRevision => ({
  effectiveAt, target: 700, essentialsAlloc: null, growthAlloc: null, stabilityAlloc: 0.15, rewardsAlloc: null, stabilityOverflowRedirect: null, ...plan,
})

describe('sharesForPlan (mirrors IncomeSplitPlanner.SharesForPlan)', () => {
  it('keeps a plan that already totals 1', () => {
    expect(sharesForPlan(0.5, 0.25, 0.2, 0.05)).toEqual({ essentialsAlloc: 0.5, growthAlloc: 0.25, stabilityAlloc: 0.05, rewardsAlloc: 0.2 })
  })

  it('scales today\'s other shares around an earlier Stability share, to the same cents as the server', () => {
    const shares = sharesForPlan(0.5, 0.25, 0.2, 0.15)
    expect(shares.stabilityAlloc).toBe(0.15)
    expect(getIncomeSplitAmounts({ ledgerCategory: 'Income', amount: 1000, stabilityRecoveryTopUpAmount: 0 }, shares)
      .map(row => row.amount)).toEqual([447.37, 223.68, 150, 178.95])
  })

  it('sends the rest to Essentials when no other share is set', () => {
    expect(sharesForPlan(0, 0, 0, 0.4)).toEqual({ essentialsAlloc: 0.6, growthAlloc: 0, stabilityAlloc: 0.4, rewardsAlloc: 0 })
  })
})

describe('historicalIncomePlan', () => {
  const history = [
    revision('1970-01-01T00:00:00.000Z', { stabilityAlloc: 0.15 }),
    revision('2026-03-01T00:00:00.000Z', { essentialsAlloc: 0.4, growthAlloc: 0.3, stabilityAlloc: 0.1, rewardsAlloc: 0.2, stabilityOverflowRedirect: 'Rewards 100%' }),
    revision('2026-06-01T00:00:00.000Z', { ...today }),
  ]

  it('uses the whole recorded plan of the salary\'s own time', () => {
    expect(historicalIncomePlan(today, history, '2026-04-10T00:00:00.000Z')).toEqual({
      essentialsAlloc: 0.4, growthAlloc: 0.3, stabilityAlloc: 0.1, rewardsAlloc: 0.2, stabilityOverflowRedirect: 'Rewards 100%', stabilityTarget: 700,
    })
  })

  it('falls back to today\'s values for what an early plan did not record', () => {
    const plan = historicalIncomePlan(today, history, '2025-01-01T00:00:00.000Z')
    expect(plan?.stabilityAlloc).toBe(0.15)
    expect(plan?.stabilityOverflowRedirect).toBe(today.stabilityOverflowRedirect)
    expect((plan?.essentialsAlloc ?? 0) + (plan?.growthAlloc ?? 0) + (plan?.rewardsAlloc ?? 0)).toBeCloseTo(0.85, 12)
  })

  it('leaves the current plan, queued changes included, to the caller from the newest plan on', () => {
    expect(historicalIncomePlan(today, history, '2026-06-01T00:00:00.000Z')).toBeNull()
    expect(historicalIncomePlan(today, undefined, '2025-01-01T00:00:00.000Z')).toBeNull()
    expect(historicalIncomePlan(today, history, undefined)).toBeNull()
  })

  it('lets the form save an existing row with its own time\'s plan, target included, against today\'s balance', () => {
    const formPlan = { ...today, stabilityBalance: 200, stabilityTarget: 1000 }
    expect(planAtPostingTime(formPlan, history, '2026-04-10T00:00:00.000Z')).toEqual({
      essentialsAlloc: 0.4, growthAlloc: 0.3, stabilityAlloc: 0.1, rewardsAlloc: 0.2, stabilityOverflowRedirect: 'Rewards 100%',
      stabilityBalance: 200, stabilityTarget: 700,
    })
    expect(planAtPostingTime(formPlan, history, undefined)).toBe(formPlan)
  })
})
