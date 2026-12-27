// Building the notification "tag" is factored out of the service worker itself so it can be
// unit-tested from a normal Vitest/jsdom environment (the worker file can only be exercised by
// an actual browser/SW runtime). Using the same tag for the same payment+occurrence means a
// re-delivered ('Daily' mode) or duplicate push replaces the prior notification instead of
// stacking a new one in the tray.
export interface RecurringNotificationData {
  kind?: 'recurring-payment'
  recurringPaymentId: string
  occurrenceDate: string
  shortfall?: string
  accountName?: string
}

export interface CategoryLimitNotificationData {
  kind: 'category-limit'
  cycleKey: string
  categoryName?: string
}

export type PushNotificationData = RecurringNotificationData | CategoryLimitNotificationData

export function buildNotificationTag(data: PushNotificationData): string {
  if (isCategoryLimitNotificationData(data)) {
    // Deliberately keyed on the cycle alone and NOT on the category: a cycle can produce an
    // alert per category and two per category, and tagging them apart stacked a growing pile of
    // notifications that all open the same Reports section. One replaceable line per cycle
    // matches how the recurring reminders collapse per occurrence.
    return `category-limit-${data.cycleKey}`
  }
  return `recurring-reminder-${data.recurringPaymentId}-${data.occurrenceDate}`
}

export function isRecurringNotificationData(value: unknown): value is RecurringNotificationData {
  if (!value || typeof value !== 'object') return false
  const data = value as Record<string, unknown>
  if (data.kind !== undefined && data.kind !== 'recurring-payment') return false
  if (typeof data.recurringPaymentId !== 'string'
    || data.recurringPaymentId.trim().length === 0
    || data.recurringPaymentId.length > 200
    || typeof data.occurrenceDate !== 'string'
    || !/^\d{4}-\d{2}-\d{2}$/.test(data.occurrenceDate)) return false

  const date = new Date(`${data.occurrenceDate}T00:00:00.000Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === data.occurrenceDate
}

export function isCategoryLimitNotificationData(value: unknown): value is CategoryLimitNotificationData {
  if (!value || typeof value !== 'object') return false
  const data = value as Record<string, unknown>
  return data.kind === 'category-limit'
    && typeof data.cycleKey === 'string'
    && /^\d{4}-\d{2}$/.test(data.cycleKey)
    && (data.categoryName === undefined || typeof data.categoryName === 'string')
}

export function isPushNotificationData(value: unknown): value is PushNotificationData {
  return isRecurringNotificationData(value) || isCategoryLimitNotificationData(value)
}

/** Reads what a push is about from its string-only payload, or null when that can't be told. */
export function buildPushNotificationData(raw: Record<string, string> | undefined): PushNotificationData | null {
  const data = raw?.kind === 'category-limit'
    ? {
      kind: 'category-limit',
      cycleKey: raw.cycleKey,
      ...(raw.categoryName ? { categoryName: raw.categoryName } : {}),
    }
    : {
      kind: 'recurring-payment',
      recurringPaymentId: raw?.recurringPaymentId,
      occurrenceDate: raw?.occurrenceDate,
      ...(raw?.shortfall ? { shortfall: raw.shortfall } : {}),
      ...(raw?.accountName ? { accountName: raw.accountName } : {}),
    }
  return isPushNotificationData(data) ? data : null
}
