import type { ActiveRecurringPayment, Transaction } from '../types'
import { formatOccurrenceDate } from './formatOccurrenceDate'

const cents = (value: number) => Math.round(Math.abs(value) * 100)
const dayOf = (value: string) => value.slice(0, 10)
const nameOf = (value: string) => value.trim().toLowerCase()
const DAY = 24 * 60 * 60 * 1000
const daysApart = (left: string, right: string) =>
  Math.abs(Date.parse(`${dayOf(left)}T12:00:00Z`) - Date.parse(`${dayOf(right)}T12:00:00Z`)) / DAY

/**
 * What a drafted spend may be a second copy of: a receipt scanned for a purchase the phone's alert
 * already recorded, a bill Bills records by itself, or the same receipt scanned twice. Only a hint
 * on the card, and only for the same amount on the same day, because small round spends repeat.
 */
export function draftDuplicateNotice(
  draft: Transaction,
  drafts: readonly Transaction[],
  recorded: readonly Transaction[],
  bills: readonly ActiveRecurringPayment[] | undefined,
): string | null {
  const isSpend = draft.amount < 0 && !/^(transfer:|accountmove$)/i.test(draft.ledgerCategory)
  if (!isSpend) return null
  const amount = cents(draft.amount)
  const matches = (row: Transaction) => row.amount < 0 && cents(row.amount) === amount && dayOf(row.date) === dayOf(draft.date)

  const position = drafts.findIndex(row => row.id === draft.id)
  const twin = drafts.findIndex((row, index) => index < position && matches(row) && nameOf(row.description) === nameOf(draft.description))
  if (twin >= 0) return `Looks the same as draft ${twin + 1}.`

  const entry = recorded.find(row => !row.isPendingDelete && !/^(transfer:|accountmove$)/i.test(row.ledgerCategory) && matches(row))
  if (entry) return `${entry.description.trim() || 'An entry'} is already in the Ledger for the same amount on this day.`

  const bill = bills?.find(row => (row.status === 'Pending' || row.status === 'PartiallyPaid') && row.isActiveSchedule !== false
    && cents(row.remainingAmount ?? row.amount ?? 0) === amount && daysApart(row.dueDate, draft.date) <= 3)
  return bill
    ? `Matches your ${bill.name} bill due ${formatOccurrenceDate(dayOf(bill.dueDate))}. If this is that payment, confirm it in Bills instead.`
    : null
}
