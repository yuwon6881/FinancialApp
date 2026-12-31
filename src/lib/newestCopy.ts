/** Fields that only make sense together, so an edit keeps or replaces them as one. */
export const TRANSACTION_FIELD_GROUPS = [
  ['category', 'ledgerCategory', 'accountId', 'counterAccountId', 'splitAccountIds'],
  ['stabilityReloadIntent', 'stabilityRepaymentCycles'],
] as const

export const BILL_FIELD_GROUPS = [
  ['amountMode', 'amount'],
  ['frequency', 'dueDate', 'startDate', 'nextDueDate', 'trackedFrom'],
  ['ledgerCategory', 'accountId'],
] as const

export const LOAN_FIELD_GROUPS = [
  ['openingPrincipal', 'trackingStartDate'],
  ['annualRatePercent', 'rateBasis'],
] as const

export const COMMITMENT_FIELD_GROUPS = [
  ['targetDate', 'recurrenceDayOfMonth'],
  ['isRecurring', 'recurrenceMonths'],
] as const

/**
 * A form is filled from the record as it was when the form opened, and sends all of it back. When a
 * refresh brought a newer copy in meanwhile, such as a change just made on another device, saving
 * put every other field back to the older one. What the form left as it was is taken from the
 * record as it is now.
 */
export function withNewestCopy<T extends object>(
  edited: T,
  opened: object | null | undefined,
  newest: object | null | undefined,
  groups: ReadonlyArray<readonly string[]> = [],
): T {
  if (!opened || !newest) return edited
  const before = opened as Record<string, unknown>
  const now = newest as Record<string, unknown>
  const result = { ...edited } as Record<string, unknown>
  const grouped = new Set(groups.flat())
  const alone = Object.keys(result).filter(key => !grouped.has(key)).map(key => [key])
  for (const group of [...groups, ...alone]) {
    const keys = group.filter(key => key in result)
    if (!keys.every(key => isSame(result[key], before[key]))) continue
    for (const key of keys) if (key in now) result[key] = now[key]
  }
  return result as T
}

/** Nothing, null and an empty text are the same answer, whichever of them a form writes. */
function isSame(left: unknown, right: unknown): boolean {
  return (left ?? '') === (right ?? '')
    || (typeof left === 'object' && typeof right === 'object' && JSON.stringify(left) === JSON.stringify(right))
}
