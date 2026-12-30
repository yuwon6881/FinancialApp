import type { LedgerAddPrefill } from '../../app/useCycleNavigation'
import { financialDate } from '../financialDate'
import type { PurchaseCapture } from './purchaseCapture'
import type { Transaction } from '../../types'
import type { ActiveRecurringPayment } from '../../types/recurring'
import { formatOccurrenceDate } from '../formatOccurrenceDate'
import { formatCurrencyVal } from '../utils'

/** What is already recorded, so a detected payment that would be counted twice says so before it is saved. */
export interface CaptureRecordedContext {
  transactions?: readonly Pick<Transaction, 'amount' | 'date' | 'description'>[]
  bills?: readonly Pick<ActiveRecurringPayment, 'name' | 'amount' | 'scheduledAmount' | 'dueDate' | 'status' | 'isActiveSchedule'>[]
}

const DAY = 24 * 60 * 60 * 1000
const daysApart = (left: string, right: string) => Math.abs(Date.parse(`${left.slice(0, 10)}T12:00:00Z`) - Date.parse(`${right.slice(0, 10)}T12:00:00Z`)) / DAY
const cents = (value: number) => Math.round(Math.abs(value) * 100)

/**
 * A Ledger outflow of the same amount within two days, else an unpaid bill of the same amount due within three:
 * the bank's alert for a payment the Ledger already holds, or one Bills will record, would otherwise be saved
 * a second time. Only a hint for the reviewer; nothing is blocked.
 */
export function recordedMatchNotice(amount: string | undefined, date: string | undefined, currency: string, recorded?: CaptureRecordedContext): string | null {
  const value = amount === undefined ? NaN : Number(amount)
  if (!recorded || !date || !Number.isFinite(value) || value <= 0) return null
  const target = cents(value)
  const transaction = (recorded.transactions ?? [])
    .filter(row => row.amount < 0 && cents(row.amount) === target && daysApart(row.date, date) <= 2)
    .sort((a, b) => daysApart(a.date, date) - daysApart(b.date, date))[0]
  if (transaction) {
    const what = transaction.description?.trim() ? `${transaction.description.trim()}, ` : ''
    return `You may have recorded this already: ${what}${formatCurrencyVal(value, currency)} on ${formatOccurrenceDate(transaction.date.slice(0, 10))}. Check the Ledger before saving, so it isn't counted twice.`
  }
  const bill = (recorded.bills ?? []).find(row => (row.status === 'Pending' || row.status === 'PartiallyPaid') && row.isActiveSchedule !== false
    && cents(row.scheduledAmount ?? row.amount ?? 0) === target && daysApart(row.dueDate, date) <= 3)
  return bill
    ? `This matches your ${bill.name} bill due ${formatOccurrenceDate(bill.dueDate.slice(0, 10))}. Bills records that payment, so saving this as well would count it twice.`
    : null
}

/**
 * The Ledger form a detected alert opens. Known facts are carried over; anything the alert did not
 * state stays empty for the reviewer. The alert's own arrival date is a fact about the payment, so
 * it fills the date when the text carried none — labelled, never silently.
 */
export function capturePrefill(candidate: PurchaseCapture, currency: string, recorded?: CaptureRecordedContext): LedgerAddPrefill {
  const matchingCurrency = candidate.currency === currency
  const alertDate = Number.isFinite(candidate.capturedAt) && candidate.capturedAt > 0
    ? financialDate(new Date(candidate.capturedAt))
    : undefined
  const date = candidate.date ?? alertDate
  const notices: string[] = []
  if (candidate.currency && !matchingCurrency) {
    notices.push(`The alert showed ${candidate.currency} ${candidate.amount ?? ''}`.trimEnd() + `. Enter the amount in ${currency}; no conversion has been applied.`)
  } else if (!candidate.currency) {
    notices.push(`The alert did not show a currency. Enter the amount in ${currency}.`)
  }
  if (!candidate.date && alertDate) notices.push('Date is taken from when the alert arrived. Change it if the payment happened on another day.')
  const recordedAlready = matchingCurrency ? recordedMatchNotice(candidate.amount, date, currency, recorded) : null
  if (recordedAlready) notices.unshift(recordedAlready)
  return {
    description: candidate.description,
    amount: matchingCurrency ? candidate.amount : undefined,
    date,
    transactionType: 'outflow',
    ...candidate.edits,
    captureId: candidate.id,
    captureSource: candidate.sourceLabel,
    captureNotices: notices,
    captureExcerpt: candidate.excerpt,
  }
}

/** Newest alert first, so the list reads like the phone's own notification shade. */
export function sortCaptures(candidates: PurchaseCapture[]): PurchaseCapture[] {
  return [...candidates].sort((a, b) => b.capturedAt - a.capturedAt)
}
