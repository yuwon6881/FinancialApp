import type { PendingNotification, RecurringPayment } from '../types'
import { formatCurrencyVal } from './utils'
import { validPayment } from './variableBills'

/** The amount field of one bill, so the list can put the cursor in the one that needs fixing. */
export const billAmountFieldId = (notificationId: string) => `bill-amount-${notificationId}`

/** What the user has changed about one bill before confirming it. */
export interface BillDraft {
  selected?: boolean
  paidDate?: string
  partial?: boolean
  /** Typed amount: the part paid, or the actual total of a bill whose amount varies. */
  amount?: string
}

/** What confirming a bill as it stands would record. */
export interface BillPlan {
  paidDate: string
  /** Sent only for a part payment or a varying bill; a fixed bill paid in full settles what is owed. */
  amount?: number
  confirmVariable: boolean
  paying: number
  /** Still owed afterwards. */
  remaining: number
  /** Why it cannot be confirmed yet. */
  error: string | null
}

const cents = (value: number) => Math.round(value * 100) / 100

export const isVariableBill = (bill: RecurringPayment | undefined): boolean =>
  Boolean(bill?.amountMode && bill.amountMode !== 'Fixed')

/** Mirrors the server's settlement rules, so the review never offers a payment it would reject. */
export function planBillPayment(
  notification: PendingNotification,
  bill: RecurringPayment | undefined,
  draft: BillDraft,
  options: { currency: string; defaultPaidDate?: string },
): BillPlan {
  const due = Math.abs(notification.amount)
  const paidDate = draft.paidDate ?? options.defaultPaidDate ?? notification.billingDate
  const base = { paidDate, confirmVariable: false, paying: due, remaining: 0, error: null }

  if (draft.partial && canPayPartially(notification)) {
    const raw = (draft.amount ?? '').trim()
    const amount = Number(raw)
    if (!validPayment(raw)) return { ...base, paying: 0, remaining: due, error: 'Enter the amount you paid.' }
    if (amount >= due) {
      return { ...base, paying: 0, remaining: due, error: `Enter less than ${formatCurrencyVal(due, options.currency)}, or turn off part payment.` }
    }
    return { ...base, amount, paying: amount, remaining: cents(due - amount) }
  }

  if (isVariableBill(bill)) {
    const raw = draft.amount ?? due.toFixed(2)
    if (!validPayment(raw)) return { ...base, confirmVariable: true, paying: 0, error: 'Enter the amount on the bill.' }
    return { ...base, amount: Number(raw), confirmVariable: true, paying: Number(raw) }
  }
  return base
}

export const canPayPartially = (notification: PendingNotification): boolean => notification.paymentMode !== 'AutoDeduct'

/** Part of the bill is already in the ledger, so the occurrence can no longer be skipped. */
export const hasPartPayment = (notification: PendingNotification): boolean =>
  notification.status === 'PartiallyPaid' || (notification.paidAmount ?? 0) > 0

/** Oldest first, split by cycle; one cycle needs no heading. */
export function groupBillsByCycle(
  notifications: readonly PendingNotification[],
): Array<{ label: string | null; bills: PendingNotification[] }> {
  const sorted = [...notifications].sort((left, right) =>
    left.billingDate.localeCompare(right.billingDate) || left.name.localeCompare(right.name))
  const groups = new Map<string, PendingNotification[]>()
  for (const notification of sorted) {
    groups.set(notification.cycleLabel, [...(groups.get(notification.cycleLabel) ?? []), notification])
  }
  return [...groups].map(([label, bills]) => ({ label: groups.size > 1 ? label : null, bills }))
}

/** The next bills to come due after today, soonest first. */
export function upcomingBills(bills: readonly RecurringPayment[], today: string, limit = 3): RecurringPayment[] {
  return bills
    .filter(bill => bill.active && bill.nextDueDate !== null && bill.nextDueDate.slice(0, 10) > today
      && (!bill.endDate || bill.nextDueDate.slice(0, 10) <= bill.endDate.slice(0, 10)))
    .sort((left, right) => left.nextDueDate!.localeCompare(right.nextDueDate!) || left.name.localeCompare(right.name))
    .slice(0, limit)
}

/** How far a bill is from today, in the words the Bills page uses. */
export function describeDueDistance(isoDate: string, today: string): string {
  const days = Math.round((Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
  if (!Number.isFinite(days)) return ''
  if (days === 0) return 'Due today'
  if (days === -1) return 'Due yesterday'
  if (days === 1) return 'Due tomorrow'
  return days < 0 ? `${-days} days overdue` : `Due in ${days} days`
}
