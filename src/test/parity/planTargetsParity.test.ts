import { describe, expect, it } from 'vitest'
import { incomeAllocationsAt } from '../../lib/outboxProjectionRows'
import { plannedTargets } from '../../lib/planTargets'
import { isReportableIncome } from '../../lib/transactionReportSemantics'
import type { IncomeAllocations } from '../../lib/incomeSplitProjection'
import type { IncomePlanRevision, Transaction } from '../../types'
import { readFixture } from './runParity'

interface PlanTargetsCase {
  id: string
  why: string
  input: {
    setting: IncomeAllocations
    history: IncomePlanRevision[]
    rows: Pick<Transaction, 'amount' | 'category' | 'ledgerCategory' | 'postedAt' | 'date'>[]
    closingAt: string
  }
  expected: Record<'targets' | 'shares', Record<string, number>>
}

const rounded = (values: Record<string, number>) =>
  Object.fromEntries(Object.entries(values).map(([name, value]) => [name, Math.round(value * 1e6) / 1e6]))

describe('plan targets parity', () => {
  for (const { id, why, input, expected } of readFixture<PlanTargetsCase>('plan-targets')) {
    it(`[${id}] ${why}`, () => {
      const { targets, shares } = plannedTargets(
        input.rows.filter(isReportableIncome),
        postedAt => incomeAllocationsAt(input.setting, [], postedAt, input.history)!,
        Date.parse(input.closingAt),
      )
      expect({ targets: rounded(targets), shares: rounded(shares) }).toEqual(expected)
    })
  }
})
