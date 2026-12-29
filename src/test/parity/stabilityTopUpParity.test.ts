import { describe, expect, it } from 'vitest'
import type { StabilityReloadMovement, StabilityReloadOpening } from '../../lib/stabilityRecovery'
import { largestTopUp } from '../../lib/stabilityTopUpLimit'
import { readFixture } from './runParity'

interface StabilityTopUpCase {
  id: string
  why: string
  input: {
    opening: Omit<StabilityReloadOpening, 'oldestOutstandingDate'> & { oldestOutstandingDate: string | null }
    openingBalance: number
    target: number
    movements: StabilityReloadMovement[]
    salary: { id: string; date: string; postedAt: string; share: number }
    ceiling: number
    held: number
  }
  expected: { largestTopUp: number }
}

describe('stability top-up parity', () => {
  for (const { id, why, input, expected } of readFixture<StabilityTopUpCase>('stability-top-up')) {
    it(`[${id}] ${why}`, () => {
      const { opening, openingBalance, target, movements, salary, ceiling, held } = input
      expect(largestTopUp({
        withoutSalary: {
          opening: { ...opening, oldestOutstandingDate: opening.oldestOutstandingDate ?? undefined },
          openingBalance, target, movements,
        },
        salary, ceiling, held,
      }).amount).toBe(expected.largestTopUp)
    })
  }
})
