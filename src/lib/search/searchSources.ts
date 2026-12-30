/**
 * Turns the records supplied by the app into ranked search results.
 *
 * Nothing in this module fetches, and nothing renders. The overlay owns the one lazy loan load
 * needed to make search complete before handing data here; a result carries a `target` describing
 * where it goes, and the overlay maps that onto the existing navigation helpers.
 */

import type {
  AppTab,
  LedgerAccount,
  Loan,
  RecurringPayment,
  SavingsGoal,
  Transaction,
  WishlistItem,
} from '../../types'
import { amountFields, dateFields, scoreSearchFields, tokenizeQuery, transactionSearchFields, type SearchField } from './searchMatch'
import { financialDate } from '../financialDate'
import { formatOccurrenceDate } from '../formatOccurrenceDate'
import { hasBillingEnded } from '../recurringPayments'
import { SEARCH_PAGES, pageMatches } from './searchPages'

export type SearchResultKind = 'transaction' | 'draft' | 'account' | 'bill' | 'loan' | 'commitment' | 'reward' | 'page'

/**
 * Where a result goes. Every kind now lands on its own row rather than its page: commitments,
 * rewards and drafts each gained a highlight id for this, so arriving from search looks the
 * same everywhere -- the shared ring from `useHighlightedElement`. Landing on a page and
 * leaving the user to find the record themselves is what this replaced.
 */
export type SearchTarget =
  | { to: 'transaction'; transactionId: string; transactionDate?: string }
  | { to: 'draft'; draftId: string }
  | { to: 'account'; accountId: string }
  | { to: 'bill'; recurringPaymentId: string }
  | { to: 'loan'; loanId: string }
  | { to: 'commitment'; savingsGoalId: string }
  | { to: 'reward'; wishlistItemId: string }
  | { to: 'page'; tab: AppTab; search?: Record<string, string | null> }

export interface SearchResult {
  /** Unique across kinds, so the overlay can key rows without colliding ids from two stores. */
  id: string
  kind: SearchResultKind
  title: string
  subtitle: string
  /** Absent when the record has no single meaningful figure. Masked by the overlay, not here. */
  amount?: number
  /** Extra right-hand context (a date, a due day, a bucket) that is never an amount. */
  meta?: string
  /**
   * The record exists but its write has not reached the server yet. Rendered through the shared
   * `RowSyncBadge` contract, never a hand-written word: a record created offline is real and
   * must be findable, and saying so is what stops it reading as already filed.
   */
  isPendingSync?: boolean
  target: SearchTarget
  /** When it happened, for records that did. Equal matches read newest first. */
  occurredOn?: string
  score: number
}

export interface SearchOptions {
  /**
   * Whether a query may match against amounts. False while sensitive mode hides them: a hit on
   * "12.50" would confirm that a 12.50 row exists, which is the value the mask is withholding.
   */
  includeAmounts: boolean
}

export interface SearchSourceData {
  transactions?: readonly Transaction[]
  /** Local-only rows from the Draft Transactions queue; they have never reached the server. */
  draftTransactions?: readonly Transaction[]
  accounts?: readonly LedgerAccount[]
  recurringPayments?: readonly RecurringPayment[]
  loans?: readonly Loan[]
  savingsGoals?: readonly SavingsGoal[]
  wishlist?: readonly WishlistItem[]
}

/** Per-kind cap. A query like "a" matches nearly everything; the list stays scannable. */
export const RESULTS_PER_KIND = 6

const field = (kind: SearchField['kind'], value: string | null | undefined): SearchField[] =>
  value ? [{ kind, value }] : []

/**
 * One rule for every kind, including transactions: a record queued for deletion is on its way
 * out, and offering a jump to a row that is about to vanish is worse than not offering it. Its
 * sibling state is the opposite — `isPendingSync` keeps the record, and labels it.
 */
const isPendingDelete = (record: { isPendingDelete?: boolean }): boolean => record.isPendingDelete === true

const bucketOf = (ledgerCategory: string | null | undefined): string => {
  if (!ledgerCategory) return ''
  const [bucket] = ledgerCategory.split(':')
  return bucket ?? ''
}

/**
 * Ranks but no longer caps. The cap belongs to grouping, which is the only place that can also
 * report what it dropped — slicing here is what made "20 matches" render as a silent "6 found".
 *
 * Ten visits to one shop match equally well, and only six are shown, so the latest come first.
 */
const rank = (results: SearchResult[]): SearchResult[] =>
  results.sort((left, right) => right.score - left.score
    || (right.occurredOn ?? '').localeCompare(left.occurredOn ?? '')
    || left.title.localeCompare(right.title))

const collect = <T,>(
  items: readonly T[] | undefined,
  tokens: readonly string[],
  build: (item: T) => { fields: SearchField[]; result: Omit<SearchResult, 'score'> } | null,
): SearchResult[] => {
  if (!items?.length || tokens.length === 0) return []
  const matched: SearchResult[] = []
  for (const item of items) {
    const candidate = build(item)
    if (!candidate) continue
    const score = scoreSearchFields(candidate.fields, tokens)
    if (score === null) continue
    matched.push({ ...candidate.result, score })
  }
  return rank(matched)
}

export const buildSearchResults = (
  data: SearchSourceData,
  query: string,
  options: SearchOptions = { includeAmounts: true },
): SearchResult[] => {
  const tokens = tokenizeQuery(query)
  if (tokens.length === 0) return []

  const amounts = options.includeAmounts ? amountFields : () => []

  const transactions = collect(data.transactions, tokens, transaction => {
    if (isPendingDelete(transaction)) return null
    return {
      fields: transactionSearchFields(transaction, options.includeAmounts),
      result: {
        id: `transaction:${transaction.id}`,
        kind: 'transaction' as const,
        title: transaction.description?.trim() || transaction.category,
        subtitle: transaction.category,
        amount: transaction.amount,
        meta: transaction.date ? formatOccurrenceDate(transaction.date.slice(0, 10)) : undefined,
        isPendingSync: transaction.isPendingSync,
        occurredOn: transaction.date,
        target: { to: 'transaction' as const, transactionId: transaction.id, transactionDate: transaction.date },
      },
    }
  })

  // Drafts never reached the server, so they exist only in this browser — exactly the records
  // people lose track of, and the ones a cycle-scoped ledger search cannot surface.
  const drafts = collect(data.draftTransactions, tokens, draft => {
    if (!draft.description?.trim()) return null
    return {
      fields: [
        ...field('title', draft.description),
        ...field('keyword', draft.category),
        ...field('keyword', bucketOf(draft.ledgerCategory)),
        ...dateFields(draft.date),
        ...amounts(draft.amount),
      ],
      result: {
        id: `draft:${draft.id}`,
        kind: 'draft' as const,
        title: draft.description,
        // Category first, state second — the same shape as `Rewards · Claimed` and
        // `Everyday · Closed`, which is also what lets the tile take its category colour.
        subtitle: draft.category ? `${draft.category} · Not added yet` : 'Not added yet',
        amount: draft.amount,
        meta: draft.date ? formatOccurrenceDate(draft.date.slice(0, 10)) : undefined,
        occurredOn: draft.date,
        target: { to: 'draft' as const, draftId: String(draft.id) },
      },
    }
  })

  const accounts = collect(data.accounts, tokens, account => isPendingDelete(account) ? null : ({
    fields: [
      ...field('title', account.name),
      ...field('keyword', account.bucket),
      ...field('keyword', account.kind),
      ...amounts(account.remaining),
    ],
    result: {
      id: `account:${account.id}`,
      kind: 'account' as const,
      title: account.name,
      subtitle: account.isArchived ? `${account.bucket} · Closed` : account.bucket,
      amount: account.remaining,
      isPendingSync: account.isPendingSync,
      target: { to: 'account' as const, accountId: account.id },
    },
  }))

  const bills = collect(data.recurringPayments, tokens, payment => isPendingDelete(payment) ? null : ({
    fields: [
      ...field('title', payment.name),
      ...field('keyword', payment.category),
      ...field('keyword', bucketOf(payment.ledgerCategory)),
      ...dateFields(payment.nextDueDate),
      ...amounts(payment.amount),
    ],
    result: {
      id: `bill:${payment.id}`,
      kind: 'bill' as const,
      title: payment.name,
      subtitle: hasBillingEnded(payment)
        ? `${payment.category} · Ended`
        : payment.active ? payment.category : `${payment.category} · Paused`,
      amount: payment.amount,
      meta: payment.nextDueDate ? formatOccurrenceDate(payment.nextDueDate.slice(0, 10)) : undefined,
      isPendingSync: payment.isPendingSync,
      target: { to: 'bill' as const, recurringPaymentId: payment.id },
    },
  }))

  const loans = collect(data.loans, tokens, loan => {
    if (isPendingDelete(loan)) return null
    const outstanding = loan.isRecalculating || loan.scheduleStatus === 'Incomplete'
      ? undefined
      : loan.snapshot?.outstandingBalance
    return {
      fields: [
        ...field('title', loan.name),
        ...field('keyword', loan.recurringPaymentName),
        ...amounts(outstanding),
      ],
      result: {
        id: `loan:${loan.id}`,
        kind: 'loan' as const,
        title: loan.name,
        subtitle: loan.recurringPaymentName ? `Paid by ${loan.recurringPaymentName}` : 'Loan',
        amount: outstanding,
        isPendingSync: loan.isPendingSync,
        target: { to: 'loan' as const, loanId: loan.id },
      },
    }
  })

  const commitments = collect(data.savingsGoals, tokens, goal => isPendingDelete(goal) ? null : ({
    fields: [
      ...field('title', goal.name),
      ...field('keyword', goal.fundingBucket),
      ...dateFields(goal.targetDate),
      ...amounts(goal.targetAmount),
    ],
    result: {
      id: `commitment:${goal.id}`,
      kind: 'commitment' as const,
      title: goal.name,
      subtitle: goal.status === 'completed' ? 'Commitment · Done' : 'Commitment',
      amount: goal.targetAmount,
      meta: goal.targetDate ? formatOccurrenceDate(goal.targetDate.slice(0, 10)) : undefined,
      isPendingSync: goal.isPendingSync,
      target: { to: 'commitment' as const, savingsGoalId: String(goal.id) },
    },
  }))

  const rewards = collect(data.wishlist, tokens, item => {
    if (isPendingDelete(item)) return null
    // Claimed rewards no longer have cards on the Rewards rail. Keep them searchable only when
    // they can honestly open their authoritative purchase transaction instead.
    if (item.isPurchased && !item.purchaseTransactionId) return null
    return {
      fields: [
        ...field('title', item.name),
        ...field('keyword', item.priority),
        ...amounts(item.price),
      ],
      result: {
        id: `reward:${item.id}`,
        kind: 'reward' as const,
        title: item.name,
        subtitle: item.isPurchased ? 'Reward · Claimed' : 'Reward',
        amount: item.price,
        isPendingSync: item.isPendingSync,
        target: item.isPurchased
          ? {
              to: 'transaction' as const,
              transactionId: String(item.purchaseTransactionId),
              transactionDate: item.purchasedAt ? financialDate(new Date(item.purchasedAt)) : undefined,
            }
          : { to: 'reward' as const, wishlistItemId: String(item.id) },
      },
    }
  })

  // Review is left out while it is empty, as the navigation leaves it out.
  const reachablePages = SEARCH_PAGES.filter(page =>
    pageMatches(page, tokens) && (page.id !== 'review' || Boolean(data.draftTransactions?.length)))
  const pages = collect(reachablePages, tokens, page => ({
    fields: [
      ...field('title', page.title),
      ...field('keyword', page.place),
      ...page.keywords.map(value => ({ kind: 'keyword' as const, value })),
    ],
    result: {
      id: `page:${page.id}`,
      kind: 'page' as const,
      title: page.title,
      subtitle: page.place,
      target: { to: 'page' as const, tab: page.tab, search: page.search },
    },
  // Search is for finding records first: a page wins only over records that match it less well.
  })).map(result => ({ ...result, score: result.score / 2 }))

  return [...transactions, ...drafts, ...accounts, ...bills, ...loans, ...commitments, ...rewards, ...pages]
}

/** Order of the result groups when they match equally well, most-searched-for first. */
const SEARCH_GROUP_ORDER: readonly SearchResultKind[] = [
  'transaction',
  'draft',
  'account',
  'bill',
  'loan',
  'commitment',
  'reward',
  'page',
]

/** Plain-language group headings. No jargon: "Bills", not "Recurring payment entities". */
const SEARCH_GROUP_LABELS: Record<SearchResultKind, string> = {
  transaction: 'Transactions in the selected cycle',
  draft: 'Drafts waiting to be added',
  account: 'Accounts',
  bill: 'Bills & subscriptions',
  loan: 'Loans',
  commitment: 'Commitments',
  reward: 'Rewards',
  page: 'Pages and settings',
}

export interface SearchGroup {
  kind: SearchResultKind
  label: string
  /** Capped at `RESULTS_PER_KIND`; these are exactly the rows the overlay renders. */
  results: SearchResult[]
  /** How many matched before the cap, so a truncated group can say what it is not showing. */
  totalMatched: number
}

/**
 * Groups ranked results for display, applies the per-kind cap, and reports what the cap dropped.
 *
 * The cap lives here rather than in `rank` because this is the only place that still knows the
 * full count: capping earlier discarded it silently, so twenty matching transactions rendered as
 * six rows under the words "6 found" and nothing said the other fourteen existed.
 *
 * The group holding the best match comes first, so an account named exactly what was typed is not
 * left under six purchases that only mention it.
 */
export const groupSearchResults = (results: readonly SearchResult[]): SearchGroup[] =>
  SEARCH_GROUP_ORDER
    .map(kind => {
      const matched = results.filter(result => result.kind === kind)
      return {
        kind,
        label: SEARCH_GROUP_LABELS[kind],
        results: matched.slice(0, RESULTS_PER_KIND),
        totalMatched: matched.length,
      }
    })
    .filter(group => group.results.length > 0)
    .sort((left, right) => right.results[0].score - left.results[0].score)

/**
 * The rows the overlay will actually render, in group order. Keyboard selection walks this, so
 * it must be the capped set — arrowing onto a row that grouping dropped would move the active
 * option to something nobody can see.
 */
export const visibleSearchResults = (groups: readonly SearchGroup[]): SearchResult[] =>
  groups.flatMap(group => group.results)
