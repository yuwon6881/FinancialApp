import type { ActiveRecurringPayment, RecurringPayment } from '../types'
import { occurrenceRemaining } from './recurringPayments'

export interface BillCycleSummary {
  /** Still owed across the cycle's unpaid bills; null when any one of them has no known amount. */
  leftToPay: number | null
  paidCount: number
  /** Every bill that counts toward the cycle: skipped ones and paused ones do not. */
  billCount: number
  unpaidCount: number
  /** A payment is on record, but the bill it settled is not, so nobody can say it was paid in full. */
  unknownCount: number
  /** At least one unpaid amount is an estimate for a variable bill. */
  includesEstimates: boolean
  /** The earliest unpaid bill. */
  next: ActiveRecurringPayment | null
}

const isUnpaid = (bill: ActiveRecurringPayment) => bill.status === 'Pending' || bill.status === 'PartiallyPaid'

/** A paused schedule keeps its pending bill but reserves no money for it, as everywhere else. */
export const isPausedUnpaidBill = (bill: ActiveRecurringPayment) =>
  !bill.isDiscarded && isUnpaid(bill) && bill.isActiveSchedule === false

/** Every bill a cycle asked for: skipped ones and paused ones still waiting do not count. */
export const countsTowardCycle = (bill: ActiveRecurringPayment) =>
  !bill.isDiscarded && bill.status !== 'Discarded' && !isPausedUnpaidBill(bill)

function amountLeft(bill: ActiveRecurringPayment): number | null {
  if (bill.remainingAmount != null) return Math.abs(bill.remainingAmount)
  const scheduled = bill.scheduledAmount ?? bill.amount
  if (scheduled == null || !Number.isFinite(scheduled)) return null
  return occurrenceRemaining(scheduled, bill.paidAmount ?? 0)
}

/** What a cycle's bills come to for the person paying them: how much is left, how many, and which is next. */
export function summarizeBillCycle(
  occurrences: readonly ActiveRecurringPayment[],
  payments: readonly Pick<RecurringPayment, 'id' | 'amountMode'>[] = [],
): BillCycleSummary {
  const bills = occurrences.filter(countsTowardCycle)
  const unpaid = bills.filter(isUnpaid)
  const unknownCount = bills.filter(bill => bill.reconstructed).length
  const estimated = new Set(payments.filter(payment => payment.amountMode && payment.amountMode !== 'Fixed').map(payment => payment.id))
  const amounts = unpaid.map(amountLeft)

  return {
    leftToPay: amounts.some(amount => amount == null)
      ? null
      : amounts.reduce<number>((cents, amount) => cents + Math.round((amount ?? 0) * 100), 0) / 100,
    paidCount: bills.length - unpaid.length - unknownCount,
    billCount: bills.length,
    unpaidCount: unpaid.length,
    unknownCount,
    includesEstimates: unpaid.some(bill => estimated.has(bill.recurringPaymentId)),
    next: [...unpaid].sort((left, right) => left.dueDate.localeCompare(right.dueDate))[0] ?? null,
  }
}

/** "5 of 7 paid", in the same words wherever a cycle's bills are counted. */
export function describeBillProgress({ billCount, paidCount, unpaidCount, unknownCount }: BillCycleSummary): string {
  if (billCount === 0) return 'No bills due'
  if (unpaidCount > 0 || unknownCount > 0) return `${paidCount} of ${billCount} paid`
  return billCount === 1 ? 'Paid' : `All ${billCount} paid`
}
