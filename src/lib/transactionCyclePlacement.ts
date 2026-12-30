import { getCycleRangeDates, getCycleYearAndMonthForDate, MONTH_NAMES } from './cycle'
import { getCycleLabelForDropdown } from './cycleLabels'

const parseLocalDate = (value: string): Date | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12)
  return Number.isNaN(date.getTime()) ? null : date
}

/** The year of the cycle, named on both ends when it runs into the next one, as the server words it. */
function withYear(label: string, year: number, monthIndex: number, cycleDay: number): string {
  const endYear = getCycleRangeDates(year, monthIndex, cycleDay).end.getFullYear()
  return endYear === year ? `${label}, ${year}` : `${label.replace(' ~ ', `, ${year} ~ `)}, ${endYear}`
}

export interface TransactionCyclePlacement {
  month: string
  year: number
  label: string
}

export function getTransactionCyclePlacement(dateValue: string, cycleDay: number): TransactionCyclePlacement | null {
  const date = parseLocalDate(dateValue)
  if (!date) return null
  const cycle = getCycleYearAndMonthForDate(date, cycleDay)
  const month = MONTH_NAMES[cycle.monthIndex - 1]
  if (!month) return null
  return {
    month,
    year: cycle.year,
    label: withYear(getCycleLabelForDropdown(month, cycle.year, cycleDay), cycle.year, cycle.monthIndex, cycleDay),
  }
}

export function isTransactionOutsideCycle(
  dateValue: string,
  selectedMonth: string | undefined,
  selectedYear: number | undefined,
  cycleDay: number,
): boolean {
  if (!selectedMonth || !selectedYear) return false
  const placement = getTransactionCyclePlacement(dateValue, cycleDay)
  return placement != null && (placement.month !== selectedMonth || placement.year !== selectedYear)
}

export interface OutsideCycleNotice {
  message: string
  /** The cycle every one of them is in; null when they are spread over more than one. */
  target: { month: string; year: number } | null
}

/** What to say once transactions dated outside the cycle on screen have really been recorded. */
export function outsideCycleNotice(
  dates: readonly string[],
  selectedMonth: string | undefined,
  selectedYear: number | undefined,
  cycleDay: number,
): OutsideCycleNotice | null {
  const placements = dates
    .filter(date => isTransactionOutsideCycle(date, selectedMonth, selectedYear, cycleDay))
    .flatMap(date => getTransactionCyclePlacement(date, cycleDay) ?? [])
  const [first] = placements
  if (!first) return null
  const together = placements.every(placement => placement.label === first.label)
  const place = together ? first.label : 'other cycles'
  return {
    message: placements.length > 1
      ? `${placements.length} of these transactions belong to ${place}.`
      : dates.length > 1
        ? `One of these transactions belongs to ${place}.`
        : `This transaction's posting date belongs to ${place}.`,
    target: together ? { month: first.month, year: first.year } : null,
  }
}
