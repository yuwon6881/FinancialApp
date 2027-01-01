// Kept apart from `skippedBills.ts` so none of it loads with the shell.
import type { DashboardData, PendingNotification, Transaction } from '../types'
import { financialDate } from './financialDate'
import type { QueuedOp } from './outboxTypes'

const isMarker = (value: unknown): value is Transaction =>
  Boolean(value && typeof value === 'object' && 'ledgerCategory' in value
    && String(value.ledgerCategory).toLowerCase() === 'discarded')

/** The skip a queued change takes back. Undoing one deletes the zero-amount ledger row it left. */
export function undoneSkip(op: QueuedOp): Transaction | null {
  if (op.entity !== 'transaction' || op.type !== 'delete') return null
  const marker = op.payload?.undoSnapshot
  return isMarker(marker) && marker.recurringPaymentId && marker.recurringOccurrenceDate ? marker : null
}

/** Moves a bill just skipped onto the list it can be undone from. */
export function projectSkippedBill(data: DashboardData, bill: PendingNotification | undefined, transactionId: string | undefined): void {
  if (!bill || !transactionId) return
  data.skippedBills = [
    { ...bill, status: 'Discarded', transactionId },
    ...(data.skippedBills ?? []).filter(item => item.transactionId !== transactionId),
  ]
}

/** Asks for a bill again once its skip is undone, as the server does when the row is deleted. */
export function projectUndoneSkip(data: DashboardData, op: QueuedOp, marker: Transaction): void {
  const { recurringPaymentId, recurringOccurrenceDate: dueDate } = marker
  const listed = data.skippedBills?.find(item => item.transactionId === op.targetId)
  data.skippedBills = data.skippedBills?.filter(item => item !== listed)

  const index = data.activeRecurringPayments.findIndex(row =>
    row.recurringPaymentId === recurringPaymentId && row.dueDate === dueDate)
  const row = data.activeRecurringPayments[index]
  // Refreshed figures can already hold a later skip of the same bill, which this undo does not touch.
  const isSkippedAgain = (row?.skipTransactionId != null && row.skipTransactionId !== op.targetId)
    || data.skippedBills?.some(item => item.recurringPaymentId === recurringPaymentId && item.billingDate === dueDate)
  if (isSkippedAgain) return
  if (row?.status === 'Discarded') {
    data.activeRecurringPayments[index] = { ...row, status: 'Pending', isPaid: false, isDiscarded: false, paidDate: null, skipTransactionId: undefined }
  } else if (row && row.status !== 'Pending') {
    return
  }

  const bill = listed ?? op.payload?.restoredBill as PendingNotification | undefined
  const isWaiting = data.pendingNotifications.some(item =>
    item.recurringPaymentId === recurringPaymentId && item.billingDate === dueDate)
  // The list only ever asks for bills that have come due.
  if (!bill || isWaiting || !dueDate || dueDate > financialDate()) return
  const restored: PendingNotification & { transactionId?: string } = { ...bill, status: 'Pending' }
  delete restored.transactionId
  data.pendingNotifications = [...data.pendingNotifications, restored]
}
