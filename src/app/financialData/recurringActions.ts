import type { LedgerAccount, PendingNotification, RecurringPayment, RecurringReminderSettings, SkippedBill, StabilityReloadAnswer, Transaction } from '../../types'
import { createFinalId, enqueue as rawEnqueue, type OutboxPayload } from '../../lib/outbox'
import { triggerHaptic } from '../../lib/haptics'
import { financialDate } from '../../lib/financialDate'
import { BILL_FIELD_GROUPS, withNewestCopy } from '../../lib/newestCopy'
import { dateAfterNext, toggledBillDates } from '../../lib/billReschedule'
import { settlementAccountId } from '../../lib/recurringPayments'
import { undoSkipPayload } from '../../lib/skippedBills'
import type { UseOutboxResult } from '../../lib/useOutbox'
import type { AppDialogs } from '../useAppDialogs'
import type { ToastAction, ToastTone } from '../../components/ui/ToastViewport'

interface RecurringActionDependencies {
  allRecurringPayments: RecurringPayment[]
  accounts?: LedgerAccount[]
  guardSensitive: () => boolean
  toOutboxPayload: (value: object) => OutboxPayload
  enqueue?: UseOutboxResult['enqueue']
  mutateQueue: UseOutboxResult['mutateQueue']
  snapshotForUndo: UseOutboxResult['snapshotForUndo']
  setConfirmModalData: AppDialogs['setConfirmModalData']
  showToast: (message: string, title?: string, tone?: ToastTone, action?: ToastAction) => void
}

/**
 * Recurring-bill writes, including the settlement of a pending occurrence. Settlement carries the
 * optimistic ledger row and next due date with it, because the occurrence ledger -- not this
 * client -- is authoritative once the queued op reaches the server.
 */
export function createRecurringActions(deps: RecurringActionDependencies) {
  const {
    allRecurringPayments,
    accounts = [],
    guardSensitive,
    toOutboxPayload,
    enqueue = rawEnqueue,
    mutateQueue,
    snapshotForUndo,
    setConfirmModalData,
    showToast,
  } = deps

  const nextDueAfterSettling = (payment: RecurringPayment | undefined, billingDate: string) => {
    if (!payment) return undefined
    // Settling an overdue occurrence must not advance a nextDueDate that already points at a later period.
    if (payment.nextDueDate && billingDate !== payment.nextDueDate) return undefined
    // Null when this was the last one: left out, the bill went on showing the date it was just paid for.
    return dateAfterNext(payment)
  }

  const handleConfirmSubscription = (noti: PendingNotification, paidDate: string, amount?: number, confirmVariable = false, reload?: StabilityReloadAnswer) => {
    if (!guardSensitive()) return
    const transactionId = createFinalId('transaction')
    const postedAt = new Date().toISOString()
    const payment = allRecurringPayments.find(item => item.id === noti.recurringPaymentId)
    // The occurrence's own frozen account wins over the schedule's current one: re-pointing a bill
    // moves its future occurrences, not one already waiting to be confirmed. The server resolves it
    // the same way, so the two agree; only a legacy occurrence with no snapshot falls back.
    //
    // An empty id is dropped along with a missing one: a bill authored before account attribution
    // carries an empty string, not null. Forwarding that empty string asked the server to settle into an
    // account named "", which came back as "account not assigned" with nothing queued that the
    // account review could repair. Left undefined it is a missing account, which the outbox's
    // pre-flight placement pass fills in or asks the user about.
    const accountId = settlementAccountId(accounts, noti.ledgerCategory, noti.accountId, payment?.accountId)
    const isPartial = !confirmVariable && typeof amount === 'number' && amount > 0 && amount < Math.abs(noti.amount)
    const settleAmount = (amount != null && amount > 0) ? amount : noti.amount
    mutateQueue(prev => enqueue(prev, 'recurringOccurrence', 'settle', noti.id, {
      name: noti.name,
      recurringPaymentId: noti.recurringPaymentId,
      occurrenceDate: noti.billingDate,
      ...(confirmVariable ? { confirmVariable, confirmedTotal: (noti.paidAmount ?? 0) + Math.abs(settleAmount) } : {}),
      amount: (amount != null && amount > 0) ? amount : undefined,
      status: 'Paid',
      paidDate,
      accountId,
      optimisticNextOccurrenceDate: isPartial ? undefined : nextDueAfterSettling(payment, noti.billingDate),
      optimisticTransaction: {
        id: transactionId,
        date: paidDate,
        postedAt,
        description: noti.name,
        amount: -Math.abs(settleAmount),
        category: noti.category,
        ledgerCategory: noti.ledgerCategory,
        ...reload,
        accountId,
        recurringPaymentId: noti.recurringPaymentId,
        recurringOccurrenceDate: noti.billingDate,
        isPendingSync: true,
      },
    }))
  }

  /** Skips one bill. False when it was not, because amounts are hidden. */
  const handleDiscardSubscription = (noti: PendingNotification): boolean => {
    if (!guardSensitive()) return false
    const transactionId = createFinalId('transaction')
    const postedAt = new Date().toISOString()
    const payment = allRecurringPayments.find(item => item.id === noti.recurringPaymentId)
    mutateQueue(prev => enqueue(prev, 'recurringOccurrence', 'settle', noti.id, {
      name: noti.name,
      recurringPaymentId: noti.recurringPaymentId,
      occurrenceDate: noti.billingDate,
      status: 'Discarded',
      optimisticNextOccurrenceDate: nextDueAfterSettling(payment, noti.billingDate),
      optimisticTransaction: {
      id: transactionId,
      date: financialDate(),
      postedAt,
      description: `[Discarded] ${noti.name}`,
      amount: 0,
      category: noti.category,
      ledgerCategory: 'Discarded',
      recurringPaymentId: noti.recurringPaymentId,
      recurringOccurrenceDate: noti.billingDate,
      isPendingSync: true,
      },
    }))
    return true
  }

  const handleUndoSkip = (bill: SkippedBill) => {
    if (!guardSensitive()) return
    mutateQueue(prev => enqueue(prev, 'transaction', 'delete', bill.transactionId, undoSkipPayload(bill), true))
  }

  const handleAddPayment = (newPay: Omit<RecurringPayment, 'id'>) => {
    if (!guardSensitive()) return
    const finalId = createFinalId('recurringPayment')
    mutateQueue(prev => enqueue(prev, 'recurringPayment', 'add', finalId, { ...newPay, name: newPay.name.trim(), id: finalId, active: true }))
  }

  const handleToggleActive = (id: string) => {
    if (!guardSensitive()) return
    const current = allRecurringPayments.find(p => String(p.id) === String(id))
    const nextActive = current ? !current.active : false
    if (current && nextActive && current.accountId && !settlementAccountId(accounts, current.ledgerCategory, current.accountId)) {
      showToast(
        `The account “${current.name}” is paid from is closed. Edit the bill to choose an open one, then resume it.`,
        'Bill still paused',
        'warning',
      )
      return
    }
    const payload = current ? {
      active: nextActive,
      name: current.name,
      ...toggledBillDates(current, nextActive, financialDate()),
      // Toggling recomputes its dates, so Undo needs the prior one to restore: rebuilding
      // { active, name } alone left the recomputed date in place until the next server refresh.
      undoSnapshot: current,
    } : undefined
    mutateQueue(prev => enqueue(prev, 'recurringPayment', 'toggle', id, payload))
  }

  const handleUpdatePayment = (id: string, saved: RecurringPayment, opened?: RecurringPayment) => {
    if (!guardSensitive()) return
    const previousPayment = allRecurringPayments.find(p => String(p.id) === String(id))
    const payment = withNewestCopy(saved, opened, previousPayment, BILL_FIELD_GROUPS)
    snapshotForUndo('recurringPayment', String(id), previousPayment)
    const edited = toOutboxPayload(payment)
    for (const marker of ['isPendingSync', 'isPendingDelete', 'pendingSyncOperationId', 'madeOn']) delete edited[marker]
    mutateQueue(prev => enqueue(prev, 'recurringPayment', 'update', id, {
      ...edited,
      name: payment.name.trim(),
      // Said outright: a cleared end date that is only missing is lost when the queue is stored.
      endDate: payment.endDate ?? null,
      undoSnapshot: previousPayment,
    }))
  }

  const handleDeletePayment = (id: string) => {
    if (!guardSensitive()) return
    const linkedPayment = allRecurringPayments.find(payment => payment.id === id)
    if (linkedPayment?.linkedLoanId) {
      showToast(
        `“${linkedPayment.name}” is linked to ${linkedPayment.linkedLoanName || 'a loan'} and cannot be deleted.`,
        'Recurring bill kept',
        'warning',
      )
      return
    }
    void triggerHaptic(30)
    const payment = allRecurringPayments.find(p => String(p.id) === String(id))
    snapshotForUndo('recurringPayment', String(id), payment)
    mutateQueue(prev => enqueue(prev, 'recurringPayment', 'delete', id, {
      name: payment?.name,
      undoSnapshot: payment,
    }))
  }

  const requestDeletePayment = (id: string) => {
    if (!guardSensitive()) return
    const payment = allRecurringPayments.find(p => p.id === id)
    if (payment?.linkedLoanId) {
      showToast(
        `“${payment.name}” is linked to ${payment.linkedLoanName || 'a loan'} and cannot be deleted.`,
        'Recurring bill kept',
        'warning',
      )
      return
    }
    setConfirmModalData({
      title: 'Delete Subscription',
      message: `Delete "${payment?.name || 'this recurring subscription'}"? Future reminders stop; past ledger entries stay.`,
      confirmText: 'Delete',
      onConfirm: () => { handleDeletePayment(id) }
    })
  }

  const handleUpdateReminder = (id: string, settings: RecurringReminderSettings) => {
    if (!guardSensitive()) return
    const previous = allRecurringPayments.find(p => p.id === id)
    snapshotForUndo('recurringPayment', id, previous)
    mutateQueue(queue => enqueue(queue, 'recurringPayment', 'reminder', id, {
      name: previous?.name,
      reminderEnabled: settings.enabled,
      reminderMode: settings.mode,
      reminderLeadDays: settings.leadDays,
      undoSnapshot: previous,
    }))
  }

  const handlePayEarly = (id: string, amount?: number, accountId?: string, settlesOccurrence?: boolean, previousPaid?: number, reload?: StabilityReloadAnswer) => {
    if (!guardSensitive()) return
    const payment = allRecurringPayments.find(p => p.id === id)
    if (!payment?.nextDueDate) return
    const occurrenceDate = payment.nextDueDate
    const postedAt = new Date().toISOString()
    const isPartial = settlesOccurrence === false
      || (settlesOccurrence === undefined && typeof amount === 'number' && amount > 0 && amount < Math.abs(payment.amount))
    const paidAmount = typeof amount === 'number' ? amount : Math.abs(payment.amount)
    // See handleConfirmSubscription: an empty account is "never assigned", not an account id.
    const targetAccountId = accountId || settlementAccountId(accounts, payment.ledgerCategory, payment.nextAccountId, payment.accountId)
    // Finished where it was started, a part paid bill can still take from the bucket it has left.
    const payingBucket = accounts.find(account => account.id === targetAccountId)?.bucket ?? payment.ledgerCategory
    const pendingTransactionId = createFinalId('transaction')
    const pendingTransaction: Transaction = {
      id: pendingTransactionId,
      date: financialDate(),
      postedAt,
      description: payment.name,
      category: payment.category,
      ledgerCategory: payingBucket,
      ...reload,
      amount: -paidAmount,
      accountId: targetAccountId,
      recurringPaymentId: payment.id,
      recurringOccurrenceDate: occurrenceDate,
      isPendingSync: true,
    }
    mutateQueue(queue => enqueue(queue, 'recurringOccurrence', 'settle', `${id}:${occurrenceDate}`, {
      name: payment.name,
      recurringPaymentId: payment.id,
      occurrenceDate,
      status: isPartial ? 'PartiallyPaid' : 'Paid',
      paidDate: financialDate(),
      accountId: targetAccountId,
      amount: isPartial || (payment.amountMode && payment.amountMode !== 'Fixed') ? amount : undefined,
      confirmedTotal: (previousPaid ?? 0) + paidAmount,
      confirmVariable: !!payment.amountMode && payment.amountMode !== 'Fixed' && !isPartial,
      optimisticNextOccurrenceDate: isPartial ? undefined : dateAfterNext(payment),
      optimisticTransaction: pendingTransaction,
    }))
  }

  return {
    handleConfirmSubscription,
    handleDiscardSubscription,
    handleUndoSkip,
    handleAddPayment,
    handleToggleActive,
    handleUpdatePayment,
    handleDeletePayment,
    requestDeletePayment,
    handleUpdateReminder,
    handlePayEarly,
  }
}
