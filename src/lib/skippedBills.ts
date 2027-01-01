import type { SkippedBill } from '../types'
import type { OutboxPayload } from './outboxTypes'

/** The ledger row a settled or skipped bill writes. The app picks its id, so it is known before it syncs. */
export const settledTransactionId = (payload: OutboxPayload | undefined): string | undefined =>
  (payload?.optimisticTransaction as { id?: string } | undefined)?.id

/** What undoing a skip sends: the row to delete, and the bill to put back on the list meanwhile. */
export function undoSkipPayload({ transactionId, ...bill }: SkippedBill): OutboxPayload {
  return {
    name: bill.name,
    restoredBill: { ...bill, status: 'Pending' },
    undoSnapshot: {
      id: transactionId,
      description: bill.name,
      amount: 0,
      category: bill.category,
      ledgerCategory: 'Discarded',
      recurringPaymentId: bill.recurringPaymentId,
      recurringOccurrenceDate: bill.billingDate,
    },
  }
}
