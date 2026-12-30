/** The four user-facing ledger buckets, shared by recurring payments and savings goals. */
export const RECURRING_LEDGER_CATEGORIES = ['Essentials', 'Growth', 'Stability', 'Rewards'] as const

export type RecurringLedgerCategory = typeof RECURRING_LEDGER_CATEGORIES[number]

export function isRecurringLedgerCategory(value: string): value is RecurringLedgerCategory {
  return (RECURRING_LEDGER_CATEGORIES as readonly string[]).includes(value)
}

/** The four ledger buckets. A commitment saved before the rule below may still name any of them. */
export const SAVINGS_GOAL_FUNDING_BUCKETS = ['Essentials', 'Growth', 'Stability', 'Rewards'] as const

export type SavingsGoalFundingBucket = typeof SAVINGS_GOAL_FUNDING_BUCKETS[number]

/**
 * The buckets a commitment may be funded from. Stability is safety money and Growth is for
 * investing, so setting money aside there for a purchase would work against both. The server
 * refuses the other two as well.
 */
export const COMMITMENT_FUNDING_BUCKETS = ['Essentials', 'Rewards'] as const satisfies readonly SavingsGoalFundingBucket[]

export const COMMITMENT_BUCKET_MESSAGE = 'Commitments can only be funded from Essentials or Rewards.'

export function isCommitmentFundingBucket(value: string): value is typeof COMMITMENT_FUNDING_BUCKETS[number] {
  return (COMMITMENT_FUNDING_BUCKETS as readonly string[]).includes(value)
}
