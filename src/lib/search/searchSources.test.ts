import { describe, expect, it } from 'vitest'
import type {
  InvestmentAllocationOverview, InvestmentPortfolio, LedgerAccount, Loan, RecurringPayment, SavingsGoal, Transaction,
  TransactionCategory, WishlistItem,
} from '../../types'
import { availableSearchActions } from './searchActions'
import { searchableInvestments } from './searchInvestments'
import { RESULTS_PER_GROUP, searchRecords, startingGroups, type SearchQueryOptions } from './searchRecords'
import { buildSearchEntries, type SearchOptions, type SearchSourceData, type SearchableDocument } from './searchSources'

const search = (data: SearchSourceData, query: string, options?: SearchOptions, queryOptions?: SearchQueryOptions) =>
  searchRecords(buildSearchEntries(data, options), query, queryOptions)

/** The rows on screen, in the order they stand there. */
const findRows = (data: SearchSourceData, query: string, options?: SearchOptions) =>
  search(data, query, options).groups.flatMap(group => group.results)

const transaction = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 'tx-1',
  date: '2026-08-04',
  description: 'Coffee beans',
  category: 'Food',
  ledgerCategory: 'Essentials',
  amount: -12.5,
  ...overrides,
})

const account = (overrides: Partial<LedgerAccount> = {}): LedgerAccount => ({
  id: 'acc-1',
  name: 'Maybank Current',
  bucket: 'Essentials',
  kind: 'Bank',
  isArchived: false,
  remaining: 3200,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
  ...overrides,
} as LedgerAccount)

const bill = (overrides: Partial<RecurringPayment> = {}): RecurringPayment => ({
  id: 'rp-1',
  name: 'Netflix',
  amount: 55,
  frequency: 'Monthly',
  category: 'Entertainment',
  ledgerCategory: 'Rewards',
  accountId: 'acc-1',
  nextDueDate: '2026-08-20',
  dueDate: 20,
  startDate: '2026-01-20',
  active: true,
  paymentMode: 'Manual',
  ...overrides,
} as RecurringPayment)

const loan = (overrides: Partial<Loan> = {}): Loan => ({
  id: 'loan-1',
  name: 'Education loan',
  recurringPaymentId: 'rp-ptptn',
  recurringPaymentName: 'PTPTN',
  openingPrincipal: 12000,
  trackingStartDate: '2026-01-01',
  annualRatePercent: 1.5,
  termPeriods: 120,
  interestMethod: 'ReducingBalance',
  snapshot: {
    outstandingBalance: 12000,
    scheduledPayment: 120,
    totalScheduledInterest: 300,
    totalInterestPaid: 0,
    payments: [],
    futureSchedule: [],
  },
  ...overrides,
})

const goal = (overrides: Partial<SavingsGoal> = {}): SavingsGoal => ({
  id: 1,
  name: 'Car fund',
  targetAmount: 20000,
  earmarkedAmount: 500,
  fundingBucket: 'Rewards',
  targetDate: '2027-01-01',
  priority: 'High',
  status: 'active',
  isRecurring: false,
  recurrenceMonths: 0,
  ...overrides,
} as SavingsGoal)

const reward = (overrides: Partial<WishlistItem> = {}): WishlistItem => ({
  id: 1,
  name: 'Headphones',
  price: 899,
  priority: 'Medium',
  isPurchased: false,
  createdAt: '2026-02-01',
  isActive: true,
  ...overrides,
} as WishlistItem)

describe('finding records', () => {
  it('returns nothing for an empty query rather than every record', () => {
    expect(findRows({ transactions: [transaction()] }, '   ')).toEqual([])
  })

  it('finds a transaction by description and targets it for highlight', () => {
    const [result] = findRows({ transactions: [transaction()] }, 'coffee')
    expect(result.kind).toBe('transaction')
    expect(result.title).toBe('Coffee beans')
    expect(result.amount).toBe(-12.5)
    expect(result.target).toEqual({ to: 'transaction', transactionId: 'tx-1', transactionDate: '2026-08-04' })
  })

  it('matches transfers by description and grouped amount, and formats the date', () => {
    const row = transaction({
      description: 'Café transfer',
      ledgerCategory: 'AccountMove',
      amount: -1500,
      excludeFromAutocomplete: true,
    })
    const [result] = findRows({ transactions: [row] }, 'cafe august 1,500.00')
    expect(result.id).toBe('transaction:tx-1')
    expect(result.meta).toBe(new Date('2026-08-04T12:00:00').toLocaleDateString(undefined, {
      year: 'numeric', month: 'short', day: 'numeric',
    }))
  })

  it('shows and searches the loan balance from its snapshot', () => {
    const loanRecord = loan()
    loanRecord.snapshot.outstandingBalance = 3500
    const data = { loans: [loanRecord] }
    expect(findRows(data, '3,500')[0]?.amount).toBe(3500)
    expect(findRows(data, '12000')).toEqual([])
    loanRecord.scheduleStatus = 'Incomplete'
    expect(findRows(data, 'education')[0]?.amount).toBeUndefined()
  })

  it('matches an amount on its bare magnitude so an outflow is findable', () => {
    expect(findRows({ transactions: [transaction()] }, '12.50')).toHaveLength(1)
    expect(findRows({ transactions: [transaction()] }, '13')).toHaveLength(0)
  })

  it('finds a transaction by category and by bucket', () => {
    expect(findRows({ transactions: [transaction()] }, 'food')).toHaveLength(1)
    expect(findRows({ transactions: [transaction()] }, 'essentials')).toHaveLength(1)
  })

  it('reads the bucket out of a compound ledger category', () => {
    const split = transaction({ ledgerCategory: 'Transfer:Growth->Essentials' })
    expect(findRows({ transactions: [split] }, 'transfer')).toHaveLength(1)
  })

  it('skips rows being deleted and rows with no description', () => {
    expect(findRows({ transactions: [transaction({ isPendingDelete: true })] }, 'coffee')).toEqual([])
    expect(findRows({ transactions: [transaction({ description: '  ' })] }, 'coffee')).toEqual([])
  })

  it('labels a closed account and a paused bill instead of hiding them', () => {
    const [closed] = findRows({ accounts: [account({ isArchived: true })] }, 'maybank')
    expect(closed.subtitle).toBe('Essentials · Closed')
    const [paused] = findRows({ recurringPayments: [bill({ active: false })] }, 'netflix')
    expect(paused.subtitle).toBe('Entertainment · Paused')
  })

  it('labels a bill whose schedule has ended even when its active flag remains set', () => {
    const [ended] = findRows({
      recurringPayments: [bill({ active: true, endDate: '2000-01-01' })],
    }, 'netflix')

    expect(ended.subtitle).toBe('Entertainment · Ended')
  })

  it('finds a loan through its linked bill name', () => {
    const [found] = findRows({ loans: [loan()] }, 'ptptn')
    expect(found.kind).toBe('loan')
    expect(found.title).toBe('Education loan')
    expect(found.subtitle).toBe('Paid by PTPTN')
  })

  it('sends every kind to its own row, so no result lands on a page and leaves the user searching again', () => {
    const [foundBill] = findRows({ recurringPayments: [bill()] }, 'netflix')
    expect(foundBill.target).toEqual({ to: 'bill', recurringPaymentId: 'rp-1' })
    const [foundLoan] = findRows({ loans: [loan()] }, 'education')
    expect(foundLoan.target).toEqual({ to: 'loan', loanId: 'loan-1' })
    const [foundGoal] = findRows({ savingsGoals: [goal()] }, 'car')
    expect(foundGoal.target).toEqual({ to: 'commitment', savingsGoalId: '1' })
    const [foundReward] = findRows({ wishlist: [reward()] }, 'headphones')
    expect(foundReward.target).toEqual({ to: 'reward', wishlistItemId: '1' })
    const [foundDraft] = findRows(
      { draftTransactions: [transaction({ id: 'draft-1', description: 'Weekend market' })] },
      'market',
    )
    expect(foundDraft.kind).toBe('draft')
    expect(foundDraft.target).toEqual({ to: 'draft', draftId: 'draft-1' })
  })

  it('opens a claimed reward through its linked purchase and omits an unlinked dead end', () => {
    const [claimed] = findRows({
      wishlist: [reward({
        isPurchased: true,
        purchaseTransactionId: 'purchase-tx-1',
        purchasedAt: '2026-07-18T08:00:00.000Z',
      })],
    }, 'headphones')
    expect(claimed.target).toEqual({
      to: 'transaction',
      transactionId: 'purchase-tx-1',
      transactionDate: '2026-07-18',
    })

    expect(findRows({
      wishlist: [reward({ isPurchased: true, purchaseTransactionId: null })],
    }, 'headphones')).toEqual([])
  })

  it('finds Ledger rows independently of their description autocomplete flags', () => {
    const generated = transaction({
      id: 'tx-split',
      description: '[Split: Essentials] Salary',
      excludeFromAutocomplete: true,
    })
    const adjustment = transaction({
      id: 'tx-adj',
      description: 'Salary adjustment',
      isAccountBalanceAdjustment: true,
    })
    const legacy = transaction({ id: 'tx-legacy', description: 'Salary' })
    const results = findRows(
      { transactions: [generated, adjustment, legacy] },
      'salary',
    )
    expect(results.map(result => result.id)).toEqual(expect.arrayContaining([
      'transaction:tx-split', 'transaction:tx-adj', 'transaction:tx-legacy',
    ]))
  })

  it('drops a record queued for deletion and labels one still waiting to be saved', () => {
    const deleted = findRows({
      transactions: [transaction({ isPendingDelete: true })],
      accounts: [account({ isPendingDelete: true })],
      recurringPayments: [bill({ isPendingDelete: true })],
      loans: [loan({ isPendingDelete: true })],
      savingsGoals: [goal({ isPendingDelete: true })],
      wishlist: [reward({ isPendingDelete: true })],
    }, 'e')
    expect(deleted).toEqual([])

    const [pendingAccount] = findRows(
      { accounts: [account({ isPendingSync: true })] },
      'maybank',
    )
    expect(pendingAccount.isPendingSync).toBe(true)
  })

  it('narrows by when something happened, which is what an ANDed two-word query promised', () => {
    const august = transaction({ id: 'tx-aug', date: '2026-08-04', description: 'Coffee beans' })
    const january = transaction({ id: 'tx-jan', date: '2026-01-04', description: 'Coffee beans' })
    const source = { transactions: [august, january] }

    expect(findRows(source, 'coffee jan').map(result => result.id)).toEqual(['transaction:tx-jan'])
    expect(findRows(source, 'coffee january').map(result => result.id)).toEqual(['transaction:tx-jan'])
    expect(findRows(source, 'coffee 2026')).toHaveLength(2)
    expect(findRows(source, 'coffee march')).toEqual([])
  })

  it('searches every record kind from one query', () => {
    const results = findRows({
      transactions: [transaction({ description: 'Fund transfer' })],
      accounts: [account({ name: 'Fund account' })],
      recurringPayments: [bill({ name: 'Fund fee' })],
      savingsGoals: [goal({ name: 'Car fund' })],
      wishlist: [reward({ name: 'Fund book' })],
    }, 'fund')
    expect([...new Set(results.map(result => result.kind))].sort()).toEqual(
      ['account', 'bill', 'commitment', 'page', 'reward', 'transaction'],
    )
  })

  it('ranks a stronger match first', () => {
    const results = findRows({
      transactions: [
        transaction({ id: 'tx-weak', description: 'Discount at Carrefour' }),
        transaction({ id: 'tx-strong', description: 'Car service' }),
      ],
    }, 'car')
    expect(results[0].id).toBe('transaction:tx-strong')
  })

  it('gives every result a unique id across kinds sharing a numeric key', () => {
    const results = findRows({ savingsGoals: [goal()], wishlist: [reward({ name: 'Car mount' })] }, 'car')
    expect(new Set(results.map(result => result.id)).size).toBe(results.length)
  })
})

describe('pages and settings', () => {
  const titles = (query: string) => findRows({}, query).map(result => result.title)

  it.each([
    ['notif', 'Notifications'],
    ['dark mode', 'Preferences'],
    ['hide amounts', 'Preferences'],
    ['2fa', 'Security & devices'],
    ['password', 'Security & devices'],
    ['spending limits', 'Categories and limits'],
    ['currency', 'Budget split and rules'],
    ['vault', 'Vault'],
    ['loans', 'Loans'],
    ['investment plan', 'Investment plan'],
    ['forecast', 'Forecast'],
    ['what if', 'Forecast'],
    ['two factor', 'Security & devices'],
    ['factor', 'Security & devices'],
    ['spending guides', 'Categories and limits'],
  ])('finds the page for "%s"', (query, title) => {
    expect(titles(query)[0]).toBe(title)
  })

  it('opens each on the section that holds it', () => {
    const [security] = findRows({}, 'password')
    expect(security.target).toEqual({ to: 'page', tab: 'settings', search: { section: 'security' } })
    expect(security.amount).toBeUndefined()
  })

  it('answers only to the start of a word, never the middle or a single letter', () => {
    expect(titles('ault')).toEqual([])
    expect(titles('v')).toEqual([])
  })

  it('leaves Review out while it is empty, as the navigation does', () => {
    expect(titles('review')).toEqual([])
    const draft = { id: 9, date: '2026-08-04', description: 'Unmatched', amount: -5 } as unknown as Transaction
    expect(findRows({ draftTransactions: [draft] }, 'review').map(result => result.title)).toContain('Review')
  })

  it('comes after a record that matches as well', () => {
    const groups = search({ accounts: [account({ name: 'Rewards card' })] }, 'rewards').groups
    expect(groups.map(group => group.id)).toEqual(['account', 'page'])
  })
})

describe('order', () => {
  it('lists the latest of equal matches first, so the cap drops the oldest', () => {
    const visits = ['2026-08-01', '2026-08-20', '2026-08-09'].map(date =>
      transaction({ id: date, date, description: 'Coffee beans' }))
    expect(findRows({ transactions: visits }, 'coffee').map(result => result.id)).toEqual(
      ['transaction:2026-08-20', 'transaction:2026-08-09', 'transaction:2026-08-01'],
    )
  })

  it('puts the group holding the best match first', () => {
    const groups = search({
      transactions: [transaction({ description: 'Transfer to Maybank' })],
      accounts: [account({ name: 'Maybank' })],
    }, 'maybank').groups
    expect(groups.map(group => group.id)).toEqual(['account', 'transaction'])
  })
})

describe('typing an amount or a date the way it is written', () => {
  const rows = {
    transactions: [
      transaction({ id: 'christmas', date: '2026-12-25', description: 'Dinner', amount: -12.5 }),
      transaction({ id: 'boxing', date: '2026-12-26', description: 'Lunch', amount: -1500 }),
      transaction({ id: 'january', date: '2026-01-25', description: 'Books', amount: -40 }),
    ],
  }
  const ids = (query: string) => findRows(rows, query).map(result => result.id.replace('transaction:', ''))

  it.each([
    ['rm12.50', ['christmas']],
    ['RM 12.50', ['christmas']],
    ['-RM12.50', ['christmas']],
    ['$12.50', ['christmas']],
    ['-12.50', ['christmas']],
    ['rm1,500', ['boxing']],
    ['dinner rm 12.50', ['christmas']],
    ['2026-12-25', ['christmas']],
    ['25/12/2026', ['christmas']],
    ['25/12', ['christmas']],
    ['25 dec', ['christmas']],
    ['26th december', ['boxing']],
    ['2026-12', ['boxing', 'christmas']],
  ])('finds "%s"', (query, expected) => {
    expect(ids(query)).toEqual(expected)
  })

  it('does not read a number on its own as a day of the month', () => {
    expect(ids('26')).not.toEqual(['boxing'])
    expect(findRows(rows, '25', { includeAmounts: false })).toEqual([])
  })

  it('leaves a name that only looks like a currency alone', () => {
    const shop = { transactions: [transaction({ description: 'RM Tailors' })] }
    expect(findRows(shop, 'rm tailors')).toHaveLength(1)
  })
})

describe('grouping', () => {
  it('groups in a fixed order when they match equally and omits empty groups', () => {
    const groups = search({
      wishlist: [reward({ name: 'Car mount' })],
      transactions: [transaction({ description: 'Car wash' })],
    }, 'car').groups
    expect(groups.map(group => group.id)).toEqual(['transaction', 'reward'])
    expect(groups[0].label).toBe('Transactions in the selected cycle')
  })

  it('caps a group but still says how many matched, so nothing is dropped silently', () => {
    const many = Array.from({ length: RESULTS_PER_GROUP + 4 }, (_, index) =>
      transaction({ id: `tx-${index}`, description: `Coffee ${index}` }))
    const [group] = search({ transactions: many }, 'coffee').groups
    expect(group.results).toHaveLength(RESULTS_PER_GROUP)
    expect(group.totalMatched).toBe(RESULTS_PER_GROUP + 4)
  })

  it('reports no phantom extras when everything fits', () => {
    const [group] = search({ transactions: [transaction()] }, 'coffee').groups
    expect(group.totalMatched).toBe(group.results.length)
  })

  it('shows more of one group when asked, and leaves the others as they are', () => {
    const many = Array.from({ length: 20 }, (_, index) => transaction({ id: `tx-${index}`, description: `Coffee ${index}` }))
    const drafts = Array.from({ length: 20 }, (_, index) => transaction({ id: `draft-${index}`, description: `Coffee ${index}` }))
    const { groups } = search({ transactions: many, draftTransactions: drafts }, 'coffee', undefined, { limits: { transaction: 56 } })
    expect(groups.map(group => [group.id, group.results.length])).toEqual([['transaction', 20], ['draft', RESULTS_PER_GROUP]])
  })

  it('names the cycle on screen, and keeps the current one apart from it', () => {
    const shared = transaction({ id: 'shared' })
    const { groups } = search(
      { transactions: [shared], currentCycleTransactions: [shared, transaction({ id: 'now', date: '2026-12-30' })] },
      'coffee', undefined, { cycles: { selected: 'Aug 2026', current: 'Jan 2027' } },
    )
    expect(groups.map(group => [group.label, group.results.map(result => result.id)])).toEqual([
      ['Transactions in Aug 2026', ['transaction:shared']],
      ['Transactions in Jan 2027, the current cycle', ['transaction:now']],
    ])
  })
})

describe('what a record also answers to', () => {
  const accounts = [account(), account({ id: 'acc-2', name: 'Visa card' })]

  it('finds a transaction by the account that paid for it, and says so', () => {
    const rows = {
      accounts,
      transactions: [transaction({ accountId: 'acc-1' }), transaction({ id: 'tx-2', accountId: 'acc-2' })],
    }
    const [found, ...others] = findRows(rows, 'maybank coffee')
    expect(found).toMatchObject({ id: 'transaction:tx-1', subtitle: 'Food · Maybank Current' })
    expect(others).toEqual([])
    expect(findRows(rows, 'coffee')[0].subtitle).toBe('Food')
  })

  it('finds a transfer by the account it went to', () => {
    expect(findRows({ accounts, transactions: [transaction({ accountId: 'acc-1', counterAccountId: 'acc-2' })] }, 'visa coffee'))
      .toHaveLength(1)
  })

  it.each([
    ['annually', { frequency: 'Annually' }], ['yearly', { frequency: 'Annually' }], ['monthly', {}],
    ['manual', {}], ['auto deduct', { paymentMode: 'AutoDeduct' }], ['paused', { active: false }],
    ['ended', { endDate: '2000-01-01' }],
  ] as Array<[string, Partial<RecurringPayment>]>)('finds a bill that is %s', (query, overrides) => {
    expect(findRows({ recurringPayments: [bill(overrides)] }, query).map(result => result.id)).toContain('bill:rp-1')
  })

  it('never lists every bill for the middle of such a word', () => {
    expect(findRows({ recurringPayments: [bill()] }, 'on')).toEqual([])
  })

  it('finds commitments by what is set aside and by being done, and rewards by being claimed', () => {
    expect(findRows({ savingsGoals: [goal()] }, '500')[0]?.kind).toBe('commitment')
    expect(findRows({ savingsGoals: [goal({ status: 'completed' })] }, 'done')[0]?.subtitle).toBe('Commitment · Done')
    expect(findRows({ wishlist: [reward({ isPurchased: true, purchaseTransactionId: 'tx' })] }, 'claimed')[0]?.subtitle)
      .toBe('Reward · Claimed')
  })

  it('takes each row\'s colour from its own bucket or category', () => {
    expect(findRows({ savingsGoals: [goal({ fundingBucket: 'Growth' })] }, 'car')[0]?.tone).toBe('Growth')
    expect(findRows({ transactions: [transaction()] }, 'coffee')[0]?.tone).toBe('Food')
  })

  it('never shows the row a skipped bill leaves behind', () => {
    expect(findRows({ transactions: [transaction({ ledgerCategory: 'discarded' })] }, 'coffee')).toEqual([])
  })

  it('finds a draft that has no description yet', () => {
    const drafts = { draftTransactions: [transaction({ id: 'draft-1', description: ' ' })] }
    expect(findRows(drafts, 'food')[0]).toMatchObject({ title: 'Food', target: { to: 'draft', draftId: 'draft-1' } })
    expect(findRows(drafts, '12.50')).toHaveLength(1)
    const bare = { draftTransactions: [transaction({ id: 'draft-2', description: '', category: '' })] }
    expect(findRows(bare, '12.50')[0]?.title).toBe('Draft with no description')
  })

  it('reads today and yesterday as the days they are', () => {
    const rows = { transactions: [transaction({ id: 'now', date: '2027-01-01' }), transaction({ id: 'before', date: '2026-12-31' })] }
    const on = (query: string) => search(rows, query, undefined, { namedDays: { today: '2027-01-01', yesterday: '2026-12-31' } })
      .groups.flatMap(group => group.results.map(result => result.id))
    expect(on('coffee today')).toEqual(['transaction:now'])
    expect(on('yesterday')).toEqual(['transaction:before'])
  })

  it('marks a row that is here for its amount, and puts the amount itself first', () => {
    const rows = { transactions: [-25.5, -150, -50].map(amount => transaction({ id: String(amount), amount })) }
    expect(findRows(rows, '50').map(result => result.id)).toEqual(['transaction:-50', 'transaction:-25.5', 'transaction:-150'])
    expect(findRows(rows, '50')[0].isAmountMatch).toBe(true)
    expect(findRows(rows, 'coffee')[0].isAmountMatch).toBeFalsy()
  })
})

describe('words typed another way', () => {
  const names = (query: string, ...descriptions: string[]) =>
    findRows({ transactions: descriptions.map(description => transaction({ id: description, description, category: '', ledgerCategory: '' })) }, query)
      .map(result => result.title)

  it.each([
    ['haircut', 'Hair cut'], ['hair cut', 'Haircut'], ['ewallet', 'E-Wallet top up'], ['7eleven', '7-Eleven'],
    ['grocreies', 'Groceries'], ['netflx', 'Netflix'], ['starbuks cofee', 'Starbucks coffee'],
  ])('finds "%s" in "%s"', (query, description) => {
    expect(names(query, description)).toEqual([description])
  })

  it('looks for slips only when nothing matches as typed', () => {
    expect(names('grab', 'Grab ride', 'Crab noodles', 'Grub')).toEqual(['Grab ride'])
  })

  it('never reads one figure as another', () => {
    expect(findRows({ transactions: [transaction({ amount: -1250 })] }, '1251')).toEqual([])
  })
})

describe('investments, documents and categories', () => {
  const allocation = {
    sleeves: [{ sleeve: 'core', label: 'Core shares' }],
    assignments: [{ instrumentId: 'voo', symbol: 'VOO', name: 'Vanguard S&P 500', sleeve: 'core' }],
    holdingValues: [{ instrumentId: 'voo', value: 4200 }],
  } as unknown as InvestmentAllocationOverview
  const portfolio = {
    instruments: [{ id: 'gold', symbol: 'GLD', name: 'Gold trust', isArchived: false }],
    holdings: [{ instrumentId: 'gold', accountName: 'Moomoo', valueApp: 90 }],
    accounts: [{ id: 'moo', name: 'Moomoo', baseCurrency: 'USD', isArchived: false }],
  } as unknown as InvestmentPortfolio

  it('finds a fund by its symbol, name and group before Investments has been opened', () => {
    const data = { investments: searchableInvestments(allocation, null) }
    for (const query of ['voo', 'vanguard', 'core shares']) {
      expect(findRows(data, query)[0]).toMatchObject({
        title: 'Vanguard S&P 500', subtitle: 'VOO · Core shares', amount: 4200, target: { to: 'holding', instrumentId: 'voo' },
      })
    }
  })

  it('adds the saved portfolio\'s own funds and accounts, and finds a fund by where it is held', () => {
    const data = { investments: searchableInvestments(allocation, portfolio) }
    expect(findRows(data, 'moomoo').map(result => result.target)).toEqual([
      { to: 'brokerage', investmentAccountId: 'moo' }, { to: 'holding', instrumentId: 'gold' },
    ])
  })

  it('finds a document by its name, relief and tax year', () => {
    const documents = [{
      id: 7, originalFileName: 'Dental receipt.pdf', reliefName: 'Medical expenses', taxYear: 2026, uploadedAt: '2026-05-01T00:00:00Z',
    }] as unknown as SearchableDocument[]
    for (const query of ['dental', 'medical', '2026']) {
      expect(findRows({ documents }, query)[0]).toMatchObject({
        title: 'Dental receipt.pdf', subtitle: 'Medical expenses', target: { to: 'document', documentId: 7, taxYear: 2026 },
      })
    }
  })

  it('offers a category ahead of the purchases filed under it', () => {
    const groups = search({
      categories: [{ id: 1, name: 'Groceries', cycleLimit: 600 } as unknown as TransactionCategory],
      transactions: [transaction({ description: 'Market', category: 'Groceries' })],
    }, 'groceries').groups
    expect(groups.map(group => group.id)).toEqual(['category', 'transaction'])
    expect(groups[0].results[0]).toMatchObject({ amount: 600, target: { to: 'category', category: 'Groceries' } })
  })
})

describe('actions', () => {
  const context = {
    darkMode: false, hideSensitive: false, canToggleSensitive: true, canOpenForms: true, aiConfigured: true, pendingBillCount: 2,
  }
  const first = (query: string, overrides = {}) =>
    findRows({ actions: availableSearchActions({ ...context, ...overrides }) }, query)[0]

  it.each([
    ['new expense', 'expense'], ['income', 'income'], ['transfer', 'transfer'], ['scan', 'scan-receipt'], ['ask ai', 'ask-ai'],
    ['bills to review', 'review-bills'], ['export', 'export-ledger'], ['csv', 'export-ledger'], ['dark theme', 'toggle-theme'],
    ['hide sensitive', 'toggle-sensitive'],
  ])('offers "%s"', (query, action) => {
    expect(first(query)?.target).toEqual({ to: 'action', action })
  })

  it('leaves out what sensitive mode closes', () => {
    const ids = availableSearchActions({ ...context, hideSensitive: true, canOpenForms: false }).map(action => action.id)
    expect(ids).not.toEqual(expect.arrayContaining(['scan-receipt']))
    expect(ids).not.toContain('export-ledger')
    expect(ids).toContain('toggle-sensitive')
  })

  it('offers recent searches, quick actions and places before anything is typed', () => {
    const groups = startingGroups(['coffee'], availableSearchActions(context))
    expect(groups.map(group => group.label)).toEqual(['Recent searches', 'Quick actions', 'Go to'])
    expect(groups[0].results[0]).toMatchObject({ title: 'coffee', target: { to: 'query', query: 'coffee' } })
    expect(groups[2].results.map(result => result.title)).toContain('Forecast')
    expect(startingGroups([], []).map(group => group.id)).toEqual(['page'])
  })
})
