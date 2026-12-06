import type { CategoryLimitProgress } from '../types'
import { roundMoney } from './money'

/**
 * Mirror of the API's CategoryLimitProjection, held to it by the shared
 * `category-limit-projection` parity fixture. The optimistic dashboard and Settings use it so a
 * queued change shows the status the server will send back.
 */
export type CategoryLimitStatus = CategoryLimitProgress['status']
export type CategoryLimitConfidence = NonNullable<CategoryLimitProgress['confidence']>

export interface CategoryLimitSpend {
  recurringSpent: number
  nonRecurringSpent: number
  nonRecurringPurchases: number
  /** Bills still owed this cycle plus outflows dated after today: committed, never pace. */
  committed: number
}

export interface CategoryLimitOutcome {
  spent: number
  committed: number
  projected: number
  status: CategoryLimitStatus
  confidence: CategoryLimitConfidence
}

export interface CategorySpendRow {
  date: string
  amount: number
  recurring: boolean
}

// Below either threshold one purchase stretched across the cycle swings wildly.
export const MINIMUM_OBSERVED_DAYS = 7
export const MINIMUM_PURCHASES = 3

const dayNumber = (isoDate: string) => {
  const [year, month, day] = isoDate.slice(0, 10).split('-').map(Number)
  return Date.UTC(year, month - 1, day) / 86_400_000
}

export function buildCategorySpend(rows: readonly CategorySpendRow[], pending: number, today: string): CategoryLimitSpend {
  const spend: CategoryLimitSpend = { recurringSpent: 0, nonRecurringSpent: 0, nonRecurringPurchases: 0, committed: pending }
  for (const row of rows) {
    if (row.amount >= 0) continue
    const amount = Math.abs(row.amount)
    if (row.date.slice(0, 10) > today) spend.committed += amount
    else if (row.recurring) spend.recurringSpent += amount
    else {
      spend.nonRecurringSpent += amount
      spend.nonRecurringPurchases += 1
    }
  }
  return {
    ...spend,
    recurringSpent: roundMoney(spend.recurringSpent),
    nonRecurringSpent: roundMoney(spend.nonRecurringSpent),
    committed: roundMoney(spend.committed),
  }
}

export function projectCategoryLimit(
  limit: number,
  spend: CategoryLimitSpend,
  start: string,
  end: string,
  today: string,
): CategoryLimitOutcome {
  const spent = roundMoney(spend.recurringSpent + spend.nonRecurringSpent)
  const totalDays = dayNumber(end) - dayNumber(start) + 1
  const elapsedDays = today < start ? 0 : today > end ? totalDays : dayNumber(today) - dayNumber(start) + 1
  const isEnded = today > end
  const certain = roundMoney(spent + spend.committed)
  const lowConfidence = !isEnded && spend.nonRecurringSpent > 0 &&
    (elapsedDays < MINIMUM_OBSERVED_DAYS || spend.nonRecurringPurchases < MINIMUM_PURCHASES)
  let projected = isEnded
    ? spent
    : spend.recurringSpent + spend.committed + (elapsedDays > 0 ? spend.nonRecurringSpent / elapsedDays * totalDays : 0)
  if (!isEnded && projected < certain) projected = certain
  const basis = lowConfidence ? certain : projected
  const status: CategoryLimitStatus = spent > limit ? 'Exceeded'
    : spent === limit ? 'LimitReached'
      : basis > limit ? 'Watch'
        : 'OnTrack'
  return { spent, committed: spend.committed, projected, status, confidence: lowConfidence ? 'Low' : 'Normal' }
}

/**
 * Re-judges a server row against another limit (a draft in Settings) with the same rules, using
 * the figures the row already carries. Without a row there is no pace to project, so only what is
 * spent can be judged: never a projected-overspend Watch.
 */
export function statusForLimit(
  limit: number,
  spent: number,
  progress?: Pick<CategoryLimitOutcome, 'committed' | 'projected' | 'confidence'>,
): CategoryLimitStatus {
  if (spent > limit) return 'Exceeded'
  if (spent === limit) return 'LimitReached'
  if (!progress) return 'OnTrack'
  const basis = progress.confidence === 'Low' ? roundMoney(spent + progress.committed) : progress.projected
  return basis > limit ? 'Watch' : 'OnTrack'
}

/** Worst first: over, nothing left, pacing over, fine. */
export const CATEGORY_LIMIT_STATUS_RANK: Record<CategoryLimitStatus, number> = { Exceeded: 0, LimitReached: 1, Watch: 2, OnTrack: 3 }
