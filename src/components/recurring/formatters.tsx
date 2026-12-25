import type React from 'react'
import type { RecurringFrequency } from '../../types'
import { formatCurrencyVal } from '../../lib/utils'
import { financialDate } from '../../lib/financialDate'
import { formatOccurrenceDate } from '../../lib/formatOccurrenceDate'
import type { BillCycleState } from '../../lib/billGroups'
import { SensitiveMask } from '../ui/SensitiveAmount'

export { formatOccurrenceDate } from '../../lib/formatOccurrenceDate'

// Ordinal suffix for a day-of-month (1st, 2nd, 3rd, 4th, ... 11th-13th).
const getDayWithSuffix = (day: number) => {
  if (day >= 11 && day <= 13) return `${day}th`
  if (day % 10 === 1) return `${day}st`
  if (day % 10 === 2) return `${day}nd`
  if (day % 10 === 3) return `${day}rd`
  return `${day}th`
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const

function getMonthName(date: string): string | undefined {
  const month = Number(date.slice(5, 7))
  return Number.isInteger(month) && month >= 1 && month <= MONTH_NAMES.length
    ? MONTH_NAMES[month - 1]
    : undefined
}

export const getRecurrenceDescription = (
  frequency: RecurringFrequency,
  startDate: string,
  dueDate: number,
): string => {
  const day = getDayWithSuffix(dueDate)
  if (frequency !== 'Annually') return `Every month on the ${day}`

  const month = getMonthName(startDate)
  return month ? `Every year on ${month} ${day}` : `Every year on the ${day}`
}

/** A bill's date in a row. The year is only worth its space when it is not this one. */
export const formatBillDate = (iso: string) => formatOccurrenceDate(iso, iso.slice(0, 4) === financialDate().slice(0, 4)
  ? { month: 'short', day: 'numeric' }
  : { month: 'short', day: 'numeric', year: 'numeric' })

/** Red once a bill is late, amber when it is due by tomorrow, quiet otherwise. */
export const billDueTone = (state: BillCycleState): string => state.group === 'overdue'
  ? 'text-red-600 dark:text-red-400'
  : state.group === 'due-soon' && (state.daysAway ?? 99) <= 1
    ? 'text-amber-700 dark:text-amber-300'
    : 'text-muted-foreground'

export const formatCurrencyAmount = (val: number, currency: string): string => {
  return formatCurrencyVal(val, currency)
}

export const formatSensitiveAmount = (
  val: number,
  hideSensitive: boolean,
  currency: string
): React.ReactNode => {
  return hideSensitive
    ? <SensitiveMask />
    : <span className="transition-[filter] duration-200">{formatCurrencyAmount(val, currency)}</span>
}

export function getOccurrenceStatusLabel(status: string): string {
  switch (status) {
    case 'PartiallyPaid':
      return 'Part paid'
    case 'SettledByLoanPayoff':
      return 'Paid off'
    case 'Paid':
      return 'Paid'
    case 'Discarded':
      return 'Discarded'
    default:
      return 'Pending'
  }
}
