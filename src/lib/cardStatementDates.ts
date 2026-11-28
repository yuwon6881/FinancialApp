import type { LedgerAccount, Transaction } from '../types'

// Statement-close date math for credit cards, kept apart from creditCards.ts because the eager
// account projection needs it and must not pull in the rest of the card helpers.

/**
 * How many days up to a statement close (the close day included) a card purchase may still be
 * posted by the bank after that close. Only those purchases are offered the next-statement switch.
 */
const NEXT_STATEMENT_WINDOW_DAYS = 5

const DAY_MS = 86_400_000

const parseIsoDate = (value: string): number | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  return match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null
}

/** A day past the end of a short month closes on that month's last day, as on the server. */
const closingDate = (year: number, monthIndex: number, statementDay: number): number => {
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate()
  return Date.UTC(year, monthIndex, Math.min(statementDay, lastDay))
}

const toIsoDate = (time: number): string => new Date(time).toISOString().slice(0, 10)

/** The statement close before `closed` (yyyy-MM-dd). Mirrors CardStatementService.LastStatementDate. */
export function previousStatementDate(statementDay: number, closed: string): string | null {
  const time = parseIsoDate(closed)
  if (time === null) return null
  const at = new Date(time)
  const thisMonth = closingDate(at.getUTCFullYear(), at.getUTCMonth(), statementDay)
  return toIsoDate(thisMonth < time ? thisMonth : closingDate(at.getUTCFullYear(), at.getUTCMonth() - 1, statementDay))
}

/**
 * The statement close a purchase dated `date` falls just before, when it is within
 * NEXT_STATEMENT_WINDOW_DAYS of it -- the bank may then post it on the following statement.
 * Null when the account is not a card with a statement day or the date is earlier in the period.
 */
export function nearStatementClose(
  account: Pick<LedgerAccount, 'kind' | 'statementDay'>,
  date: string,
): string | null {
  if (account.kind !== 'CreditCard' || typeof account.statementDay !== 'number') return null
  const time = parseIsoDate(date)
  if (time === null) return null
  const at = new Date(time)
  const thisMonth = closingDate(at.getUTCFullYear(), at.getUTCMonth(), account.statementDay)
  const close = thisMonth >= time ? thisMonth : closingDate(at.getUTCFullYear(), at.getUTCMonth() + 1, account.statementDay)
  return (close - time) / DAY_MS < NEXT_STATEMENT_WINDOW_DAYS ? toIsoDate(close) : null
}

/**
 * Whether a charge counts against the card's open statement rather than the one that closed on
 * `statementDate`: dated after that close, or dated in the closed period and marked as posted after
 * it. Mirrors CardStatementService.
 */
export function chargeCountsSinceStatement(
  account: Pick<LedgerAccount, 'statementDay' | 'statementDate'>,
  charge: Pick<Transaction, 'date' | 'postsNextStatement'>,
): boolean {
  const closed = account.statementDate ?? ''
  const date = charge.date.slice(0, 10)
  if (date > closed) return true
  if (charge.postsNextStatement !== true || typeof account.statementDay !== 'number' || !closed) return false
  const previous = previousStatementDate(account.statementDay, closed)
  return previous !== null && date > previous
}

