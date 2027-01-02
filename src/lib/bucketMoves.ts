import { bucketAmount } from './bucketAttribution'
import { isBalanceAdjustment, isReportableOutflow } from './transactionReportSemantics'
import { roundMoney } from './money'
import type { CategorySummary, Transaction } from '../types'

const EPSILON = 0.005

type BucketMoveKind = 'moved-in' | 'moved-out' | 'deposits' | 'interest' | 'corrections' | 'other'

export interface BucketMove {
  kind: BucketMoveKind
  label: string
  /** Signed: what it did to the bucket's balance. */
  amount: number
}

const LABELS: Record<Exclude<BucketMoveKind, 'other'>, string> = {
  'moved-in': 'Moved in from other buckets',
  'moved-out': 'Moved to other buckets',
  deposits: 'Refunds and direct deposits',
  interest: 'Interest',
  corrections: 'Balance corrections',
}

type MoveRow = Pick<Transaction, 'id' | 'amount' | 'category' | 'ledgerCategory' | 'isPendingDelete'>

/** Interest posted against a commitment is stored as a balance correction, but it is money earned. */
export const isCommitmentInterest = (row: Pick<Transaction, 'id' | 'category'>) =>
  isBalanceAdjustment(row) && String(row.id).startsWith('goal-interest-')

/** True for a row that is already counted as the bucket's income or its spending. */
const isExplained = (row: MoveRow, bucket: string) => {
  const ledger = row.ledgerCategory.toLowerCase()
  // The same rows the server adds up as the income a bucket received.
  return (row.amount > 0 && (ledger.startsWith('incomesplit:') || ledger.startsWith('transfer:income->')))
    || (isReportableOutflow(row) && ledger === bucket.toLowerCase())
}

function kindOf(row: MoveRow, effect: number): Exclude<BucketMoveKind, 'other'> | null {
  if (isCommitmentInterest(row) || row.category.toLowerCase() === 'interest') return 'interest'
  if (isBalanceAdjustment(row)) return 'corrections'
  if (row.ledgerCategory.toLowerCase().startsWith('transfer:') || row.category.toLowerCase() === 'transfer') {
    return effect > 0 ? 'moved-in' : 'moved-out'
  }
  return effect > 0 ? 'deposits' : null
}

/**
 * What changed a bucket besides its income and its spending, named for what it was: a transfer, a
 * refund, interest and a balance correction are different things that one "adjustments" figure
 * cannot tell apart. The lines always add up to the unexplained part of the bucket's own figures,
 * so whatever the rows at hand do not account for stays as one plainly named remainder.
 */
export function splitBucketMoves(
  bucket: Pick<CategorySummary, 'name' | 'incomeAllocated' | 'netChange' | 'spent'>,
  cycleTransactions: readonly MoveRow[] = [],
): BucketMove[] {
  const total = bucket.netChange - (bucket.incomeAllocated ?? 0) + (bucket.spent ?? 0)
  const sums = new Map<Exclude<BucketMoveKind, 'other'>, number>()
  for (const row of cycleTransactions) {
    if (row.isPendingDelete || isExplained(row, bucket.name)) continue
    const effect = bucketAmount(row, bucket.name)
    const kind = effect === 0 ? null : kindOf(row, effect)
    if (kind) sums.set(kind, (sums.get(kind) ?? 0) + effect)
  }

  const moves: BucketMove[] = []
  let explained = 0
  for (const kind of Object.keys(LABELS) as (keyof typeof LABELS)[]) {
    const amount = sums.get(kind) ?? 0
    explained += amount
    if (Math.abs(amount) >= EPSILON) moves.push({ kind, label: LABELS[kind], amount })
  }
  const rest = total - explained
  if (Math.abs(rest) >= EPSILON) {
    moves.push({ kind: 'other', label: moves.length > 0 ? 'Other changes' : 'Moves and adjustments', amount: rest })
  }
  return moves
}

/**
 * What entries dated after `today` already add to or take from a bucket. A cycle's balance counts
 * every entry in it, so a salary recorded ahead is in there before the money is.
 */
export const datedAfter = (
  bucket: string, cycleTransactions: readonly (MoveRow & Pick<Transaction, 'date'>)[], today: string,
) => roundMoney(cycleTransactions.reduce((sum, row) =>
  row.isPendingDelete || row.date.slice(0, 10) <= today ? sum : sum + bucketAmount(row, bucket), 0))
