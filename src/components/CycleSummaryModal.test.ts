import { describe, expect, it } from 'vitest'
import type { DashboardData, Loan, Transaction, WishlistItem } from '../types'
import { buildCycleSummary, formatRate, formatRateChange, savingsRatePointChange } from '../lib/cycleSummary'
import { summarizeBillCycle } from '../lib/billCycleSummary'

function dashboard(overrides: Partial<DashboardData> = {}): DashboardData {
  return {
    setting: {
      targetStabilityFund: 1000,
      selectedMonth: 'Jul',
      selectedYear: 2026,
      essentialsAlloc: 0.5,
      growthAlloc: 0.2,
      stabilityAlloc: 0.1,
      rewardsAlloc: 0.2,
      cycleDay: 1,
      darkMode: false,
      hideSensitive: false,
    },
    cycleLabel: 'Jul 01 ~ Jul 31, 2026',
    categories: [
      { name: 'Essentials', allocation: 0.5, target: 500, incomeAllocated: 500, budget: 0, netChange: 375, spent: 125, remaining: 375 },
      { name: 'Growth', allocation: 0.2, target: 200, incomeAllocated: 200, budget: 0, netChange: 160, spent: 40, remaining: 160 },
      { name: 'Stability', allocation: 0.1, target: 100, incomeAllocated: 100, budget: 0, netChange: 100, spent: 0, remaining: 100 },
      { name: 'Rewards', allocation: 0.2, target: 200, incomeAllocated: 200, budget: 0, netChange: 175, spent: 25, remaining: 175 },
    ],
    stats: {
      totalBalance: 650,
      monthlyIncome: 1000,
      monthlyInflow: 1000,
      monthlyExpenses: 190,
      activeRecurringTotal: 0,
      growthPercentAchieved: 0.8,
      stabilityPercentReached: 0.1,
      pastThreeMonthsRewardsAverage: 0,
      hasRewardsHistory: false,
    },
    activeRecurringPayments: [],
    trendPoints: [],
    last3TrendPoints: [],
    last6TrendPoints: [],
    pendingNotifications: [],
    monthlyCategoryBreakdown: [{ category: 'Food', amount: 125 }, { category: 'Education', amount: 40 }],
    last3CategoryBreakdown: [],
    last6CategoryBreakdown: [],
    yearlyCategoryBreakdown: [],
    availableYears: [2026],
    ...overrides,
  }
}

function wish(overrides: Partial<WishlistItem> = {}): WishlistItem {
  return {
    id: 1,
    name: 'Headphones',
    price: 80,
    priority: 'Medium',
    isPurchased: true,
    purchasedAt: '2026-07-15T08:00:00.000Z',
    createdAt: '2026-06-01T00:00:00.000Z',
    isActive: false,
    ...overrides,
  }
}

describe('buildCycleSummary', () => {
  it('names what moved in a bucket besides its income and its spending', () => {
    const base = dashboard()
    // Allocated 100 and spent nothing, yet the fund ended 200 lower: 300 was taken out by a correction.
    const categories = base.categories.map(category => category.name === 'Stability'
      ? { ...category, netChange: -200, remaining: 700 }
      : category)
    const summary = buildCycleSummary(dashboard({ categories }), null, [], 2026, 7, 1)

    expect(summary.envelopes.map(envelope => [envelope.name, envelope.moves.map(move => move.amount)])).toEqual([
      ['Essentials', []], ['Growth', []], ['Stability', [-300]], ['Rewards', []],
    ])
  })

  it('describes savings rates and percentage-point changes without cryptic notation', () => {
    expect(formatRate(0.81)).toBe('81%')
    expect(formatRateChange(-0.8)).toBe('80 points lower')
    expect(formatRateChange(0.087)).toBe('9 points higher')
    expect(formatRateChange(0)).toBe('No change')
  })

  // The card prints whole percentages on both sides, so its arrow and colour have to come from the
  // same rounding. Taking the raw difference instead turned a 0.8pt move between two rates that
  // both print as "40%" into a green rise above the words "Was 40% last cycle".
  it('measures the savings-rate move between the printed percentages, not the raw rates', () => {
    expect(savingsRatePointChange(0.404, 0.396)).toBe(0)
    expect(savingsRatePointChange(0.406, 0.394)).toBe(2)
    expect(savingsRatePointChange(0.2, 0.4)).toBe(-20)
    expect(savingsRatePointChange(0.4, null)).toBeNull()
    expect(savingsRatePointChange(null, 0.4)).toBeNull()
  })

  it('uses true envelope outflows instead of treating net change as spending', () => {
    const summary = buildCycleSummary(dashboard(), null, [], 2026, 7, 1)

    expect(summary.envelopes.map(envelope => [envelope.name, envelope.spent])).toEqual([
      ['Essentials', 125],
      ['Growth', 40],
      ['Stability', 0],
      ['Rewards', 25],
    ])
  })

  // Spent and carry-forward alone never said what the cycle put into the bucket, so a bucket that
  // simply received less read as one that had been overspent.
  it('reports the income each envelope was actually allocated', () => {
    const summary = buildCycleSummary(dashboard(), null, [], 2026, 7, 1)

    expect(summary.envelopes.map(envelope => [envelope.name, envelope.allocated])).toEqual([
      ['Essentials', 500],
      ['Growth', 200],
      ['Stability', 100],
      ['Rewards', 200],
    ])
  })

  // The percentage bar clamps at 100%; the balance behind it must not, or a fund past its target
  // reports less money than it holds.
  it('carries the stability balance behind the funded percentage', () => {
    expect(buildCycleSummary(dashboard(), null, [], 2026, 7, 1).stabilityBalance).toBe(100)

    const overshot = dashboard({
      categories: dashboard().categories.map(category => category.name === 'Stability' ? { ...category, remaining: 1400 } : category),
      stats: { ...dashboard().stats, stabilityPercentReached: 1.4 },
    })
    const summary = buildCycleSummary(overshot, null, [], 2026, 7, 1)

    expect(summary.stabilityBalance).toBe(1400)
    expect(summary.stabilityPct).toBe(1)
  })

  it('uses the historical target for Stability and keeps unknown bill amounts absent', () => {
    const source = dashboard()
    source.stats.stabilityTargetAtCycleClose = 200
    source.activeRecurringPayments = [{
      id: 'unknown', recurringPaymentId: 'bill', name: 'Unknown bill', amount: null,
      category: 'Bills', ledgerCategory: 'Essentials', dueDate: '2026-07-15', status: 'Pending', isPaid: false, isDiscarded: false,
    }]

    const summary = buildCycleSummary(source, null, [], 2026, 7, 1)
    expect(summary.stabilityTarget).toBe(200)
    expect(summary.stabilityPct).toBe(0.5)
    expect(summary.outstandingCount).toBe(1)
    expect(summary.outstandingTotal).toBeNull()
    expect(summary.unknownOutstandingCount).toBe(1)
  })

  it('keeps the account-level closing balances behind each ledger bucket', () => {
    const data = dashboard({
      categories: dashboard().categories.map(category => category.name === 'Essentials'
        ? {
            ...category,
            accounts: [
              { id: 'cash', name: 'Cash', kind: 'Cash', remaining: 75 },
              { id: 'bank', name: 'Main bank', kind: 'Bank', remaining: 300 },
            ],
          }
        : category),
    })

    const essentials = buildCycleSummary(data, null, [], 2026, 7, 1).envelopes[0]

    expect(essentials.accounts.map(account => [account.name, account.remaining])).toEqual([
      ['Main bank', 300],
      ['Cash', 75],
    ])
  })

  it('includes partial and payoff bill states in the cycle totals', () => {
    const summary = buildCycleSummary(dashboard({
      activeRecurringPayments: [
        { id: 'paid', recurringPaymentId: 'paid', name: 'Paid', amount: 100, paidAmount: 100, remainingAmount: 0, category: 'Bills', ledgerCategory: 'Essentials', dueDate: '2026-07-05', isPaid: true, isDiscarded: false, status: 'Paid' },
        { id: 'part', recurringPaymentId: 'part', name: 'Part', amount: 120, paidAmount: 40, remainingAmount: 80, category: 'Bills', ledgerCategory: 'Essentials', dueDate: '2026-07-10', isPaid: false, isDiscarded: false, status: 'PartiallyPaid' },
        { id: 'open', recurringPaymentId: 'open', name: 'Open', amount: 60, paidAmount: 0, remainingAmount: 60, category: 'Bills', ledgerCategory: 'Essentials', dueDate: '2026-07-15', isPaid: false, isDiscarded: false, status: 'Pending' },
        { id: 'settled', recurringPaymentId: 'settled', name: 'Settled loan', amount: 200, paidAmount: 0, remainingAmount: 0, category: 'Loan', ledgerCategory: 'Essentials', dueDate: '2026-07-20', isPaid: true, isDiscarded: false, status: 'SettledByLoanPayoff' },
      ],
    }), null, [], 2026, 7, 1)

    expect(summary.paidTotal).toBe(140)
    expect(summary.partPaidCount).toBe(1)
    expect(summary.paidOffBillsCount).toBe(1)
    expect(summary.outstandingCount).toBe(2)
    expect(summary.outstandingTotal).toBe(140)
  })

  it('summarizes loan payments, advance repayments, and a payoff from linked ledger rows', () => {
    const loan = {
      id: 'loan-1',
      name: 'Car loan',
      recurringPaymentId: 'car-bill',
      snapshot: {
        payments: [{ transactionId: 'advance', balanceAfter: 0 }],
      },
    } as Loan
    const transactions = [
      { id: 'regular', date: '2026-07-05', description: 'Car loan', category: 'Loan', ledgerCategory: 'Essentials', amount: -100, recurringPaymentId: 'car-bill', recurringOccurrenceDate: '2026-07-05' },
      { id: 'advance', date: '2026-07-10', description: 'Car loan advance', category: 'Loan', ledgerCategory: 'Essentials', amount: -200, recurringPaymentId: 'car-bill', recurringOccurrenceDate: '2026-08-05' },
      { id: 'other-bill', date: '2026-07-12', description: 'Phone', category: 'Bills', ledgerCategory: 'Essentials', amount: -50, recurringPaymentId: 'phone-bill', recurringOccurrenceDate: '2026-07-12' },
    ] as Transaction[]

    const summary = buildCycleSummary(dashboard(), null, [], 2026, 7, 1, transactions, [loan])

    expect(summary.loanPaymentTotal).toBe(300)
    expect(summary.loanPaymentCount).toBe(2)
    expect(summary.loanPaidAheadCount).toBe(1)
    expect(summary.loanPaidAheadTotal).toBe(200)
    expect(summary.loansPaidOffCount).toBe(1)
    expect(summary.loanActivity[0]).toMatchObject({ name: 'Car loan', total: 300, paidAheadCount: 1, paidOffThisCycle: true })
  })

  it('recognizes a lender-confirmed payoff even when the payment alone leaves a replay balance', () => {
    const loan = {
      id: 'loan-1',
      name: 'Car loan',
      recurringPaymentId: 'car-bill',
      settlementTransactionId: 'payoff',
      snapshot: { payments: [{ transactionId: 'payoff', balanceAfter: 40 }] },
    } as Loan
    const transactions = [
      { id: 'payoff', date: '2026-07-05', description: 'Car loan settlement', category: 'Loan', ledgerCategory: 'Essentials', amount: -960, recurringPaymentId: 'car-bill', recurringOccurrenceDate: '2026-07-10' },
    ] as Transaction[]

    const summary = buildCycleSummary(dashboard(), null, [], 2026, 7, 1, transactions, [loan])

    expect(summary.loansPaidOffCount).toBe(1)
  })

  it('shows up to eight categories in Where it went', () => {
    const monthlyCategoryBreakdown = Array.from({ length: 10 }, (_, index) => ({
      category: `Category ${index + 1}`,
      amount: index + 1,
    }))

    const summary = buildCycleSummary(dashboard({ monthlyCategoryBreakdown }), null, [], 2026, 7, 1)

    expect(summary.topCategories).toHaveLength(8)
    expect(summary.topCategories.map(category => category.amount)).toEqual([10, 9, 8, 7, 6, 5, 4, 3])
    // The two the chart cannot fit used to vanish, leaving a breakdown that did not add up to the
    // spending reported above it.
    expect(summary.otherCategoriesCount).toBe(2)
    expect(summary.otherCategoriesTotal).toBe(3)
  })

  it('leaves no remainder to report when every category fits in the chart', () => {
    const summary = buildCycleSummary(dashboard(), null, [], 2026, 7, 1)

    expect(summary.otherCategoriesCount).toBe(0)
    expect(summary.otherCategoriesTotal).toBe(0)
  })

  it('includes only wishlist items purchased inside the summarized cycle', () => {
    const summary = buildCycleSummary(
      dashboard(),
      null,
      [wish(), wish({ id: 2, name: 'Old item', purchasedAt: '2026-06-30T08:00:00.000Z' })],
      2026,
      7,
      1,
    )

    expect(summary.purchasedThisCycle.map(item => item.name)).toEqual(['Headphones'])
    expect(summary.purchasedTotal).toBe(80)
  })

  it('uses the linked ledger snapshot for wishlist date and amount', () => {
    const item = wish({ price: 120, purchasedAt: '2026-08-01T08:00:00.000Z', purchaseTransactionId: 'wish-tx' })
    const linked = {
      id: 'wish-tx', date: '2026-07-20', amount: -80, wishlistItemId: item.id,
      description: 'Purchased: Headphones', category: 'Other', ledgerCategory: 'Rewards',
    } as Transaction

    const summary = buildCycleSummary(dashboard(), null, [item], 2026, 7, 1, [linked])

    expect(summary.purchasedThisCycle).toHaveLength(1)
    expect(summary.purchasedTotal).toBe(80)
  })

  it('bases savings rate on actual income and leaves it unavailable without income', () => {
    const withRefund = dashboard({
      stats: { ...dashboard().stats, monthlyIncome: 1000, monthlyInflow: 1200, monthlyExpenses: 190 },
    })
    const noIncome = dashboard({
      stats: { ...dashboard().stats, monthlyIncome: 0, monthlyInflow: 200, monthlyExpenses: 50 },
    })

    expect(buildCycleSummary(withRefund, null, [], 2026, 7, 1).savingsRate).toBeCloseTo(.81)
    expect(buildCycleSummary(noIncome, null, [], 2026, 7, 1).savingsRate).toBeNull()
  })

  it('derives previous-cycle spending, savings, category, and growth comparisons', () => {
    // Growth closed the last cycle at 120 and moved 40 since. The fund's own change says that, so the
    // comparison does not need the whole previous dashboard for it.
    const current = dashboard({
      categories: dashboard().categories.map(category => category.name === 'Growth'
        ? { ...category, budget: 120, incomeAllocated: 80, netChange: 40, remaining: 160 } : category),
    })
    const previous = dashboard({
      categories: dashboard().categories.map(category => category.name === 'Growth' ? { ...category, netChange: 90, remaining: 120 } : category),
      stats: { ...dashboard().stats, monthlyInflow: 900, monthlyIncome: 900, monthlyExpenses: 250 },
      monthlyCategoryBreakdown: [{ category: 'Food', amount: 200 }, { category: 'Education', amount: 20 }],
    })
    const summary = buildCycleSummary(current, previous, [], 2026, 7, 1)

    expect(summary.spendingDelta).toBe(-60)
    expect(summary.savingsRate).toBeCloseTo(0.81)
    expect(summary.previousSavingsRate).toBeCloseTo(650 / 900)
    expect(summary.biggestCategoryShift).toEqual({ category: 'Food', delta: -75 })
    expect(summary.growthDelta).toBe(40)
    // The Growth card shows the movement; its detail line names the balance that movement ended
    // at, so the two figures have to travel together.
    expect(summary.growthEnding).toBe(160)
    expect(summary.growthPreviousDelta).toBe(90)
  })

  it('recognizes a truly empty cycle instead of presenting zero as a positive result', () => {
    const empty = dashboard({
      stats: { ...dashboard().stats, monthlyIncome: 0, monthlyInflow: 0, monthlyExpenses: 0 },
      monthlyCategoryBreakdown: [],
      activeRecurringPayments: [],
    })

    expect(buildCycleSummary(empty, null, [], 2026, 7, 1).hasActivity).toBe(false)
  })

  it('includes tracked category guides ordered by the ones needing attention', () => {
    const summary = buildCycleSummary(dashboard({
      categoryLimitProgress: [
        { category: 'Food', limit: 400, spent: 320, remaining: 80, pendingCommitted: 0, projectedSpend: 320, percentUsed: 0.8, status: 'OnTrack' },
        { category: 'Transport', limit: 200, spent: 230, remaining: -30, pendingCommitted: 0, projectedSpend: 230, percentUsed: 1.15, status: 'Exceeded' },
      ],
    }), null, [], 2026, 7, 1)

    expect(summary.categoryLimits.map(item => item.category)).toEqual(['Transport', 'Food'])
    expect(summary.categoryLimitsMet).toBe(1)
  })

  const bill = (id: string, overrides: Record<string, unknown> = {}) => ({
    id, recurringPaymentId: id, name: id, amount: 100, paidAmount: 0, remainingAmount: 100, category: 'Bills',
    ledgerCategory: 'Essentials', dueDate: '2026-07-15', isPaid: false, isDiscarded: false, status: 'Pending' as const, ...overrides,
  })
  const entry = (id: string, amount: number, overrides: Partial<Transaction> = {}): Transaction => ({
    id, date: '2026-07-10', description: id, category: 'Food', ledgerCategory: 'Essentials', amount, ...overrides,
  })

  it('counts bills as the Bills page does: paused ones wait, unknown ones are not called paid', () => {
    const activeRecurringPayments = [
      bill('open'),
      bill('paused', { isActiveSchedule: false }),
      bill('skipped', { status: 'Discarded', isDiscarded: true }),
      bill('paid', { status: 'Paid', isPaid: true, paidAmount: 100, remainingAmount: 0 }),
      bill('old', { status: 'Paid', isPaid: true, paidAmount: 40, remainingAmount: 0, amount: null, reconstructed: true }),
    ]
    const summary = buildCycleSummary(dashboard({ activeRecurringPayments }), null, [], 2026, 7, 1)
    const shared = summarizeBillCycle(activeRecurringPayments)

    expect(summary).toMatchObject({
      billsCount: 3, outstandingCount: 1, outstandingTotal: 100, pausedCount: 1, discardedCount: 1,
      paidBillsCount: 1, unknownBillsCount: 1, paidTotal: 140,
    })
    expect([shared.billCount, shared.unpaidCount, shared.leftToPay, shared.paidCount, shared.unknownCount])
      .toEqual([summary.billsCount, summary.outstandingCount, summary.outstandingTotal, summary.paidBillsCount, summary.unknownBillsCount])
  })

  it('finds no activity in a cycle whose only bill was skipped or paused', () => {
    const quiet = (activeRecurringPayments: ReturnType<typeof bill>[]) => buildCycleSummary(dashboard({
      stats: { ...dashboard().stats, monthlyIncome: 0, monthlyInflow: 0, monthlyExpenses: 0 },
      monthlyCategoryBreakdown: [], activeRecurringPayments,
    }), null, [], 2026, 7, 1).hasActivity

    expect(quiet([bill('skipped', { status: 'Discarded', isDiscarded: true }), bill('paused', { isActiveSchedule: false })])).toBe(false)
    expect(quiet([bill('open')])).toBe(true)
  })

  it('calls a loan payment ahead only when it covers a later cycle', () => {
    const loan = (overrides: Partial<Loan> = {}) => ({
      id: 'loan', name: 'Car loan', recurringPaymentId: 'car', snapshot: { payments: [] }, ...overrides,
    }) as unknown as Loan
    const payment = (id: string, due: string) =>
      entry(id, -100, { date: '2026-07-18', recurringPaymentId: 'car', recurringOccurrenceDate: due })
    const summarize = (rows: Transaction[], source = loan()) => buildCycleSummary(dashboard(), null, [], 2026, 7, 1, rows, [source])

    // Two days early is on time; the next cycle's instalment is ahead.
    expect(summarize([payment('early', '2026-07-20')]).loanPaidAheadCount).toBe(0)
    expect(summarize([payment('next', '2026-08-20')]).loanPaidAheadCount).toBe(1)
    const payoff = summarize([payment('payoff', '2026-08-20')], loan({ settlementTransactionId: 'payoff' }))
    expect([payoff.loanPaidAheadCount, payoff.loansPaidOffCount]).toEqual([0, 1])
  })

  it('lists a reward only in the cycle its ledger entry sits in', () => {
    const item = wish({ purchaseTransactionId: 'wish-tx' })
    const moved = entry('wish-tx', -80, { date: '2026-08-04', ledgerCategory: 'Rewards', wishlistItemId: 1 })

    // Claimed in July, entry moved to August: July no longer finds it among its entries.
    expect(buildCycleSummary(dashboard(), null, [item], 2026, 7, 1, []).purchasedThisCycle).toHaveLength(0)
    expect(buildCycleSummary(dashboard(), null, [item], 2026, 8, 1, [moved]).purchasedThisCycle).toHaveLength(1)
  })

  it('says what left the Stability fund, what went back and what is still owed', () => {
    const data = dashboard({
      categories: dashboard().categories.map(category => category.name === 'Stability'
        ? { ...category, netChange: -2200, spent: 2000, remaining: 3000 } : category),
      stabilityRecovery: {
        putBackThisCycle: 300, outstandingShortfall: 2000, paymentNextCycle: 667, isDeferred: true, clearedAtTargetThisCycle: 0,
      } as DashboardData['stabilityRecovery'],
    })
    const summary = buildCycleSummary(data, null, [], 2026, 7, 1, [
      entry('hospital', -2000, { ledgerCategory: 'Stability', category: 'Health' }),
      entry('card', 600, { ledgerCategory: 'Transfer:Stability->Essentials', category: 'Transfer' }),
      entry('back', 300, { ledgerCategory: 'Transfer:Rewards->Stability', category: 'Transfer' }),
    ])

    expect(summary.stability).toMatchObject({
      spent: 2000, movedOut: 600, putBack: 300, owed: 2000, nextPayment: 667, isDeferred: true, hasDetail: true,
    })
    const fund = summary.envelopes.find(envelope => envelope.name === 'Stability')!
    expect(fund.carriedOver).toBe(5200)
    expect(fund.moves.map(move => [move.kind, move.amount])).toEqual([['moved-in', 300], ['moved-out', -600]])
  })

  it('calls a bucket overspent for what this cycle did, not for a card still being paid down', () => {
    const essentials = (netChange: number) => buildCycleSummary(dashboard({
      categories: dashboard().categories.map(category => category.name === 'Essentials'
        ? { ...category, spent: 0, incomeAllocated: 0, netChange, remaining: -500 } : category),
    }), null, [], 2026, 7, 1).envelopes[0]

    expect(essentials(200)).toMatchObject({ overspent: false, remaining: -500, carriedOver: -700 })
    expect(essentials(-500)).toMatchObject({ overspent: true, carriedOver: 0 })
  })

  it('drops archived accounts that hold nothing and keeps the ones that still do', () => {
    const accounts = [
      { id: 'old', name: 'Closed', remaining: 0, isArchived: true },
      { id: 'kept', name: 'Archived with money', remaining: 20, isArchived: true },
      { id: 'empty', name: 'Open and empty', remaining: 0, isArchived: false },
    ]
    const summary = buildCycleSummary(dashboard({
      categories: dashboard().categories.map(category => category.name === 'Essentials' ? { ...category, accounts } : category),
    }), null, [], 2026, 7, 1)
    expect(summary.envelopes[0].accounts.map(account => account.id)).toEqual(['kept', 'empty'])
  })

  it('treats rounding dust as nothing, for the net, the deltas and the guides', () => {
    const stats = { ...dashboard().stats, monthlyInflow: 0.3, monthlyExpenses: 0.1 + 0.2 }
    const previous = dashboard({ stats: { ...stats, monthlyExpenses: 0.3 } })
    const summary = buildCycleSummary(dashboard({
      stats,
      categories: dashboard().categories.map(category => ({ ...category, netChange: 1e-13 })),
      categoryLimitProgress: [
        { category: 'Food', limit: 100, spent: 100.001, remaining: -0.001, pendingCommitted: 0, projectedSpend: 100.001, percentUsed: 1.00001, status: 'LimitReached' },
      ],
    }), previous, [], 2026, 7, 1)

    expect([summary.net, summary.spendingDelta, summary.growthDelta]).toEqual([0, 0, 0])
    // The header and the row read the same flag, so they cannot disagree.
    expect(summary.categoryLimits[0]).toMatchObject({ exceeded: false, reached: true })
    expect(summary.categoryLimitsMet).toBe(1)
  })

  it('splits what was spent by where it came from, without counting an expense twice', () => {
    const summary = buildCycleSummary(dashboard({
      cycleSummaryInsights: {
        cycleLengthDays: 31, noSpendDays: 20, transactionCount: 4, committedSpend: 50, discretionarySpend: 700,
        velocityFirstHalf: 750, velocitySecondHalf: 0,
      },
    }), null, [], 2026, 7, 1, [
      entry('bill', -50, { recurringPaymentId: 'bill', ledgerCategory: 'Stability' }),
      entry('trip', -400, { savingsGoalId: 3, description: 'Completed commitment: Trip' }),
      entry('hospital', -200, { ledgerCategory: 'Stability' }),
      entry('food', -100),
      entry('goal-interest-v2-3-a', 5, { category: 'Adjustment', ledgerCategory: 'Rewards' }),
    ])

    expect(summary.spendingSources).toEqual([
      { label: 'Linked to bills', amount: 50 },
      { label: 'Completed commitments', amount: 400 },
      { label: 'From the Stability fund', amount: 200 },
      { label: 'Other expenses', amount: 100 },
    ])
    expect(summary.completedCommitments).toEqual([{ id: 'trip', name: 'Trip', amount: 400 }])
    expect(summary.commitmentInterest).toBe(5)
    // An odd number of days gives the first half the extra one.
    expect(summary.spendingHalves.map(half => [half.from, half.to, half.days]))
      .toEqual([['2026-07-01', '2026-07-16', 16], ['2026-07-17', '2026-07-31', 15]])
  })

  it('orders equal categories and equal shifts by name', () => {
    const monthlyCategoryBreakdown = [{ category: 'Travel', amount: 50 }, { category: 'Books', amount: 50 }]
    const summary = buildCycleSummary(dashboard({ monthlyCategoryBreakdown }), dashboard({ monthlyCategoryBreakdown: [] }), [], 2026, 7, 1)
    expect(summary.topCategories.map(category => category.category)).toEqual(['Books', 'Travel'])
    expect(summary.biggestCategoryShift?.category).toBe('Books')
    expect(summary.categoriesTotal).toBe(100)
  })
})

describe('changeTone', () => {
  it('calls a fall a fall even when the level left behind is still healthy', async () => {
    const { changeTone } = await import('../lib/cycleSummaryTone')
    expect(changeTone(-20, true)).toBe('warn')
  })

  it('reads a rise as good where higher is better, and bad where it is not', async () => {
    const { changeTone } = await import('../lib/cycleSummaryTone')
    expect(changeTone(5, true)).toBe('good')
    expect(changeTone(5, false)).toBe('warn')
    expect(changeTone(-5, false)).toBe('good')
  })

  it('reaches no verdict on no change, or on nothing to compare against', async () => {
    const { changeTone } = await import('../lib/cycleSummaryTone')
    expect(changeTone(0, true)).toBe('neutral')
    expect(changeTone(0, false)).toBe('neutral')
    expect(changeTone(null, true)).toBe('neutral')
  })
})
