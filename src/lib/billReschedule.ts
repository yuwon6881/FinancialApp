import type { RecurringPayment } from '../types'
import { nextCalendarDay } from './financialDate'
import { computeNextOccurrenceDate, computeOccurrenceOnOrAfter, normalizeRecurringFrequency } from './recurringPayments'

type BillSchedule = Pick<RecurringPayment, 'frequency' | 'dueDate' | 'startDate' | 'endDate'>
type BillDates = Pick<RecurringPayment, 'nextDueDate' | 'trackedFrom'>

const monthStart = (date: string) => `${date.slice(0, 7)}-01`

function nextMonthStart(date: string): string {
  const [year, month] = date.split('-').map(Number)
  return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`
}

const later = (left: string, right: string) => left > right ? left : right

/** The last date of a schedule before `date`, on or after `from`. */
function lastDateBefore(schedule: BillSchedule, from: string, date: string): string | null {
  let last: string | null = null
  let due = computeOccurrenceOnOrAfter(schedule, from)
  while (due && due < date) {
    last = due
    due = computeNextOccurrenceDate({ ...schedule, nextDueDate: due })
  }
  return last
}

/** Set by an earlier change to the month after one the bill has a date in, and not just its own start. */
const isSetAhead = (bill: RecurringPayment, from: string): bill is RecurringPayment & { trackedFrom: string } =>
  bill.trackedFrom != null && bill.trackedFrom > from && bill.trackedFrom.endsWith('-01') && bill.trackedFrom !== bill.startDate

/**
 * Whether an unpaid date to come this month stays where it was, because the changed schedule has no other
 * day to ask for it on: the new day has passed, or the bill now starts next month.
 */
function staysOnOldDay(bill: RecurringPayment, schedule: BillSchedule, date: string, tomorrow: string): boolean {
  if (schedule.endDate && schedule.endDate < date) return false
  const month = monthStart(date)
  const inMonth = (from: string) => {
    const due = computeOccurrenceOnOrAfter(schedule, from)
    return due != null && monthStart(due) === month
  }
  if (inMonth(later(tomorrow, month))) return false
  if (inMonth(month)) return true
  const yearly = normalizeRecurringFrequency(schedule.frequency) === 'Annually'
  if (yearly !== (normalizeRecurringFrequency(bill.frequency) === 'Annually')) return false
  // A yearly bill moved to a month that is still to come this year is asked for then.
  if (yearly) return (computeOccurrenceOnOrAfter(schedule, `${date.slice(0, 4)}-01-01`) ?? tomorrow) < tomorrow
  // A bill only about to begin is put off instead.
  return (bill.trackedFrom ?? '') > date || lastDateBefore(bill, bill.startDate, date) != null
}

/**
 * When a changed bill is next asked for, before the server answers. A bill is asked for once in a
 * calendar month: a month that has a date already, whether paid, skipped, part paid or still open, is
 * not asked for again on a new day, and one still to come this month isn't lost when the new day has
 * passed. Mirrors RecurringOccurrenceLedgerService.
 */
export function rescheduleBill(bill: RecurringPayment, schedule: BillSchedule, today: string): BillDates {
  const tomorrow = nextCalendarDay(today)
  const before = normalizeRecurringFrequency(bill.frequency)
  const after = normalizeRecurringFrequency(schedule.frequency)
  const next = bill.active ? bill.nextDueDate : null
  // Due today or part paid, or with no other day this month, it stays on its own date and answers for its month.
  const stays = next != null && next >= today && (next === today || (bill.nextPaidAmount ?? 0) > 0
    || (monthStart(next) === monthStart(today) && staysOnOldDay(bill, schedule, next, tomorrow)))

  let trackedFrom = tomorrow
  // A bill made yearly is a new arrangement, which nothing paid until then answers for.
  if (stays || before === after || after === 'Monthly') {
    if (isSetAhead(bill, tomorrow)) trackedFrom = bill.trackedFrom
    const answered = !bill.active ? null
      : stays ? next
      : lastDateBefore({ ...bill, frequency: before }, bill.trackedFrom ?? bill.startDate, next && next > today ? next : tomorrow)
    if (answered) trackedFrom = later(trackedFrom, nextMonthStart(answered))
  }

  if (!bill.active) return { nextDueDate: null, trackedFrom }
  if (stays) return { nextDueDate: next, trackedFrom }
  // An open month before one already paid is still owed, on the new day.
  if (before === after && next && next > today && next < trackedFrom) {
    const open = computeOccurrenceOnOrAfter(schedule, later(tomorrow, monthStart(next)))
    if (open && monthStart(open) === monthStart(next)) return { nextDueDate: open, trackedFrom }
  }
  return { nextDueDate: computeOccurrenceOnOrAfter(schedule, trackedFrom), trackedFrom }
}

/** The date a changed bill is still due on although its new schedule doesn't have it, or null. */
export function dateLeftOnOldDay(bill: RecurringPayment, schedule: BillSchedule, today: string): string | null {
  const next = rescheduleBill(bill, schedule, today).nextDueDate
  return next && computeOccurrenceOnOrAfter(schedule, next) !== next ? next : null
}

/** The dates of a bill that is paused or resumed today. */
export function toggledBillDates(bill: RecurringPayment, active: boolean, today: string): BillDates {
  if (!active) return { nextDueDate: null, trackedFrom: rescheduleBill(bill, bill, today).trackedFrom }
  const trackedFrom = isSetAhead(bill, today) ? bill.trackedFrom : today
  return { nextDueDate: computeOccurrenceOnOrAfter(bill, trackedFrom), trackedFrom }
}

/** The date after the next one, once that is paid or skipped. */
export function dateAfterNext(bill: RecurringPayment): string | null {
  const next = computeNextOccurrenceDate(bill)
  return next && bill.trackedFrom && next < bill.trackedFrom ? computeOccurrenceOnOrAfter(bill, bill.trackedFrom) : next
}
