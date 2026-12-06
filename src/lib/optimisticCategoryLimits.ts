import type { ActiveRecurringPayment, CategoryLimitProgress, Transaction } from '../types'
import type { QueuedOp } from './outbox'
import { buildCategorySpend, projectCategoryLimit } from './categoryLimitProjection'
import { isReportableOutflow } from './transactionReportSemantics'

interface CategoryLimitProjectionInputs {
  progress: readonly CategoryLimitProgress[]
  activeOps: readonly QueuedOp[]
  cycleTransactions: readonly Transaction[]
  pendingBills: readonly ActiveRecurringPayment[]
  selectedStart: string
  selectedEnd: string
  today: string
}

const key = (name: string) => name.trim().toLocaleLowerCase()

/**
 * Which guides apply this cycle once queued category edits land. The server writes a guide change
 * from the current cycle onward, so a past cycle keeps the guides it was sent with; the current
 * (or a future) cycle gains, loses or re-sizes a guide exactly as the queued edit will.
 */
function projectedLimits(
  progress: readonly CategoryLimitProgress[],
  activeOps: readonly QueuedOp[],
  affectsSelectedCycle: boolean,
): Map<string, { category: string; limit: number }> {
  const limits = new Map(progress.map(item => [key(item.category), { category: item.category, limit: item.limit }]))
  if (!affectsSelectedCycle) return limits
  for (const operation of activeOps) {
    if (operation.entity !== 'category') continue
    const payload = (operation.payload ?? {}) as Record<string, unknown>
    const name = typeof payload.name === 'string' ? payload.name : undefined
    if (!name) continue
    const moneyIn = payload.type === 'inflow'
    if (operation.type === 'delete' || moneyIn) {
      limits.delete(key(name))
    } else if ((operation.type === 'add' || operation.type === 'update') && 'cycleLimit' in payload) {
      const limit = payload.cycleLimit
      if (typeof limit === 'number' && limit > 0) limits.set(key(name), { category: name, limit })
      else if (limit == null) limits.delete(key(name))
    }
  }
  return limits
}

export function projectCategoryLimitProgress({
  progress,
  activeOps,
  cycleTransactions,
  pendingBills,
  selectedStart,
  selectedEnd,
  today,
}: CategoryLimitProjectionInputs): CategoryLimitProgress[] {
  const limits = projectedLimits(progress, activeOps, selectedEnd >= today)
  return [...limits.values()]
    .sort((a, b) => (a.category < b.category ? -1 : a.category > b.category ? 1 : 0))
    .map(({ category, limit }) => {
      const rows = cycleTransactions
        .filter(transaction => isReportableOutflow(transaction) && key(transaction.category) === key(category))
        .map(transaction => ({ date: transaction.date, amount: transaction.amount, recurring: Boolean(transaction.recurringPaymentId) }))
      const pending = pendingBills
        .filter(payment => key(payment.category) === key(category))
        .reduce((sum, payment) => sum + Math.abs(payment.remainingAmount ?? payment.amount ?? 0), 0)
      const outcome = projectCategoryLimit(limit, buildCategorySpend(rows, pending, today), selectedStart, selectedEnd, today)
      return {
        category,
        limit,
        spent: outcome.spent,
        remaining: limit - outcome.spent,
        pendingCommitted: outcome.committed,
        projectedSpend: outcome.projected,
        percentUsed: limit > 0 ? outcome.spent / limit : 0,
        status: outcome.status,
        confidence: outcome.confidence,
      }
    })
}
