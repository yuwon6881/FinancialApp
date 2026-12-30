import type { IncomePlanRevision, Transaction } from '../types'
import { buildIncomeSplitRows, type IncomeAllocations } from './incomeSplitProjection'
import { incomeAllocationsAt } from './outboxProjectionRows'
import type { QueuedOp } from './outboxTypes'

const isTransaction = (value: unknown): value is Transaction => {
  if (!value || typeof value !== 'object') return false
  const row = value as Partial<Transaction>
  return row.id != null && typeof row.date === 'string' && typeof row.amount === 'number' && typeof row.ledgerCategory === 'string'
}

/** The entries an operation changes, as they were before it. */
function entriesBefore(op: QueuedOp): Transaction[] {
  if (op.entity !== 'transaction') return []
  if (op.type === 'bulkDelete' || op.type === 'bulkMove') {
    return Array.isArray(op.payload?.transactions) ? op.payload.transactions.filter(isTransaction) : []
  }
  const before = op.type === 'update' || op.type === 'delete' ? op.payload?.undoSnapshot : undefined
  return isTransaction(before) && String(before.id) === op.targetId ? [before] : []
}

/**
 * The loaded Ledger together with the entries of other cycles that unsent changes act on.
 *
 * Only the selected cycle is loaded, while All cycles opens entries from any. A change to one of
 * those had no row to act on: it showed nowhere until it was sent, the balances did not move, and
 * opening the entry again started from the old values, so saving it took the first edit back.
 */
export function withUnloadedTransactions(
  transactions: Transaction[],
  ops: readonly QueuedOp[],
  plan: { allocations?: IncomeAllocations; history?: readonly IncomePlanRevision[] },
): Transaction[] {
  const known = new Set(transactions.map(transaction => String(transaction.id)))
  const added: Transaction[] = []
  // The oldest change holds the entry as the server has it; later ones already build on that.
  for (const op of [...ops].sort((left, right) => left.createdAt - right.createdAt)) {
    // An entry this device added is not on the server yet, so there is nothing before it.
    if (op.entity === 'transaction' && op.type === 'add') known.add(op.targetId)
    for (const entry of entriesBefore(op)) {
      const id = String(entry.id)
      if (known.has(id) || id.includes('-split-')) continue
      known.add(id)
      if (entry.ledgerCategory !== 'Income') {
        added.push(entry)
        continue
      }
      const posted = Date.parse(entry.postedAt ?? entry.date)
      const legs = buildIncomeSplitRows(entry, incomeAllocationsAt(plan.allocations, [], posted, plan.history))
      // Without its bucket rows a salary would look as if it had never reached any bucket.
      if (legs.length > 0) added.push(entry, ...legs)
    }
  }
  return added.length > 0 ? [...transactions, ...added] : transactions
}
