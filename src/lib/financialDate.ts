const FINANCIAL_TIME_ZONE = 'Asia/Kuala_Lumpur'

export function financialDate(value: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: FINANCIAL_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

// A date-only value for consumers that do local calendar arithmetic with Date.
export function financialCalendarDate(value?: Date): Date {
  const [year, month, day] = financialDate(value).split('-').map(Number)
  return new Date(year, month - 1, day)
}

/** True for a yyyy-mm-dd that is really on the calendar: 2026-02-30 has the shape and is not a day. */
export function isCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  return year > 0 && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

export function nextCalendarDay(date: string): string {
  const [year, month, day] = date.slice(0, 10).split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10)
}
