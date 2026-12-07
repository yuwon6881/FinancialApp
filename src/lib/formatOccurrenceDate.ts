const occurrenceDateFormatter = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' })

export function formatOccurrenceDate(value?: string | null, options?: Intl.DateTimeFormatOptions): string {
  if (!value) return 'Unavailable'
  // Use local noon so formatting a date-only value keeps its calendar day.
  const date = new Date(`${value}T12:00:00`)
  if (options || Number.isNaN(date.getTime())) return date.toLocaleDateString(undefined, options)
  return occurrenceDateFormatter.format(date)
}
