// Kept as formatters: `toLocaleDateString` sets a new one up on every call, and a list asks per row.
const MONTH_DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
const MONTH_DAY_YEAR = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
const WEEKDAY_YEAR = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })

function parseDay(value: string): Date | null {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number)
  return year && month && day ? new Date(year, month - 1, day) : null
}

/** "Aug 20", with the year only when it is not the current one. */
export function ledgerRowDate(value: string, currentYear: number): string {
  const date = parseDay(value)
  if (!date) return value
  return (date.getFullYear() === currentYear ? MONTH_DAY : MONTH_DAY_YEAR).format(date)
}

/** The heading over one day's rows. */
export function ledgerDayHeading(value: string, today: Date): string {
  const date = parseDay(value)
  if (!date) return value
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const daysAgo = Math.round((startOfToday.getTime() - date.getTime()) / 86_400_000)
  if (daysAgo === 0) return 'Today'
  if (daysAgo === 1) return 'Yesterday'
  return (date.getFullYear() === today.getFullYear() ? WEEKDAY : WEEKDAY_YEAR).format(date)
}
