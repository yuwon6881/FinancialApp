import { describe, expect, it } from 'vitest'
import { computeStabilityIouPlan, type StabilityIouEntry } from '../../lib/stabilityIou'
import { readFixture } from './runParity'

interface StabilityIouCase {
  id: string
  why: string
  input: {
    currentCycleKey: string
    putBackThisCycle: number
    entries: StabilityIouEntry[]
    /** Present only where the target limits, or could limit, the plan. */
    roomToTarget?: number | null
  }
  expected: {
    owed: number
    paymentThisCycle: number
    dueThisCycle: number
    isDeferred: boolean
    status: string
    paymentNextCycle: number
    estimatedCyclesLeft: number
    estimatedClearCycleKey: string | null
    shares: Record<string, number>
    schedule: { cycleKey: string; payment: number; owedAfter: number }[]
  }
}

describe('stability IOU parity', () => {
  for (const item of readFixture<StabilityIouCase>('stability-iou')) {
    it(`${item.id}: ${item.why}`, () => {
      const plan = computeStabilityIouPlan(item.input)
      expect(plan.owed).toBeCloseTo(item.expected.owed, 2)
      expect(plan.paymentThisCycle).toBeCloseTo(item.expected.paymentThisCycle, 2)
      expect(plan.dueThisCycle).toBeCloseTo(item.expected.dueThisCycle, 2)
      expect(plan.isDeferred).toBe(item.expected.isDeferred)
      expect(plan.status).toBe(item.expected.status)
      expect(plan.paymentNextCycle).toBeCloseTo(item.expected.paymentNextCycle, 2)
      expect(plan.estimatedCyclesLeft).toBe(item.expected.estimatedCyclesLeft)
      expect(plan.estimatedClearCycleKey ?? null).toBe(item.expected.estimatedClearCycleKey)
      expect(Object.fromEntries(plan.entries.map(entry => [entry.id, entry.share]))).toEqual(item.expected.shares)
      expect(plan.schedule).toEqual(item.expected.schedule)
    })
  }
})
