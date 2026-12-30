import type { DraftTransaction, SavingsGoal, Transaction } from '../types'
import { bucketAmount } from './bucketAttribution'
import { roundMoney } from './money'
import {
  getBucketOutflowWarning,
  outflowUsesCommitments,
  type BucketOutflowWarning,
  type BucketWarningContext,
  type OutflowBucket,
} from './transactionBucketWarnings'

const BUCKETS: readonly OutflowBucket[] = ['Essentials', 'Growth', 'Stability', 'Rewards']

/** A transfer the person agreed may take money set aside for commitments, and how far it went. */
export interface ConfirmedCommitmentMove {
  source: string
  amount: number
  shortfall: number
}

/** The answer holds for the transfer it was given for: more money, or a bucket left shorter, asks again. */
export function coversCommitmentMove(
  confirmed: ConfirmedCommitmentMove | null | undefined,
  move: ConfirmedCommitmentMove,
): boolean {
  return Boolean(confirmed) && confirmed!.source === move.source
    && confirmed!.amount === move.amount && move.shortfall <= confirmed!.shortfall
}

export interface DraftQueueContext extends BucketWarningContext {
  savingsGoals?: readonly SavingsGoal[]
  /** The last day of the current cycle; a later draft leaves this cycle's balances alone. */
  cycleEnd: string
}

export interface DraftBucketReview {
  warning: BucketOutflowWarning
  /** A transfer taking money set aside for commitments that nobody has agreed to yet. */
  needsConfirmation: boolean
}

const countsThisCycle = (draft: Pick<Transaction, 'date'>, cycleEnd: string) => draft.date.slice(0, 10) <= cycleEnd

const outflowBucketOf = (draft: Transaction) => BUCKETS.find(bucket => bucketAmount(draft, bucket) < 0)

/**
 * The bucket balances a draft starts from once the rest of its queue is recorded with it. All the
 * money coming in counts first, because the whole queue is recorded together and a salary lower
 * down still pays for the spend above it; money going out counts from the top.
 */
export function balancesBeforeDraft<T extends { name: string; remaining: number }>(
  drafts: readonly DraftTransaction[],
  draftId: string,
  categories: readonly T[],
  cycleEnd: string,
): T[] {
  const index = drafts.findIndex(draft => draft.id === draftId)
  const others = drafts.filter((draft, position) => draft.id !== draftId && countsThisCycle(draft, cycleEnd)
    && (outflowBucketOf(draft) === undefined || (index >= 0 && position < index)))
  if (others.length === 0) return [...categories]
  return categories.map(category => ({
    ...category,
    remaining: roundMoney(category.remaining + others.reduce((sum, draft) => sum + bucketAmount(draft, category.name), 0)),
  }))
}

/** What each draft would leave its bucket short of, counted together with the drafts before it. */
export function reviewDraftBuckets(
  drafts: readonly DraftTransaction[],
  context: DraftQueueContext,
): Map<string, DraftBucketReview> {
  const reviews = new Map<string, DraftBucketReview>()
  if (!context.categories?.length) return reviews
  for (const draft of drafts) {
    const bucket = countsThisCycle(draft, context.cycleEnd) ? outflowBucketOf(draft) : undefined
    if (!bucket) continue
    const amount = roundMoney(-bucketAmount(draft, bucket))
    const warning = getBucketOutflowWarning({
      bucket,
      amount,
      context: { ...context, categories: balancesBeforeDraft(drafts, draft.id, context.categories, context.cycleEnd) },
    })
    if (!warning) continue
    const isTransfer = draft.ledgerCategory.startsWith('Transfer:')
    reviews.set(draft.id, {
      warning,
      needsConfirmation: isTransfer && outflowUsesCommitments(warning)
        && !coversCommitmentMove(draft.confirmedCommitmentMove, { source: bucket, amount, shortfall: warning.shortfall }),
    })
  }
  return reviews
}

export interface DraftQueueTotals {
  moneyIn: number
  moneyOut: number
  moved: number
}

/** Income, spending and money moved between buckets are different things, so they are never one sum. */
export function totalDrafts(drafts: readonly Transaction[]): DraftQueueTotals {
  const totals: DraftQueueTotals = { moneyIn: 0, moneyOut: 0, moved: 0 }
  for (const draft of drafts) {
    const ledger = draft.ledgerCategory.toLowerCase()
    const kind = ledger.startsWith('transfer:') || ledger === 'accountmove' ? 'moved' : draft.amount < 0 ? 'moneyOut' : 'moneyIn'
    totals[kind] = roundMoney(totals[kind] + Math.abs(draft.amount))
  }
  return totals
}

/** The transaction a draft becomes: its own answers and local markers stay behind on this device. */
export function draftToTransaction(draft: DraftTransaction, id: string, postedAt: string): Transaction {
  const transaction = { ...draft, id, postedAt }
  delete transaction.isPendingSync
  delete transaction.ledgerId
  delete transaction.confirmedCommitmentMove
  return transaction
}

/** The shortfall in one line on a draft's own card. Opening the draft shows what makes it up. */
export function describeDraftShortfall({ bucket, shortfall, needs }: BucketOutflowWarning, money: (value: number) => string): string {
  if (needs.bills <= 0 && needs.goals <= 0 && needs.target <= 0) return `Takes ${bucket} ${money(shortfall)} below zero`
  if (needs.target > 0 && needs.target >= needs.goals) return `Leaves ${bucket} ${money(shortfall)} below its target`
  const what = needs.bills > 0 && needs.goals > 0 ? 'bills and commitments' : needs.bills > 0 ? 'bills' : 'commitments'
  return `Leaves ${bucket} ${money(shortfall)} short for ${what}`
}
