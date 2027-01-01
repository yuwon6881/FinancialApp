import type { Transaction } from '../types'
import type { IncomeAllocations } from './incomeSplitProjection'

// Mirrors `StabilityPlanRevisionService.PlannedTargets`, held to it by the `plan-targets` fixture.

const SHARES = [
  ['Essentials', 'essentialsAlloc'],
  ['Growth', 'growthAlloc'],
  ['Stability', 'stabilityAlloc'],
  ['Rewards', 'rewardsAlloc'],
] as const

type Bucket = (typeof SHARES)[number][0]
type BucketFigures = Record<Bucket, number>
type IncomeRow = Pick<Transaction, 'amount' | 'date' | 'postedAt'>

const figures = (valueOf: (key: keyof IncomeAllocations) => number) =>
  Object.fromEntries(SHARES.map(([bucket, key]) => [bucket, valueOf(key)])) as BucketFigures

/**
 * What a cycle was meant to set aside for each bucket: every income row at the shares of the plan
 * it was posted under, so a later change of plan does not rewrite an earlier salary. The shares are
 * the targets over the income, or without income those of the plan in force at `closingAt`.
 */
export function plannedTargets<Row extends IncomeRow>(
  income: readonly Row[],
  planFor: (postedAt: number, row?: Row) => IncomeAllocations,
  closingAt: number,
): { targets: BucketFigures; shares: BucketFigures } {
  let total = 0
  const sums: IncomeAllocations = { essentialsAlloc: 0, growthAlloc: 0, stabilityAlloc: 0, rewardsAlloc: 0 }
  for (const row of income) {
    const plan = planFor(Date.parse(row.postedAt ?? row.date), row)
    for (const [, key] of SHARES) sums[key] += row.amount * plan[key]
    total += row.amount
  }
  const closing = total > 0 ? null : planFor(closingAt)
  return {
    targets: figures(key => sums[key]),
    shares: figures(key => closing ? closing[key] : sums[key] / total),
  }
}

/** The last moment of a cycle's final day where the money is kept, which has one offset all year. */
export const financialDayEnd = (date: string) => Date.parse(`${date}T23:59:59.999+08:00`)
