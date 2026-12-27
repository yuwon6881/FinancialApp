import type { Transaction } from '../../types'

/** Transaction fields shared by quick search and the Ledger's every-cycle search mode. */
export function transactionSearchFields(transaction: Transaction, includeAmounts: boolean): SearchField[] {
  return [
    { kind: 'title', value: transaction.description || '' },
    { kind: 'keyword', value: transaction.category || '' },
    { kind: 'keyword', value: transaction.ledgerCategory || '' },
    ...dateFields(transaction.date),
    ...(includeAmounts ? amountFields(transaction.amount) : []),
  ]
}

export function amountFields(amount: number | null | undefined): SearchField[] {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return []
  return [{ kind: 'amount', value: Math.abs(amount).toFixed(2) }]
}

const MONTH_SEARCH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const

export function dateFields(isoDate: string | null | undefined): SearchField[] {
  if (!isoDate) return []
  const [year, month] = isoDate.split('-')
  const monthName = MONTH_SEARCH_NAMES[Number(month) - 1]
  return [
    { kind: 'date' as const, value: isoDate.slice(0, 10) },
    ...(monthName ? [{ kind: 'keyword' as const, value: monthName }] : []),
    ...(year && /^\d{4}$/.test(year) ? [{ kind: 'keyword' as const, value: year }] : []),
  ]
}

/** Relative pull of the field a token hit. A name match must outrank a category match. */
export const FIELD_WEIGHTS = {
  title: 100,
  subtitle: 45,
  keyword: 30,
  amount: 20,
  /** Below an amount: someone typing "25 dec" may mean RM25 in December first. */
  date: 10,
} as const

type SearchFieldKind = keyof typeof FIELD_WEIGHTS

export interface SearchField {
  kind: SearchFieldKind
  value: string
}

/**
 * How well one token sat in one field. Multiplied by the field weight, so a whole-word hit in a
 * subtitle can still beat a mid-word hit in a title -- which is what stops "car" ranking
 * "Groceries at Carrefour" above the account literally named "Car fund".
 */
const HIT_STRENGTH = {
  exact: 4,
  prefix: 3,
  wordPrefix: 2,
  substring: 1,
} as const

/**
 * Accents are folded as well as case, so "cafe rio" finds "Café Rio". The fold is applied to the
 * haystack and the query alike, so it can only ever add matches an accent was hiding — a plain
 * ASCII name scores exactly as it did before. Merchant names carry accents that phone keyboards
 * do not offer, which made the record impossible to find by typing what is on the receipt.
 */
export const normalizeSearchText = (value: string): string =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

const AMOUNT_MARKER = /(^|\s)[+-]?(?:rm|myr|us\$|usd|s\$|sgd|eur|gbp|cny|[$€£¥])?\s?[+-]?(?=\d)/g

const isMonthToken = (token: string): boolean =>
  token.length >= 3 && MONTH_SEARCH_NAMES.some(name => name.toLowerCase().startsWith(token))

/**
 * Whether a token names this ISO date: "2026-12-25", "2026-12", or day first as dates are written
 * here, "25/12" and "25/12/2026". A bare day counts only beside a month's name ("25 dec"). Alone,
 * "25" is an amount, and matching the 25th of every month would bury it.
 */
const isDateToken = (isoDate: string, token: string, monthIsNamed: boolean): boolean => {
  if (/^\d{4}-\d{2}(?:-\d{2})?$/.test(token)) return isoDate.startsWith(token)
  const written = /^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2}|\d{4}))?$/.exec(token)
  const [year, month, day] = isoDate.split('-')
  if (written) {
    return Number(written[1]) === Number(day) && Number(written[2]) === Number(month)
      && (!written[3] || year.endsWith(written[3]))
  }
  const dayOnly = monthIsNamed ? /^(\d{1,2})(?:st|nd|rd|th)?$/.exec(token) : null
  return dayOnly !== null && Number(dayOnly[1]) === Number(day)
}

/**
 * Tokens are ANDed, because a two-word query is a narrowing intent: someone typing
 * "coffee jan" wants the rows matching both, not every row matching either. The month and year
 * behind that example are contributed as fields by `searchSources`, which owns every domain
 * decision; this module stays date-agnostic.
 */
export const tokenizeQuery = (query: string): string[] => {
  // Amounts are stored as bare magnitudes, so the way one is written on a receipt or in the app's
  // own rows ("RM 12.50", "-$9") is reduced to its figure. The server does the same.
  const normalized = normalizeSearchText(query).replace(AMOUNT_MARKER, '$1')
  if (!normalized) return []
  return normalized.split(' ').map(token => /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(token)
    ? token.replaceAll(',', '')
    : token)
}

const strengthOf = (haystack: string, token: string): number | null => {
  if (!haystack) return null
  if (haystack === token) return HIT_STRENGTH.exact
  if (haystack.startsWith(token)) return HIT_STRENGTH.prefix
  // A word the token opens. Any non-alphanumeric counts as the boundary, so
  // punctuation-separated words ("Netflix/Spotify", "Car-Fund") behave like spaced ones.
  for (let index = 1; index < haystack.length; index += 1) {
    if (!/[a-z0-9]/.test(haystack[index - 1]) && haystack.startsWith(token, index)) {
      return HIT_STRENGTH.wordPrefix
    }
  }
  if (haystack.includes(token)) return HIT_STRENGTH.substring
  return null
}

/**
 * Score one record against one query.
 *
 * Returns `null` when any token matches nothing, so absence is a distinct answer rather than a
 * zero that would sort alongside a genuine weak match.
 */
export const scoreSearchFields = (fields: readonly SearchField[], tokens: readonly string[]): number | null => {
  if (tokens.length === 0) return 0
  const monthIsNamed = tokens.some(isMonthToken)
  let total = 0
  for (const token of tokens) {
    let best = 0
    for (const field of fields) {
      const strength = field.kind === 'date'
        ? (isDateToken(field.value, token, monthIsNamed) ? HIT_STRENGTH.exact : null)
        : strengthOf(normalizeSearchText(field.value), token)
      if (strength === null) continue
      best = Math.max(best, strength * FIELD_WEIGHTS[field.kind])
    }
    if (best === 0) return null
    total += best
  }
  return total
}
