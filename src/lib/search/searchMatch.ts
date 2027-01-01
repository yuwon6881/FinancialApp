import type { Transaction } from '../../types'

/**
 * Transaction fields shared by quick search and the Ledger's every-cycle search mode. The server
 * answers that mode for the cycles this device does not hold, over these fields and no others, so
 * anything only quick search can match (account names, typing slips) is added by `searchSources`
 * and never here.
 */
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
  /**
   * A state, a schedule or an account the record belongs to ("paused", "yearly", "Maybank"). It
   * answers only to the start of a word and to three letters or more: these words repeat on every
   * record of a kind, so "on" must not list each monthly bill.
   */
  tag: 15,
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
  /** The same letters, spaced or punctuated differently: "haircut" for "Hair cut". */
  compact: 0.9,
  /** A typing slip. Only looked for once nothing was found as typed. */
  typo: 0.5,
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

/** A field with the work that does not depend on the query already done. */
export interface IndexedSearchField {
  kind: SearchFieldKind
  /** Case and accents folded, so scoring only ever compares text. */
  text: string
  /** Where each word starts, for the fields a looser match is allowed in. */
  words: readonly string[]
}

const WORD_SEPARATORS = /[^\p{L}\p{N}]+/u
const wordsOf = (text: string): string[] => text.split(WORD_SEPARATORS).filter(Boolean)

/**
 * Folding and splitting cost far more than comparing, and ran again for every word of every record
 * on every key. Doing them once per record leaves typing with plain string comparisons.
 */
export const indexSearchField = ({ kind, value }: SearchField): IndexedSearchField => {
  const text = normalizeSearchText(value)
  return { kind, text, words: kind === 'amount' || kind === 'date' ? [] : wordsOf(text) }
}

const isWordCharacter = /[a-z0-9]/

const strengthOf = (haystack: string, token: string): number | null => {
  if (!haystack) return null
  if (haystack === token) return HIT_STRENGTH.exact
  if (haystack.startsWith(token)) return HIT_STRENGTH.prefix
  // A word the token opens. Any non-alphanumeric counts as the boundary, so
  // punctuation-separated words ("Netflix/Spotify", "Car-Fund") behave like spaced ones.
  let found = haystack.indexOf(token, 1)
  if (found === -1) return null
  for (; found !== -1; found = haystack.indexOf(token, found + 1)) {
    if (!isWordCharacter.test(haystack[found - 1])) return HIT_STRENGTH.wordPrefix
  }
  return HIT_STRENGTH.substring
}

/** Long enough that running words together still names something. The server uses the same floor. */
const MINIMUM_COMPACT_LENGTH = 4

/**
 * The token with its separators gone, against the words run together from the start of any of them:
 * "haircut" opens "Hair cut" and "ewallet" opens "E-Wallet". Starting at a word is what keeps
 * "hear" out of "the art".
 */
const matchesCompact = (words: readonly string[], token: string): boolean => {
  const compact = wordsOf(token).join('')
  if (compact.length < MINIMUM_COMPACT_LENGTH) return false
  return words.some((_, start) => {
    let joined = ''
    for (let index = start; index < words.length && joined.length < compact.length; index += 1) joined += words[index]
    return joined.startsWith(compact)
  })
}

/** How many slips a word of this length may hold before it stops being that word. */
const allowedSlips = (length: number): number => length >= 7 ? 2 : length >= 4 ? 1 : 0

/**
 * Whether the token is this word, or the start of it, give or take a few slips: a letter missed,
 * doubled, wrong, or swapped with its neighbour. Compared with the start of the word so a result
 * shows while the word is still being typed. The first letter must be right, because that is the
 * one people rarely miss and the one that keeps "food" from finding "good".
 */
const isTypoOf = (word: string, token: string): boolean => {
  const slips = allowedSlips(token.length)
  if (slips === 0 || word[0] !== token[0] || word.length < token.length - slips) return false
  const width = Math.min(word.length, token.length + slips)
  let beforeLast: number[] = []
  let last = Array.from({ length: width + 1 }, (_, index) => index)
  for (let row = 1; row <= token.length; row += 1) {
    const current = [row]
    let best = row
    for (let column = 1; column <= width; column += 1) {
      const isSame = token[row - 1] === word[column - 1]
      let cost = Math.min(last[column] + 1, current[column - 1] + 1, last[column - 1] + (isSame ? 0 : 1))
      if (row > 1 && column > 1 && token[row - 1] === word[column - 2] && token[row - 2] === word[column - 1]) {
        cost = Math.min(cost, beforeLast[column - 2] + 1)
      }
      current.push(cost)
      best = Math.min(best, cost)
    }
    if (best > slips) return false
    beforeLast = last
    last = current
  }
  return Math.min(...last) <= slips
}

export interface SearchLeniency {
  /** Match words however they are spaced or punctuated. */
  compact?: boolean
  /** Match words with a slip in them. */
  typos?: boolean
  /** Only the start of a word counts, in every field. */
  wordStartsOnly?: boolean
  /** Words that stand for a day, such as "today", and the date each one is. */
  namedDays?: Readonly<Record<string, string>>
}

const fieldStrength = (
  field: IndexedSearchField, token: string, monthIsNamed: boolean, leniency: SearchLeniency,
): number | null => {
  if (field.kind === 'date') {
    return leniency.namedDays?.[token] === field.text || isDateToken(field.text, token, monthIsNamed)
      ? HIT_STRENGTH.exact
      : null
  }
  const strength = strengthOf(field.text, token)
  // "50" is the whole of 50.00, not the start of it, so that amount leads 50.25 and 150.00.
  if (field.kind === 'amount') {
    return strength !== null && Number(token) === Number(field.text) ? HIT_STRENGTH.exact : strength
  }
  const needsWordStart = leniency.wordStartsOnly || field.kind === 'tag'
  if (field.kind === 'tag' && token.length < 3) return null
  if (strength !== null && !(needsWordStart && strength < HIT_STRENGTH.wordPrefix)) return strength
  if (leniency.compact && matchesCompact(field.words, token)) return HIT_STRENGTH.compact
  // A figure with a slip in it is another figure.
  if (leniency.typos && !/\d/.test(token) && field.words.some(word => isTypoOf(word, token))) return HIT_STRENGTH.typo
  return null
}

const STRICT: SearchLeniency = {}

/**
 * Score one record against one query.
 *
 * Returns `null` when any token matches nothing, so absence is a distinct answer rather than a
 * zero that would sort alongside a genuine weak match.
 */
export const scoreIndexedFields = (
  fields: readonly IndexedSearchField[], tokens: readonly string[], leniency: SearchLeniency = STRICT,
): number | null => {
  if (tokens.length === 0) return 0
  const monthIsNamed = tokens.some(isMonthToken)
  let total = 0
  for (const token of tokens) {
    let best = 0
    for (const field of fields) {
      const strength = fieldStrength(field, token, monthIsNamed, leniency)
      if (strength !== null) best = Math.max(best, strength * FIELD_WEIGHTS[field.kind])
    }
    if (best === 0) return null
    total += best
  }
  return total
}

/** The same score for fields used once, such as a Ledger row being filtered. */
export const scoreSearchFields = (fields: readonly SearchField[], tokens: readonly string[]): number | null =>
  tokens.length === 0 ? 0 : scoreIndexedFields(fields.map(indexSearchField), tokens)
