/**
 * Turns the records supplied by the app into entries that can be searched.
 *
 * Nothing in this module fetches, and nothing renders. The overlay owns the lazy loads needed to
 * make search complete before handing data here; a result carries a `target` describing where it
 * goes, and the overlay maps that onto the existing navigation helpers.
 *
 * Entries are built once per change of data, with everything that does not depend on the query
 * already worked out. What a row shows is left to `toResult`, because formatting a date for every
 * record on every key is most of what made typing slow, and only the rows on screen need it.
 */

import type {
  AppTab,
  LedgerAccount,
  Loan,
  RecurringPayment,
  SavingsGoal,
  Transaction,
  TransactionCategory,
  VaultDocument,
  WishlistItem,
} from '../../types'
import { amountFields, dateFields, indexSearchField, transactionSearchFields, type IndexedSearchField, type SearchField } from './searchMatch'
import { financialDate } from '../financialDate'
import { formatOccurrenceDate } from '../formatOccurrenceDate'
import { hasBillingEnded, RECURRING_PAYMENT_MODE_LABELS } from '../recurringPayments'
import { isDiscardedTransaction } from '../transactionFilters'
import type { SearchAction, SearchActionId } from './searchActions'
import type { SearchableInvestments } from './searchInvestments'
import { SEARCH_PAGES, type SearchPage } from './searchPages'

export type SearchResultKind =
  | 'transaction' | 'draft' | 'account' | 'category' | 'bill' | 'loan' | 'commitment' | 'reward'
  | 'investment' | 'document' | 'action' | 'page' | 'recent'

/** Transactions stand in two groups while an older cycle is selected: that one, and today's. */
export type SearchGroupId = SearchResultKind | 'current-transaction'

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
  | { to: 'category'; category: string }
  | { to: 'bill'; recurringPaymentId: string }
  | { to: 'loan'; loanId: string }
  | { to: 'commitment'; savingsGoalId: string }
  | { to: 'reward'; wishlistItemId: string }
  | { to: 'holding'; instrumentId: string }
  | { to: 'brokerage'; investmentAccountId: string }
  | { to: 'document'; documentId: number; taxYear: number }
  | { to: 'page'; tab: AppTab; search?: Record<string, string | null> }
  | { to: 'action'; action: SearchActionId }
  /** Fills the search field again instead of leaving. */
  | { to: 'query'; query: string }

export interface SearchResult {
  /** Unique across kinds, so the overlay can key rows without colliding ids from two stores. */
  id: string
  kind: SearchResultKind
  title: string
  subtitle: string
  /** The bucket or category whose colour the tile takes. Absent for what has neither. */
  tone?: string
  /** Absent when the record has no single meaningful figure. Masked by the overlay, not here. */
  amount?: number
  /** The query named this amount, so the row can say that is why it is here. */
  isAmountMatch?: boolean
  /** Extra right-hand context (a date, a due day, a bucket) that is never an amount. */
  meta?: string
  /**
   * The record exists but its write has not reached the server yet. Rendered through the shared
   * `RowSyncBadge` contract, never a hand-written word: a record created offline is real and
   * must be findable, and saying so is what stops it reading as already filed.
   */
  isPendingSync?: boolean
  target: SearchTarget
}

export interface SearchOptions {
  /**
   * Whether a query may match against amounts. False while sensitive mode hides them: a hit on
   * "12.50" would confirm that a 12.50 row exists, which is the value the mask is withholding.
   */
  includeAmounts: boolean
}

export interface SearchableDocument extends VaultDocument {
  /** A document stores only its relief's id, and the name belongs to the tax year. */
  reliefName?: string
}

export interface SearchSourceData {
  transactions?: readonly Transaction[]
  /** Today's cycle, while another one is selected. */
  currentCycleTransactions?: readonly Transaction[]
  /** Local-only rows from the Draft Transactions queue; they have never reached the server. */
  draftTransactions?: readonly Transaction[]
  accounts?: readonly LedgerAccount[]
  categories?: readonly TransactionCategory[]
  recurringPayments?: readonly RecurringPayment[]
  loans?: readonly Loan[]
  savingsGoals?: readonly SavingsGoal[]
  wishlist?: readonly WishlistItem[]
  investments?: SearchableInvestments | null
  documents?: readonly SearchableDocument[]
  actions?: readonly SearchAction[]
}

/** A word a record answers to but does not show, and how the row says so when it is the reason. */
export interface SearchTag {
  field: IndexedSearchField
  label: string
}

export interface SearchEntry {
  id: string
  group: SearchGroupId
  title: string
  /** When it happened, for records that did. Equal matches read newest first. */
  occurredOn?: string
  fields: readonly IndexedSearchField[]
  tags: readonly SearchTag[]
  /** Pages, actions and categories are on offer everywhere, so a record that fits as well leads. */
  weight: number
  /**
   * Pages and actions answer only to the start of a word. A record is worth finding from its
   * middle; a page turning up because "rent" sits inside "current" is only in the way.
   */
  wordStartsOnly: boolean
  toResult: () => SearchResult
}

const field = (kind: SearchField['kind'], value: string | null | undefined): SearchField[] =>
  value ? [{ kind, value }] : []

/** Each word or phrase is a tag of its own, so "yearly" and "annual" both open "Annually". */
const tag = (label: string | null | undefined, ...alsoCalled: string[]): SearchTag[] =>
  label ? [label, ...alsoCalled].map(value => ({ label, field: indexSearchField({ kind: 'tag', value }) })) : []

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

const dateLabel = (date: string | null | undefined): string | undefined =>
  date ? formatOccurrenceDate(date.slice(0, 10)) : undefined

interface EntrySource {
  title: string
  fields: SearchField[]
  tags?: SearchTag[]
  occurredOn?: string
  toResult: () => Omit<SearchResult, 'id' | 'kind' | 'title'>
}

const entriesFor = <T,>(
  kind: SearchResultKind,
  items: readonly T[] | undefined,
  idOf: (item: T) => string | number,
  describe: (item: T) => EntrySource | null,
  options: { group?: SearchGroupId; weight?: number; wordStartsOnly?: boolean } = {},
): SearchEntry[] => {
  const entries: SearchEntry[] = []
  for (const item of items ?? []) {
    const source = describe(item)
    if (!source) continue
    const id = `${kind}:${idOf(item)}`
    const tags = source.tags ?? []
    let result: SearchResult | undefined
    entries.push({
      id,
      group: options.group ?? kind,
      title: source.title,
      occurredOn: source.occurredOn,
      fields: [...source.fields.map(indexSearchField), ...tags.map(item => item.field)],
      tags,
      weight: options.weight ?? 1,
      wordStartsOnly: options.wordStartsOnly ?? false,
      toResult: () => (result ??= { id, kind, title: source.title, ...source.toResult() }),
    })
  }
  return entries
}

const describePage = (page: SearchPage): EntrySource => ({
  title: page.title,
  fields: [
    ...field('title', page.title),
    ...field('keyword', page.place),
    ...page.keywords.map(value => ({ kind: 'keyword' as const, value })),
  ],
  toResult: () => ({ subtitle: page.place, target: { to: 'page', tab: page.tab, search: page.search } }),
})

const describeAction = (action: SearchAction): EntrySource => ({
  title: action.title,
  fields: [...field('title', action.title), ...action.keywords.map(value => ({ kind: 'keyword' as const, value }))],
  toResult: () => ({ subtitle: action.hint, target: { to: 'action', action: action.id } }),
})

const ON_OFFER = { weight: 0.5, wordStartsOnly: true }

export const pageEntries = (pages: readonly SearchPage[]): SearchEntry[] =>
  entriesFor('page', pages, page => page.id, describePage, ON_OFFER)

export const actionEntries = (actions: readonly SearchAction[] | undefined): SearchEntry[] =>
  entriesFor('action', actions, action => action.id, describeAction, ON_OFFER)

export const buildSearchEntries = (
  data: SearchSourceData,
  options: SearchOptions = { includeAmounts: true },
): SearchEntry[] => {
  const amounts = options.includeAmounts ? amountFields : () => []
  const accountNames = new Map((data.accounts ?? []).map(account => [account.id, account.name]))
  const accountTags = (...ids: Array<string | null | undefined>): SearchTag[] =>
    [...new Set(ids)].flatMap(id => tag(id ? accountNames.get(id) : null))

  const describeTransaction = (transaction: Transaction): EntrySource | null => {
    // A skipped bill leaves a discarded row behind, and the Ledger never shows one.
    if (isPendingDelete(transaction) || isDiscardedTransaction(transaction)) return null
    return {
      title: transaction.description?.trim() || transaction.category,
      fields: transactionSearchFields(transaction, options.includeAmounts),
      tags: accountTags(
        transaction.accountId, transaction.counterAccountId, ...Object.values(transaction.splitAccountIds ?? {}),
      ),
      occurredOn: transaction.date,
      toResult: () => ({
        subtitle: transaction.category,
        tone: transaction.category,
        amount: transaction.amount,
        meta: dateLabel(transaction.date),
        isPendingSync: transaction.isPendingSync,
        target: { to: 'transaction', transactionId: transaction.id, transactionDate: transaction.date },
      }),
    }
  }

  const transactions = entriesFor('transaction', data.transactions, transaction => transaction.id, describeTransaction)
  const selectedIds = new Set((data.currentCycleTransactions?.length ? data.transactions ?? [] : []).map(item => item.id))
  const currentTransactions = entriesFor(
    'transaction',
    data.currentCycleTransactions?.filter(transaction => !selectedIds.has(transaction.id)),
    transaction => transaction.id,
    describeTransaction,
    { group: 'current-transaction' },
  )

  // Drafts never reached the server, so they exist only in this browser — exactly the records
  // people lose track of, and the ones a cycle-scoped ledger search cannot surface. One with no
  // description is the one most in need of finding, so it goes by its category, as a saved
  // transaction does, or by what it is.
  const drafts = entriesFor('draft', data.draftTransactions, draft => draft.id, draft => ({
    title: draft.description?.trim() || draft.category || 'Draft with no description',
    fields: [
      ...field('title', draft.description?.trim() || draft.category || 'Draft with no description'),
      ...field('keyword', draft.category),
      ...field('keyword', bucketOf(draft.ledgerCategory)),
      ...dateFields(draft.date),
      ...amounts(draft.amount),
    ],
    tags: accountTags(draft.accountId, draft.counterAccountId),
    occurredOn: draft.date,
    toResult: () => ({
      subtitle: draft.category ? `${draft.category} · Not added yet` : 'Not added yet',
      tone: draft.category,
      amount: draft.amount,
      meta: dateLabel(draft.date),
      target: { to: 'draft', draftId: String(draft.id) },
    }),
  }))

  const accounts = entriesFor('account', data.accounts, account => account.id, account => isPendingDelete(account) ? null : ({
    title: account.name,
    fields: [
      ...field('title', account.name),
      ...field('keyword', account.bucket),
      ...field('keyword', account.kind),
      ...amounts(account.remaining),
    ],
    tags: account.isArchived ? tag('Closed', 'Archived') : [],
    toResult: () => ({
      subtitle: account.isArchived ? `${account.bucket} · Closed` : account.bucket,
      tone: account.bucket,
      amount: account.remaining,
      isPendingSync: account.isPendingSync,
      target: { to: 'account', accountId: account.id },
    }),
  }))

  const categories = entriesFor('category', data.categories, category => category.id, category => isPendingDelete(category) ? null : ({
    title: category.name,
    fields: [...field('title', category.name), ...amounts(category.cycleLimit)],
    toResult: () => ({
      subtitle: category.cycleLimit == null ? 'See its transactions' : 'See its transactions · Limit per cycle',
      tone: category.name,
      amount: category.cycleLimit ?? undefined,
      isPendingSync: category.isPendingSync,
      target: { to: 'category', category: category.name },
    }),
  }), { weight: 0.5 })

  const bills = entriesFor('bill', data.recurringPayments, payment => payment.id, payment => {
    if (isPendingDelete(payment)) return null
    const state = hasBillingEnded(payment) ? 'Ended' : payment.active ? null : 'Paused'
    return {
      title: payment.name,
      fields: [
        ...field('title', payment.name),
        ...field('keyword', payment.category),
        ...field('keyword', bucketOf(payment.ledgerCategory)),
        ...dateFields(payment.nextDueDate),
        ...amounts(payment.amount),
      ],
      tags: [
        ...(payment.frequency === 'Annually' ? tag('Annually', 'yearly') : tag('Monthly')),
        ...tag(RECURRING_PAYMENT_MODE_LABELS[payment.paymentMode]),
        // Already in the row, so it is only matched: a label of its own would say it twice.
        ...(state ? [{ label: '', field: indexSearchField({ kind: 'tag', value: state }) }] : []),
        ...accountTags(payment.accountId),
      ],
      toResult: () => ({
        subtitle: state ? `${payment.category} · ${state}` : payment.category,
        tone: payment.category,
        amount: payment.amount,
        meta: dateLabel(payment.nextDueDate),
        isPendingSync: payment.isPendingSync,
        target: { to: 'bill', recurringPaymentId: payment.id },
      }),
    }
  })

  const loans = entriesFor('loan', data.loans, loan => loan.id, loan => {
    if (isPendingDelete(loan)) return null
    const outstanding = loan.isRecalculating || loan.scheduleStatus === 'Incomplete'
      ? undefined
      : loan.snapshot?.outstandingBalance
    return {
      title: loan.name,
      fields: [
        ...field('title', loan.name),
        ...field('keyword', loan.recurringPaymentName),
        ...amounts(outstanding),
      ],
      toResult: () => ({
        subtitle: loan.recurringPaymentName ? `Paid by ${loan.recurringPaymentName}` : 'Loan',
        amount: outstanding,
        isPendingSync: loan.isPendingSync,
        target: { to: 'loan', loanId: loan.id },
      }),
    }
  })

  const commitments = entriesFor('commitment', data.savingsGoals, goal => goal.id, goal => isPendingDelete(goal) ? null : ({
    title: goal.name,
    fields: [
      ...field('title', goal.name),
      ...field('keyword', goal.fundingBucket),
      ...dateFields(goal.targetDate),
      ...amounts(goal.targetAmount),
      ...amounts(goal.earmarkedAmount || null),
    ],
    tags: goal.status === 'completed' ? [{ label: '', field: indexSearchField({ kind: 'tag', value: 'Done completed' }) }] : [],
    toResult: () => ({
      subtitle: goal.status === 'completed' ? 'Commitment · Done' : 'Commitment',
      tone: goal.fundingBucket,
      amount: goal.targetAmount,
      meta: dateLabel(goal.targetDate),
      isPendingSync: goal.isPendingSync,
      target: { to: 'commitment', savingsGoalId: String(goal.id) },
    }),
  }))

  const rewards = entriesFor('reward', data.wishlist, item => item.id, item => {
    if (isPendingDelete(item)) return null
    // Claimed rewards no longer have cards on the Rewards rail. Keep them searchable only when
    // they can honestly open their authoritative purchase transaction instead.
    if (item.isPurchased && !item.purchaseTransactionId) return null
    return {
      title: item.name,
      fields: [
        ...field('title', item.name),
        ...field('keyword', item.priority),
        ...amounts(item.price),
      ],
      tags: item.isPurchased ? [{ label: '', field: indexSearchField({ kind: 'tag', value: 'Claimed purchased bought' }) }] : [],
      toResult: () => ({
        subtitle: item.isPurchased ? 'Reward · Claimed' : 'Reward',
        tone: 'Rewards',
        amount: item.price,
        isPendingSync: item.isPendingSync,
        target: item.isPurchased
          ? {
              to: 'transaction',
              transactionId: String(item.purchaseTransactionId),
              transactionDate: item.purchasedAt ? financialDate(new Date(item.purchasedAt)) : undefined,
            }
          : { to: 'reward', wishlistItemId: String(item.id) },
      }),
    }
  })

  const investments = [
    ...entriesFor('investment', data.investments?.instruments, instrument => instrument.id, instrument => ({
      title: instrument.name || instrument.symbol,
      fields: [
        ...field('title', instrument.symbol),
        ...field('title', instrument.name),
        ...field('keyword', instrument.group),
        ...amounts(instrument.value),
      ],
      tags: instrument.accountNames.flatMap(name => tag(name)),
      toResult: () => ({
        subtitle: [instrument.symbol, instrument.group, instrument.isArchived && 'Archived'].filter(Boolean).join(' · '),
        tone: 'Investment',
        amount: instrument.value,
        isPendingSync: instrument.isPendingSync,
        target: { to: 'holding', instrumentId: instrument.id },
      }),
    })),
    ...entriesFor('investment', data.investments?.accounts, account => `account-${account.id}`, account => ({
      title: account.name,
      fields: [...field('title', account.name), ...field('keyword', account.currency), ...field('keyword', 'Brokerage account')],
      toResult: () => ({
        subtitle: `Investment account · ${account.currency}${account.isArchived ? ' · Archived' : ''}`,
        tone: 'Investment',
        isPendingSync: account.isPendingSync,
        target: { to: 'brokerage', investmentAccountId: account.id },
      }),
    })),
  ]

  const documents = entriesFor('document', data.documents, document => document.id, document => {
    if (isPendingDelete(document)) return null
    return {
      title: document.originalFileName,
      fields: [
        ...field('title', document.originalFileName),
        ...field('keyword', document.reliefName),
        ...field('keyword', String(document.taxYear)),
      ],
      occurredOn: document.uploadedAt,
      toResult: () => ({
        subtitle: document.reliefName ?? 'Vault document',
        meta: `Tax year ${document.taxYear}`,
        isPendingSync: document.isPendingSync,
        target: { to: 'document', documentId: document.id, taxYear: document.taxYear },
      }),
    }
  })

  // Review is left out while it is empty, as the navigation leaves it out.
  const pages = pageEntries(SEARCH_PAGES.filter(page => page.id !== 'review' || Boolean(data.draftTransactions?.length)))

  return [
    ...transactions, ...currentTransactions, ...drafts, ...accounts, ...categories, ...bills, ...loans,
    ...commitments, ...rewards, ...investments, ...documents, ...actionEntries(data.actions), ...pages,
  ]
}
