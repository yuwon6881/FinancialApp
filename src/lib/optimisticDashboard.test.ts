import { describe, expect, it } from 'vitest'
import type { DashboardData, Transaction } from '../types'
import type { QueuedOp } from './outbox'
import { computeOptimisticDashboard, projectAlternateCycle } from './optimisticDashboard'

const transaction = (partial: Partial<Transaction> & Pick<Transaction, 'id' | 'amount'>): Transaction => ({
  date: '2026-08-10',
  description: String(partial.id),
  category: 'Food',
  ledgerCategory: 'Essentials',
  ...partial,
} as Transaction)

const baseTransactions = (): Transaction[] => [
  transaction({ id: 'salary', amount: 500, category: 'Salary', ledgerCategory: 'IncomeSplit:50,20,20,10', date: '2026-08-01' }),
  transaction({ id: 'food', amount: -20, category: 'Food', ledgerCategory: 'Essentials' }),
]

function dashboard(stabilityRecovery?: DashboardData['stabilityRecovery']): DashboardData {
  return {
    setting: {
      selectedMonth: 'Aug', selectedYear: 2026, cycleDay: 1, currency: 'USD',
      essentialsAlloc: .5, growthAlloc: .2, stabilityAlloc: .2, rewardsAlloc: .1,
      targetStabilityFund: 1000,
    } as DashboardData['setting'],
    cycleLabel: 'Aug 01 ~ Aug 31, 2026',
    categories: [
      { name: 'Essentials', allocation: .5, target: 250, incomeAllocated: 250, budget: 100, netChange: 230, spent: 20, remaining: 330 },
      { name: 'Growth', allocation: .2, target: 100, incomeAllocated: 100, budget: 0, netChange: 100, spent: 0, remaining: 100 },
      { name: 'Stability', allocation: .2, target: 100, incomeAllocated: 100, budget: 0, netChange: 100, spent: 0, remaining: 100 },
      { name: 'Rewards', allocation: .1, target: 50, incomeAllocated: 50, budget: 0, netChange: 50, spent: 0, remaining: 50 },
    ],
    stats: {
      totalBalance: 480, monthlyIncome: 500, monthlyInflow: 500, monthlyExpenses: 20,
      activeRecurringTotal: 0, growthPercentAchieved: 1, stabilityPercentReached: .1,
      pastThreeMonthsRewardsAverage: 0, hasRewardsHistory: false,
    },
    activeRecurringPayments: [], pendingNotifications: [],
    trendPoints: [{ cycleKey: '2026-08', month: 'Aug', balance: 100 }],
    last3TrendPoints: [{ cycleKey: '2026-08', month: 'Aug', balance: 100 }],
    last6TrendPoints: [{ cycleKey: '2026-08', month: 'Aug', balance: 100 }],
    monthlyCategoryBreakdown: [{ category: 'Food', amount: 20 }],
    last3CategoryBreakdown: [], last6CategoryBreakdown: [], yearlyCategoryBreakdown: [],
    cycleSummaryInsights: {
      cycleLengthDays: 31, noSpendDays: 30, transactionCount: 1,
      committedSpend: 0, discretionarySpend: 20,
    },
    stabilityRecovery,
  }
}

const recovery = (overrides: Partial<NonNullable<DashboardData['stabilityRecovery']>> = {}): NonNullable<DashboardData['stabilityRecovery']> => ({
  isActive: true,
  markedTotal: 500,
  target: 1000,
  currentBalance: 900,
  outstandingShortfall: 500,
  cycleKey: '2026-09',
  paymentThisCycle: 166.67,
  putBackThisCycle: 0,
  dueThisCycle: 166.67,
  paymentNextCycle: 166.67,
  isDeferred: false,
  status: 'due',
  estimatedCyclesLeft: 3,
  withdrawals: [],
  repaidTotal: 0,
  essentialsCommitted: 0,
  rewardsCommitted: 0,
  suggestedDraws: [],
  ...overrides,
})

const op = (partial: Partial<QueuedOp>): QueuedOp => ({
  id: 'op-1', entity: 'transaction', type: 'add', targetId: 'new', createdAt: 1, retryCount: 0,
  ...partial,
})

describe('a closed cycle with changes still waiting', () => {
  const closed = (): DashboardData => {
    const data = dashboard()
    return {
      ...data,
      stats: { ...data.stats, stabilityTargetAtCycleClose: 200 },
      categories: data.categories.map(category => category.name === 'Essentials'
        ? { ...category, accounts: [{ id: 'bank', name: 'Bank', remaining: 300 }, { id: 'cash', name: 'Cash', remaining: 30 }] }
        : category),
    }
  }
  const late = op({ payload: { date: '2026-08-20', amount: -25, category: 'Food', ledgerCategory: 'Essentials', accountId: 'bank' } })

  it('measures Stability against the target the cycle closed with', () => {
    const projected = computeOptimisticDashboard(closed(), { activeOps: [late], transactions: baseTransactions() })!
    expect(projected.stats.stabilityPercentReached).toBe(0.5)
  })

  it('moves the cycle\'s account balances with its buckets', () => {
    const { dashboardData, transactions } = projectAlternateCycle(closed(), [late], [], baseTransactions())
    const essentials = dashboardData!.categories.find(category => category.name === 'Essentials')!
    expect(essentials.remaining).toBe(305)
    expect(essentials.accounts!.map(account => account.remaining)).toEqual([275, 30])
    expect(transactions).toHaveLength(3)
  })
})

describe('a bill paused or removed before it is sent', () => {
  const base = () => ({
    ...dashboard(),
    activeRecurringPayments: [{
      id: 'occ-1', recurringPaymentId: 'rent', name: 'Rent', amount: 100, category: 'Home', ledgerCategory: 'Essentials',
      dueDate: '2026-08-05', isPaid: false, isDiscarded: false, status: 'Pending', isActiveSchedule: true,
    }] as DashboardData['activeRecurringPayments'],
    pendingNotifications: [
      { id: 'n1', recurringPaymentId: 'rent', name: 'Rent', amount: 100, billingDate: '2026-08-05' },
      { id: 'n2', recurringPaymentId: 'gym', name: 'Gym', amount: 40, billingDate: '2026-08-03' },
    ] as DashboardData['pendingNotifications'],
  })
  const bill = (type: QueuedOp['type'], createdAt: number, payload?: QueuedOp['payload']) =>
    op({ id: `${type}-${createdAt}`, entity: 'recurringPayment', type, targetId: 'rent', createdAt, payload })
  const shown = (...activeOps: QueuedOp[]) => {
    const data = computeOptimisticDashboard(base(), { activeOps, transactions: baseTransactions() })!
    return { asked: data.pendingNotifications.map(row => row.name), held: data.activeRecurringPayments[0].isActiveSchedule }
  }

  it('is no longer asked about, and nothing is held back for it', () => {
    expect(shown(bill('delete', 1))).toEqual({ asked: ['Gym'], held: false })
    expect(shown(bill('toggle', 1, { active: false }))).toEqual({ asked: ['Gym'], held: false })
  })

  it('goes by the last of several changes, in the order they were made', () => {
    expect(shown(bill('toggle', 2, { active: true }), bill('toggle', 1, { active: false }))).toEqual({ asked: ['Rent', 'Gym'], held: true })
    expect(shown(bill('update', 1, { name: 'Flat' }))).toEqual({ asked: ['Rent', 'Gym'], held: true })
  })
})

describe('the four buckets with changes still waiting', () => {
  const bucketOf = (data: DashboardData, name: string) => data.categories.find(category => category.name === name)!
  const project = (data: DashboardData, activeOps: QueuedOp[], transactions = baseTransactions()) =>
    computeOptimisticDashboard(data, { activeOps, transactions })!
  /** What a reader can check on the page: the lines of a bucket, and its accounts, make its balance. */
  const addsUp = (data: DashboardData) => {
    for (const bucket of data.categories) {
      expect(bucket.budget + bucket.netChange, bucket.name).toBeCloseTo(bucket.remaining, 6)
      if (bucket.accounts) {
        expect(bucket.accounts.reduce((sum, account) => sum + account.remaining, 0), `${bucket.name} accounts`)
          .toBeCloseTo(bucket.remaining, 6)
      }
    }
  }
  const withAccounts = (): DashboardData => {
    const data = dashboard()
    return {
      ...data,
      categories: data.categories.map(category => ({
        ...category,
        accounts: [{ id: `${category.name}-bank`, name: 'Bank', remaining: category.remaining }],
      })),
    }
  }

  it.each([
    ['added', op({ payload: { date: '2026-07-20', amount: -25, category: 'Food', ledgerCategory: 'Essentials', accountId: 'Essentials-bank' } }), baseTransactions(), 75],
    ['changed', op({
      type: 'update', targetId: 'july',
      payload: { date: '2026-07-20', amount: -60, category: 'Food', ledgerCategory: 'Essentials', accountId: 'Essentials-bank' },
    }), [...baseTransactions(), transaction({ id: 'july', amount: -40, date: '2026-07-20', accountId: 'Essentials-bank' })], 80],
    ['deleted', op({ type: 'delete', targetId: 'july' }),
      [...baseTransactions(), transaction({ id: 'july', amount: -40, date: '2026-07-20', accountId: 'Essentials-bank' })], 140],
  ] as const)('carries over what an entry of an earlier cycle %s', (_, operation, transactions, carriedOver) => {
    const data = project(withAccounts(), [operation], [...transactions])
    expect(bucketOf(data, 'Essentials')).toMatchObject({ budget: carriedOver, netChange: 230, remaining: carriedOver + 230 })
    addsUp(data)
  })

  it('moves an entry from an earlier cycle into this one without changing the balance', () => {
    const data = project(withAccounts(), [op({
      type: 'update', targetId: 'july',
      payload: { date: '2026-08-04', amount: -40, category: 'Food', ledgerCategory: 'Essentials', accountId: 'Essentials-bank' },
    })], [...baseTransactions(), transaction({ id: 'july', amount: -40, date: '2026-07-20', accountId: 'Essentials-bank' })])
    expect(bucketOf(data, 'Essentials')).toMatchObject({ budget: 140, netChange: 190, spent: 60, remaining: 330 })
    addsUp(data)
  })

  it('leaves a change dated after the cycle out of the bucket and its accounts alike', () => {
    const later = op({ payload: { date: '2026-09-02', amount: -25, category: 'Food', ledgerCategory: 'Essentials', accountId: 'Essentials-bank' } })
    const data = project(withAccounts(), [later])
    expect(bucketOf(data, 'Essentials').remaining).toBe(330)
    addsUp(data)
  })

  it('moves the account with the bucket when an entry leaves the cycle for a later one', () => {
    const paidFromBank = baseTransactions().map(row => row.id === 'food' ? { ...row, accountId: 'Essentials-bank' } : row)
    const data = project(withAccounts(), [op({ type: 'update', targetId: 'food', payload: { date: '2026-09-02' } })], paidFromBank)
    expect(bucketOf(data, 'Essentials')).toMatchObject({ remaining: 350, spent: 0 })
    addsUp(data)
  })

  it('moves money between accounts without moving their bucket, and follows an edit to another account', () => {
    const data = withAccounts()
    data.categories[0].accounts!.push({ id: 'cash', name: 'Cash', remaining: 0 })
    const moved = project(data, [op({
      payload: { date: '2026-08-12', amount: 80, category: 'Transfer', ledgerCategory: 'AccountMove', accountId: 'Essentials-bank', counterAccountId: 'cash' },
    })])
    expect(bucketOf(moved, 'Essentials')).toMatchObject({ remaining: 330, netChange: 230 })
    expect(bucketOf(moved, 'Essentials').accounts!.map(account => account.remaining)).toEqual([250, 80])
    addsUp(moved)

    const paidFromBank = baseTransactions().map(row => row.id === 'food' ? { ...row, accountId: 'Essentials-bank' } : row)
    const edited = project(data, [op({
      type: 'update', targetId: 'food',
      payload: { date: '2026-08-10', amount: -20, category: 'Food', ledgerCategory: 'Rewards', accountId: 'Rewards-bank' },
    })], paidFromBank)
    expect(bucketOf(edited, 'Essentials').accounts![0].remaining).toBe(350)
    expect(bucketOf(edited, 'Rewards').accounts![0].remaining).toBe(30)
    addsUp(edited)
  })

  it('leaves no fraction of a cent behind that would read as a balance below zero', () => {
    const data = dashboard()
    data.categories[3] = { ...data.categories[3], incomeAllocated: 0, budget: .3, netChange: 0, remaining: .3 }
    const spend = (id: string, amount: number) => op({
      id, targetId: id, payload: { date: '2026-08-11', amount, category: 'Food', ledgerCategory: 'Rewards' },
    })
    const rewards = bucketOf(project(data, [spend('a', -.1), spend('b', -.2)], []), 'Rewards')
    expect(rewards.remaining).toBe(0)
    expect(rewards.netChange).toBe(-.3)
  })

  describe('and the plan they are measured against', () => {
    const fresh = (): DashboardData => {
      const data = dashboard()
      return {
        ...data,
        stats: { ...data.stats, monthlyIncome: 0, growthPercentAchieved: 0 },
        categories: data.categories.map(category => ({
          ...category, target: 0, incomeAllocated: 0, spent: 0, netChange: 0, remaining: category.budget,
        })),
      }
    }
    const salary = (amount: number, ledgerCategory = 'Income') => op({
      targetId: 'pay', createdAt: Date.parse('2026-08-01T04:00:00Z'),
      payload: { date: '2026-08-01', amount, category: 'Salary', ledgerCategory },
    })
    const targets = (data: DashboardData) => data.categories.map(category => category.target)

    it('sets this cycle\'s targets from the first salary before it is sent', () => {
      const data = project(fresh(), [salary(1000)], [])
      expect(targets(data)).toEqual([500, 200, 200, 100])
      expect(bucketOf(data, 'Growth')).toMatchObject({ incomeAllocated: 200, netChange: 200 })
      expect(data.stats.growthPercentAchieved).toBe(1)
      addsUp(data)
    })

    it('keeps the plan\'s own target when the salary is split another way', () => {
      // Stability is full, so its share went to Growth.
      const data = project(fresh(), [salary(1000, 'IncomeSplit:50,40,0,10')], [])
      expect(targets(data)).toEqual([500, 200, 200, 100])
      expect(bucketOf(data, 'Growth').incomeAllocated).toBe(400)
    })

    it('follows a salary that is changed or deleted', () => {
      const saved = [transaction({ id: 'pay', amount: 500, category: 'Salary', ledgerCategory: 'Income', date: '2026-08-01', postedAt: '2026-08-01T04:00:00Z' })]
      expect(targets(project(dashboard(), [op({
        type: 'update', targetId: 'pay', payload: { amount: 800, date: '2026-08-01', category: 'Salary', ledgerCategory: 'Income' },
      })], saved))).toEqual([400, 160, 160, 80])
      expect(targets(project(dashboard(), [op({ type: 'delete', targetId: 'pay' })], saved))).toEqual([0, 0, 0, 0])
    })

    it('leaves the targets alone when no income changed, whatever plan the older entries had', () => {
      const data = dashboard()
      data.categories[1] = { ...data.categories[1], target: 125, allocation: .25 }
      const result = project(data, [op({ payload: { date: '2026-08-20', amount: -5, category: 'Food', ledgerCategory: 'Essentials' } })])
      expect(bucketOf(result, 'Growth')).toMatchObject({ target: 125, allocation: .25 })
    })

    it('shows a new plan\'s shares at once in a cycle without income, and keeps them off a salary already there', () => {
      const change = op({
        id: 'plan', entity: 'settings', type: 'update', targetId: 'settings', createdAt: 1,
        payload: { essentialsAlloc: .4, growthAlloc: .3, stabilityAlloc: .2, rewardsAlloc: .1 },
      })
      const open = { ...fresh(), setting: { ...fresh().setting, selectedYear: 2099 } }
      expect(project(open, [change], []).categories.map(category => category.allocation)).toEqual([.4, .3, .2, .1])

      const paid = project(dashboard(), [change])
      expect(paid.categories.map(category => category.allocation)).toEqual([.5, .2, .2, .1])
      expect(targets(paid)).toEqual([250, 100, 100, 50])
    })

    it('does not give a closed cycle the plan chosen after it ended', () => {
      const change = op({
        id: 'plan', entity: 'settings', type: 'update', targetId: 'settings', createdAt: Date.parse('2026-10-01T00:00:00Z'),
        payload: { essentialsAlloc: .4, growthAlloc: .3, stabilityAlloc: .2, rewardsAlloc: .1 },
      })
      expect(project(fresh(), [change], []).categories.map(category => category.allocation)).toEqual([.5, .2, .2, .1])
    })
  })

  describe('and the bills they still have to pay', () => {
    const payment = (amount: number) => transaction({
      id: 'rent-paid', amount, category: 'Bills', date: '2026-08-05', recurringPaymentId: 'rent', recurringOccurrenceDate: '2026-08-05',
    })
    const withRent = (row: Partial<DashboardData['activeRecurringPayments'][number]>): DashboardData => ({
      ...dashboard(),
      activeRecurringPayments: [{
        id: 'occ', recurringPaymentId: 'rent', name: 'Rent', amount: 120, scheduledAmount: 120, category: 'Bills',
        ledgerCategory: 'Essentials', dueDate: '2026-08-05', isPaid: true, isDiscarded: false, status: 'Paid',
        paidAmount: 120, remainingAmount: 0, paidDate: '2026-08-05', isActiveSchedule: true, ...row,
      }],
    })
    const rentAfter = (data: DashboardData, operation: QueuedOp, amount = -120) =>
      project(data, [operation], [...baseTransactions(), payment(amount)]).activeRecurringPayments[0]

    it('owes a bill again once its payment is deleted', () => {
      expect(rentAfter(withRent({}), op({ type: 'delete', targetId: 'rent-paid' })))
        .toMatchObject({ status: 'Pending', isPaid: false, paidAmount: 0, remainingAmount: 120, amount: 120, paidDate: null })
    })

    it('owes the rest of a bill whose payment is lowered', () => {
      expect(rentAfter(withRent({}), op({ type: 'update', targetId: 'rent-paid', payload: { amount: -50 } })))
        .toMatchObject({ status: 'PartiallyPaid', paidAmount: 50, remainingAmount: 70, amount: 70 })
    })

    it('leaves a bill alone when its payment only changes its name, and one that was skipped', () => {
      expect(rentAfter(withRent({}), op({ type: 'update', targetId: 'rent-paid', payload: { description: 'Flat' } })))
        .toMatchObject({ status: 'Paid', paidAmount: 120 })
      expect(rentAfter(withRent({ status: 'Discarded', isPaid: false, isDiscarded: true }), op({ type: 'delete', targetId: 'rent-paid' })))
        .toMatchObject({ status: 'Discarded' })
    })
  })
})

describe('computeOptimisticDashboard', () => {
  it('returns a cloned unchanged snapshot when no report-affecting operation exists', () => {
    const source = dashboard()
    const result = computeOptimisticDashboard(source, { activeOps: [], transactions: baseTransactions() })!
    expect(result).not.toBe(source)
    expect(result.stats).toEqual(source.stats)
  })

  it('replays a queued target change even when no transaction operation is pending', () => {
    const source = dashboard(recovery({
      currentBalance: 900,
      outstandingShortfall: 500,
      openingOutstanding: 500,
      openingOldestDate: '2026-08-01',
    }))
    const result = computeOptimisticDashboard(source, {
      activeOps: [op({
        entity: 'settings',
        type: 'update',
        targetId: 'settings',
        createdAt: Date.parse('2026-08-12T08:00:00.000Z'),
        payload: { targetStabilityFund: 800 },
      })],
      transactions: [],
    })!

    expect(result.setting.targetStabilityFund).toBe(800)
    expect(result.stabilityRecovery).toMatchObject({
      target: 800,
      outstandingShortfall: 0,
      isActive: false,
    })
  })

  it('projects a selected-cycle expense through totals, spending, breakdown, and insights', () => {
    const result = computeOptimisticDashboard(dashboard(), {
      activeOps: [op({ payload: { ...transaction({ id: 'new', amount: -30, category: 'food' }) } })],
      transactions: baseTransactions(),
    })!
    expect(result.stats.monthlyExpenses).toBe(50)
    expect(result.categories[0]).toMatchObject({ spent: 50, netChange: 200, remaining: 300 })
    expect(result.monthlyCategoryBreakdown).toEqual([{ category: 'Food', amount: 50 }])
    expect(result.cycleSummaryInsights?.transactionCount).toBe(2)
  })

  it('projects a marked drawdown before dispatch and keeps the same result after completion', () => {
    const drawdown = transaction({
      id: 'drawdown', amount: -50, category: 'Emergency', ledgerCategory: 'Stability',
      stabilityReloadIntent: 'Required',
    })
    const pending = computeOptimisticDashboard(dashboard(recovery()), {
      activeOps: [op({ payload: { ...drawdown } })],
      transactions: baseTransactions(),
    })!
    const completed = computeOptimisticDashboard(dashboard(recovery()), {
      activeOps: [op({ payload: { ...drawdown }, isCompleted: true })],
      transactions: baseTransactions(),
    })!

    expect(pending.stabilityRecovery).toMatchObject({
      currentBalance: 850,
      markedTotal: 550,
      outstandingShortfall: 550,
      isActive: true,
    })
    expect(completed.stabilityRecovery).toEqual(pending.stabilityRecovery)
  })

  it('drops an earlier withdrawal from what is owed once its delete is queued', () => {
    const roof = transaction({ id: 'roof', amount: -500, date: '2026-07-10', ledgerCategory: 'Stability', stabilityReloadIntent: 'Required' })
    const result = computeOptimisticDashboard(dashboard(recovery({
      target: 5000,
      openingOutstanding: 500,
      openingOldestDate: '2026-07-10',
      openingObligations: [{ transactionId: 'roof', originalAmount: 500, remainingAmount: 500, date: '2026-07-10' }],
    })), {
      activeOps: [op({ type: 'delete', targetId: 'roof', payload: { ...roof } })],
      transactions: [...baseTransactions(), roof],
    })!

    expect(result.stabilityRecovery).toMatchObject({ currentBalance: 1400, outstandingShortfall: 0, isActive: false })
  })

  it('takes a queued put-back dated in an earlier cycle off what is owed', () => {
    const result = computeOptimisticDashboard(dashboard(recovery({
      target: 5000,
      outstandingShortfall: 1000,
      openingOutstanding: 1000,
      openingOldestDate: '2026-07-10',
      openingObligations: [{ transactionId: 'roof', originalAmount: 1000, remainingAmount: 1000, date: '2026-07-10', repaymentCycles: 5 }],
    })), {
      activeOps: [op({ payload: { ...transaction({ id: 'back', amount: 300, date: '2026-07-20', category: 'Transfer', ledgerCategory: 'Transfer:Growth->Stability' }) } })],
      transactions: [],
    })!

    // It went back in July, so August still asks for its own share.
    expect(result.stabilityRecovery).toMatchObject({ currentBalance: 1200, outstandingShortfall: 700, putBackThisCycle: 0, dueThisCycle: 200 })
  })

  it('leaves a past cycle alone when a new target is queued after it ended', () => {
    const past = recovery({ currentBalance: 900, target: 1000, openingOutstanding: 500, openingOldestDate: '2026-07-01' })
    const result = computeOptimisticDashboard(dashboard(past), {
      activeOps: [op({
        entity: 'settings', type: 'update', targetId: 'settings', createdAt: Date.parse('2026-10-02T12:00:00.000Z'),
        payload: { targetStabilityFund: 800 },
      })],
      transactions: [],
    })!

    expect(result.stabilityRecovery).toMatchObject({ target: 1000, outstandingShortfall: 500, isActive: true })
  })

  it('stops reserving a bill once the payment that settles it is queued', () => {
    const source = dashboard(recovery({ essentialsCommitted: 200, growthCommitted: 70 }))
    source.activeRecurringPayments = [{
      id: 'occ', recurringPaymentId: 'rent', name: 'Rent', amount: 120,
      paidAmount: 0, remainingAmount: 120, category: 'Bills', ledgerCategory: 'Essentials',
      dueDate: '2026-08-15', isPaid: false, isDiscarded: false, status: 'Pending',
    }]
    const untouched = computeOptimisticDashboard(source, { activeOps: [], transactions: baseTransactions() })!
    expect(untouched.stabilityRecovery).toMatchObject({ essentialsCommitted: 200, growthCommitted: 70 })

    const paid = computeOptimisticDashboard(source, {
      activeOps: [op({
        entity: 'recurringOccurrence', type: 'settle', targetId: 'occ',
        payload: {
          recurringPaymentId: 'rent', occurrenceDate: '2026-08-15', status: 'Paid', paidDate: '2026-08-15',
          optimisticTransaction: transaction({ id: 'rent-row', amount: -120, date: '2026-08-15', category: 'Bills', recurringPaymentId: 'rent' }),
        },
      })],
      transactions: baseTransactions(),
    })!
    expect(paid.activeRecurringPayments[0].status).toBe('Paid')
    expect(paid.stabilityRecovery).toMatchObject({ essentialsCommitted: 80, growthCommitted: 70 })
    expect(paid.categories[0].remaining).toBe(210)
  })

  it('does not project an add dated outside the selected cycle', () => {
    const result = computeOptimisticDashboard(dashboard(), {
      activeOps: [op({ payload: { ...transaction({ id: 'new', amount: -30, date: '2026-09-01' }) } })],
      transactions: baseTransactions(),
    })!
    expect(result.stats.monthlyExpenses).toBe(20)
    expect(result.categories[0].remaining).toBe(330)
  })

  it('removes the old side when an update moves a row out of the selected cycle', () => {
    const result = computeOptimisticDashboard(dashboard(), {
      activeOps: [op({ type: 'update', targetId: 'food', payload: { date: '2026-09-01' } })],
      transactions: baseTransactions(),
    })!
    expect(result.stats.monthlyExpenses).toBe(0)
    expect(result.categories[0]).toMatchObject({ spent: 0, netChange: 250, remaining: 350 })
  })

  it('adds the new side when an update moves a row into the selected cycle', () => {
    const outside = transaction({ id: 'outside', amount: -15, date: '2026-09-01' })
    const result = computeOptimisticDashboard(dashboard(), {
      activeOps: [op({ type: 'update', targetId: 'outside', payload: { date: '2026-08-20' } })],
      transactions: [...baseTransactions(), outside],
    })!
    expect(result.stats.monthlyExpenses).toBe(35)
    expect(result.categories[0].spent).toBe(35)
  })

  it('keeps transfers and adjustments out of report cash flow in every queue state', () => {
    const operations = [
      op({ targetId: 'adjust', payload: { ...transaction({ id: 'adjust', amount: -25, category: 'ADJUSTMENT' }) } }),
      op({ id: 'op-2', targetId: 'transfer', isCompleted: true, payload: { ...transaction({ id: 'transfer', amount: 10, category: 'transfer', ledgerCategory: 'Transfer:Essentials->Growth' }) } }),
    ]
    const result = computeOptimisticDashboard(dashboard(), { activeOps: operations, transactions: baseTransactions() })!
    expect(result.stats.monthlyInflow).toBe(500)
    expect(result.stats.monthlyExpenses).toBe(20)
    expect(result.monthlyCategoryBreakdown).toEqual([{ category: 'Food', amount: 20 }])
    expect(result.categories[0].remaining).toBe(295)
    expect(result.categories[1].remaining).toBe(110)
  })

  it('projects a bulk delete and a completed-before-refresh operation identically', () => {
    const pending = op({
      type: 'bulkDelete', targetId: 'bulk',
      payload: { transactionIds: ['food'], transactions: [baseTransactions()[1]] },
    })
    const pendingResult = computeOptimisticDashboard(dashboard(), { activeOps: [pending], transactions: baseTransactions() })!
    const completedResult = computeOptimisticDashboard(dashboard(), { activeOps: [{ ...pending, isCompleted: true }], transactions: baseTransactions() })!
    expect(pendingResult.stats.monthlyExpenses).toBe(0)
    expect(completedResult).toEqual(pendingResult)
  })

  it('updates the selected and downstream Growth trend points', () => {
    const source = dashboard()
    source.trendPoints.push({ cycleKey: '2026-09', month: 'Sep', balance: 120 })
    const result = computeOptimisticDashboard(source, {
      activeOps: [op({ payload: { ...transaction({ id: 'growth', amount: 25, category: 'Deposit', ledgerCategory: 'Growth' }) } })],
      transactions: baseTransactions(),
    })!
    expect(result.trendPoints.map(point => point.balance)).toEqual([125, 145])
  })

  it('moves only the trend points at or after a backdated Growth change, across every range', () => {
    const source = dashboard()
    const series = () => [
      { cycleKey: '2026-05', month: 'May', balance: 40 },
      { cycleKey: '2026-06', month: 'Jun', balance: 60 },
      { cycleKey: '2026-07', month: 'Jul', balance: 80 },
      { cycleKey: '2026-08', month: 'Aug', balance: 100 },
    ]
    source.trendPoints = series()
    source.last6TrendPoints = series()
    source.allTimeTrendPoints = series()
    const result = computeOptimisticDashboard(source, {
      activeOps: [op({ payload: { ...transaction({ id: 'old-growth', amount: 25, category: 'Deposit', ledgerCategory: 'Growth', date: '2026-06-10' }) } })],
      transactions: baseTransactions(),
    })!
    for (const points of [result.trendPoints, result.last6TrendPoints, result.allTimeTrendPoints ?? []]) {
      expect(points.map(point => point.balance)).toEqual([40, 85, 105, 125])
    }
  })

  it('moves each bucket\'s own trend by its own queued changes', () => {
    const source = dashboard()
    const balances = { Essentials: 500, Growth: 100, Stability: 900, Rewards: 60 }
    source.trendPoints = [
      { cycleKey: '2026-07', month: 'Jul', balance: 100, balances: { ...balances } },
      { cycleKey: '2026-08', month: 'Aug', balance: 100, balances: { ...balances } },
    ]
    const result = computeOptimisticDashboard(source, {
      activeOps: [
        op({ targetId: 'food-2', payload: { ...transaction({ id: 'food-2', amount: -25, ledgerCategory: 'Essentials' }) } }),
        op({ id: 'op-2', targetId: 'to-rewards', payload: { ...transaction({ id: 'to-rewards', amount: 10, category: 'Deposit', ledgerCategory: 'Rewards', date: '2026-07-10' }) } }),
      ],
      transactions: baseTransactions(),
    })!
    expect(result.trendPoints).toEqual([
      { cycleKey: '2026-07', month: 'Jul', balance: 100, balances: { ...balances, Rewards: 70 } },
      { cycleKey: '2026-08', month: 'Aug', balance: 100, balances: { ...balances, Essentials: 475, Rewards: 70 } },
    ])
    // What the server sent is left as it was.
    expect(source.trendPoints[1].balances).toEqual(balances)
  })

  it('leaves no fraction of a cent on a trend, which would read as a balance below zero', () => {
    const source = dashboard()
    source.trendPoints = [{ cycleKey: '2026-08', month: 'Aug', balance: 0.3, balances: { Essentials: 0, Growth: 0.3, Stability: 0, Rewards: 0 } }]
    const out = (id: string, amount: number) => op({ id, targetId: id, payload: { ...transaction({ id, amount, ledgerCategory: 'Growth' }) } })
    const [point] = computeOptimisticDashboard(source, { activeOps: [out('fee', -0.1), out('fee-2', -0.2)], transactions: baseTransactions() })!.trendPoints
    expect([point.balance, point.balances!.Growth]).toEqual([0, 0])
  })

  it.each([false, true])('projects a selected-cycle recurring settlement and clears its alert (variable %s)', variable => {
    const source = dashboard()
    source.activeRecurringPayments = [{
      id: 'occ', recurringPaymentId: 'rent', name: 'Rent', amount: 50, category: 'Bills',
      ledgerCategory: 'Essentials', dueDate: '2026-08-12', isPaid: false, isDiscarded: false, status: 'Pending',
    }]
    source.pendingNotifications = [{
      id: 'occ', recurringPaymentId: 'rent', name: 'Rent', amount: 50, category: 'Bills',
      ledgerCategory: 'Essentials', billingDate: '2026-08-12', year: 2026, month: 8, cycleLabel: 'Aug',
    }]
    const result = computeOptimisticDashboard(source, {
      activeOps: [op({
        entity: 'recurringOccurrence', type: 'settle', targetId: 'occ',
        payload: {
          recurringPaymentId: 'rent', occurrenceDate: '2026-08-12', status: 'Paid',
          ...(variable ? { confirmVariable: true, amount: 35 } : {}),
          optimisticTransaction: transaction({ id: 'rent-tx', amount: variable ? -35 : -50, category: 'Bills', recurringPaymentId: 'rent' }),
        },
      })],
      transactions: baseTransactions(),
    })!
    expect(result.activeRecurringPayments[0].status).toBe('Paid')
    expect(result.pendingNotifications).toEqual([])
    if (variable) expect(result.activeRecurringPayments[0]).toMatchObject({ scheduledAmount: 35, paidAmount: 35, remainingAmount: 0 })
    expect(result.stats.monthlyExpenses).toBe(variable ? 55 : 70)
  })

  it('reports the cumulative paid amount and zero remainder when a queued payment closes a partial bill', () => {
    const source = dashboard()
    source.activeRecurringPayments = [{
      id: 'occ', recurringPaymentId: 'rent', name: 'Rent', amount: 30, scheduledAmount: 50,
      paidAmount: 20, remainingAmount: 30, category: 'Bills', ledgerCategory: 'Essentials',
      dueDate: '2026-08-12', isPaid: false, isDiscarded: false, status: 'PartiallyPaid',
    }]
    const result = computeOptimisticDashboard(source, {
      activeOps: [op({
        entity: 'recurringOccurrence', type: 'settle', targetId: 'occ',
        payload: {
          recurringPaymentId: 'rent', occurrenceDate: '2026-08-12', status: 'Paid', paidDate: '2026-08-14',
          optimisticTransaction: transaction({ id: 'rent-final', amount: -30, recurringPaymentId: 'rent' }),
        },
      })],
      transactions: baseTransactions(),
    })!

    const paidBill = { status: 'Paid', paidAmount: 50, remainingAmount: 0, amount: 50, paidDate: '2026-08-14' }
    expect(result.activeRecurringPayments[0]).toMatchObject(paidBill)

    const resultTransaction = transaction({ id: 'rent-final', amount: -30, recurringPaymentId: 'rent' })
    const refreshed = computeOptimisticDashboard(result, {
      activeOps: [op({
        entity: 'recurringOccurrence', type: 'settle', targetId: 'occ', isCompleted: true,
        payload: { recurringPaymentId: 'rent', occurrenceDate: '2026-08-12', status: 'Paid', resultTransaction },
      })],
      transactions: [...baseTransactions(), resultTransaction],
    })!
    expect(refreshed.activeRecurringPayments[0]).toMatchObject(paidBill)
  })

  it('keeps a part-paid prior-cycle alert, with the remaining amount in the server sign', () => {
    const source = dashboard()
    // The bill is from last cycle, so only its alert is visible -- no selected-cycle bill row.
    source.pendingNotifications = [{
      id: 'occ-jul', recurringPaymentId: 'rent', name: 'Rent', amount: 50, paidAmount: 0, status: 'Pending',
      category: 'Bills', ledgerCategory: 'Essentials', billingDate: '2026-07-12', year: 2026, month: 7, cycleLabel: 'Jul',
    }]
    const result = computeOptimisticDashboard(source, {
      activeOps: [op({
        entity: 'recurringOccurrence', type: 'settle', targetId: 'occ-jul',
        payload: {
          recurringPaymentId: 'rent', occurrenceDate: '2026-07-12', status: 'Paid', amount: 20,
          optimisticTransaction: transaction({ id: 'rent-part', amount: -20, category: 'Bills', recurringPaymentId: 'rent' }),
        },
      })],
      transactions: baseTransactions(),
    })!

    expect(result.pendingNotifications).toHaveLength(1)
    expect(result.pendingNotifications[0]).toMatchObject({ amount: 30, paidAmount: 20, status: 'PartiallyPaid' })
  })

  it('keeps a part-paid selected-cycle alert positive like the server sends it', () => {
    const source = dashboard()
    source.activeRecurringPayments = [{
      id: 'occ', recurringPaymentId: 'rent', name: 'Rent', amount: 50, category: 'Bills',
      ledgerCategory: 'Essentials', dueDate: '2026-08-12', isPaid: false, isDiscarded: false, status: 'Pending',
    }]
    source.pendingNotifications = [{
      id: 'occ', recurringPaymentId: 'rent', name: 'Rent', amount: 50, category: 'Bills',
      ledgerCategory: 'Essentials', billingDate: '2026-08-12', year: 2026, month: 8, cycleLabel: 'Aug',
    }]
    const result = computeOptimisticDashboard(source, {
      activeOps: [op({
        entity: 'recurringOccurrence', type: 'settle', targetId: 'occ',
        payload: {
          recurringPaymentId: 'rent', occurrenceDate: '2026-08-12', status: 'Paid', amount: 20,
          optimisticTransaction: transaction({ id: 'rent-part', amount: -20, category: 'Bills', recurringPaymentId: 'rent' }),
        },
      })],
      transactions: baseTransactions(),
    })!

    expect(result.pendingNotifications[0].amount).toBe(30)
  })

  describe('a skipped bill', () => {
    const rent = {
      id: 'occ', recurringPaymentId: 'rent', name: 'Rent', amount: 50, category: 'Bills',
      ledgerCategory: 'Essentials', billingDate: '2026-08-12', year: 2026, month: 8, cycleLabel: 'Aug',
    }
    const row = {
      id: 'occ', recurringPaymentId: 'rent', name: 'Rent', amount: 50, scheduledAmount: 50, paidAmount: 0, remainingAmount: 50,
      category: 'Bills', ledgerCategory: 'Essentials', dueDate: '2026-08-12',
    }
    const marker = transaction({
      id: 'marker', amount: 0, category: 'Bills', ledgerCategory: 'Discarded',
      recurringPaymentId: 'rent', recurringOccurrenceDate: '2026-08-12',
    })
    const skip = (overrides: Partial<QueuedOp> = {}) => op({
      id: 'skip', entity: 'recurringOccurrence', type: 'settle', targetId: 'occ', createdAt: 1,
      payload: { recurringPaymentId: 'rent', occurrenceDate: '2026-08-12', status: 'Discarded', optimisticTransaction: marker },
      ...overrides,
    })
    const undo = (overrides: Partial<QueuedOp> = {}) => op({
      id: 'undo', entity: 'transaction', type: 'delete', targetId: 'marker', createdAt: 2, isUndo: true,
      payload: { name: 'Rent', undoSnapshot: marker, restoredBill: rent }, ...overrides,
    })
    const waiting = (): DashboardData => ({
      ...dashboard(),
      activeRecurringPayments: [{ ...row, isPaid: false, isDiscarded: false, status: 'Pending' }],
      pendingNotifications: [rent],
    })
    const skipped = (): DashboardData => ({
      ...dashboard(),
      activeRecurringPayments: [{ ...row, isPaid: false, isDiscarded: true, status: 'Discarded', skipTransactionId: 'marker' }],
      skippedBills: [{ ...rent, status: 'Discarded', transactionId: 'marker' }],
    })
    const project = (source: DashboardData, activeOps: QueuedOp[], transactions = baseTransactions()) =>
      computeOptimisticDashboard(source, { activeOps, transactions })!

    it('moves to the skipped list at once, with what undoes it', () => {
      const result = project(waiting(), [skip()])
      expect(result.pendingNotifications).toEqual([])
      expect(result.skippedBills).toEqual([{ ...rent, status: 'Discarded', transactionId: 'marker' }])
      expect(result.activeRecurringPayments[0]).toMatchObject({ status: 'Discarded', skipTransactionId: 'marker' })
    })

    it('comes back to be paid as soon as the skip is undone', () => {
      const result = project(skipped(), [undo()], [...baseTransactions(), marker])
      expect(result.skippedBills).toEqual([])
      expect(result.pendingNotifications).toEqual([expect.objectContaining({ id: 'occ', amount: 50, status: 'Pending' })])
      expect(result.pendingNotifications[0]).not.toHaveProperty('transactionId')
      expect(result.activeRecurringPayments[0]).toMatchObject({ status: 'Pending', isDiscarded: false })
      expect(result.activeRecurringPayments[0].skipTransactionId).toBeUndefined()
    })

    it('follows the order things were done in, not the order the queue lists them', () => {
      // A finished change is listed after the ones still waiting, however much earlier it was made.
      const result = project(waiting(), [undo(), skip({ isCompleted: true })])
      expect(result.skippedBills).toEqual([])
      expect(result.pendingNotifications).toHaveLength(1)

      const again = project(waiting(), [skip(), undo(), skip({ id: 'again', createdAt: 3 })])
      expect(again.skippedBills).toHaveLength(1)
      expect(again.pendingNotifications).toEqual([])
    })

    it('is listed once when the refreshed figures already have the undo', () => {
      const result = project(waiting(), [undo({ isCompleted: true })])
      expect(result.pendingNotifications).toHaveLength(1)
    })

    it('stays skipped when the refreshed figures already have a second skip', () => {
      const second = { ...skipped(), activeRecurringPayments: [], skippedBills: [{ ...rent, status: 'Discarded', transactionId: 'marker-2' }] }
      const result = project(second, [skip({ isCompleted: true }), undo({ isCompleted: true })])
      expect(result.skippedBills).toHaveLength(1)
      expect(result.pendingNotifications).toEqual([])
    })

    it('is brought back from the bill itself once it is too old for the list', () => {
      const result = project({ ...skipped(), skippedBills: [] }, [undo()])
      expect(result.pendingNotifications).toHaveLength(1)
    })

    it('stays away when it has been paid since', () => {
      const paid = { ...waiting(), pendingNotifications: [], activeRecurringPayments: [{ ...row, isPaid: true, isDiscarded: false, status: 'Paid' as const }] }
      const result = project(paid, [undo({ isCompleted: true })])
      expect(result.pendingNotifications).toEqual([])
      expect(result.activeRecurringPayments[0].status).toBe('Paid')
    })

    it('leaves the list with its bill when that is paused or deleted', () => {
      const result = project(skipped(), [op({ entity: 'recurringPayment', type: 'delete', targetId: 'rent' })])
      expect(result.skippedBills).toEqual([])
    })
  })

  describe('offline account opening balance and paused bill totals', () => {
    it('projects a newly added account opening balance onto its bucket, account line, and total balance', () => {
      const base: DashboardData = {
        ...dashboard(),
        categories: dashboard().categories.map(category => category.name === 'Essentials'
          ? {
              ...category,
              accounts: [
                { id: 'bank', name: 'Bank', remaining: 330 },
                { id: 'acct-new', name: 'Cash jar', remaining: 0 },
              ],
            }
          : category),
      }
      const addAccount = op({
        id: 'op-acct-add',
        entity: 'ledgerAccount',
        type: 'add',
        targetId: 'acct-new',
        createdAt: Date.parse('2026-08-15T12:00:00.000Z'),
        payload: { id: 'acct-new', name: 'Cash jar', bucket: 'Essentials', kind: 'Cash', openingAmount: 250, remaining: 250 },
      })

      const result = computeOptimisticDashboard(base, { activeOps: [addAccount], transactions: baseTransactions() })!
      const essentials = result.categories.find(category => category.name === 'Essentials')!
      expect(essentials.remaining).toBe(580)
      expect(essentials.netChange).toBe(480)
      expect(essentials.accounts?.find(account => account.id === 'acct-new')?.remaining).toBe(250)
      expect(result.stats.totalBalance).toBe(730)
    })

    it('frees pending spending-limit and Stability commitments when a bill is paused or deleted offline', () => {
      const base: DashboardData = {
        ...dashboard(recovery({ essentialsCommitted: 150, growthCommitted: 0, rewardsCommitted: 0 })),
        activeRecurringPayments: [{
          id: 'occ-1',
          recurringPaymentId: 'rp-1',
          name: 'Gym',
          amount: 100,
          scheduledAmount: 100,
          paidAmount: 0,
          remainingAmount: 100,
          category: 'Food',
          ledgerCategory: 'Essentials',
          dueDate: '2026-08-25',
          isPaid: false,
          isDiscarded: false,
          status: 'Pending',
          isActiveSchedule: true,
        }],
        categoryLimitProgress: [{
          category: 'Food',
          limit: 200,
          spent: 20,
          remaining: 180,
          pendingCommitted: 100,
          projectedSpend: 120,
          percentUsed: 0.1,
          status: 'OnTrack',
          confidence: 'Low',
        }],
      }

      const pauseBill = op({
        id: 'op-pause',
        entity: 'recurringPayment',
        type: 'toggle',
        targetId: 'rp-1',
        payload: { active: false },
      })

      const result = computeOptimisticDashboard(base, { activeOps: [pauseBill], transactions: baseTransactions() })!
      expect(result.categoryLimitProgress?.[0].pendingCommitted).toBe(0)
      expect(result.stabilityRecovery?.essentialsCommitted).toBe(50)
    })
  })
})
