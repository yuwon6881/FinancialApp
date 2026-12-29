import type { DashboardData, Loan, Transaction, WishlistItem } from '../types'
import { formatDateForApi, getCycleRangeDates } from './cycle'
import { calendarBillStatus } from './cycleCalendar'
import { financialDate } from './financialDate'
import { isReportableOutflow } from './transactionReportSemantics'
import { CATEGORY_LIMIT_STATUS_RANK } from './categoryLimitProjection'

const ENVELOPES = ['Essentials', 'Growth', 'Stability', 'Rewards'] as const
const EPSILON = 0.005

export function formatRate(value: number): string {
  return `${Math.round(value * 100)}%`
}

export function formatRateChange(value: number): string {
  const points = Math.round(Math.abs(value) * 100)
  if (points === 0) return 'No change'
  return `${points} ${points === 1 ? 'point' : 'points'} ${value > 0 ? 'higher' : 'lower'}`
}

/**
 * The savings-rate card's change, in whole percentage points -- the unit the card prints.
 *
 * Measured between the two *printed* percentages rather than between the raw rates: rounding the
 * raw difference let 39.6% -> 40.4% round to a one-point rise, so the card drew a green up arrow
 * on "40%" directly above the words "Was 40% last cycle". `null` means there is no previous rate
 * to have moved from, which is not the same as a change of zero.
 */
export function savingsRatePointChange(rate: number | null, previousRate: number | null): number | null {
  if (rate === null || previousRate === null) return null
  return Math.round(rate * 100) - Math.round(previousRate * 100)
}

export function buildCycleSummary(
  data: DashboardData,
  previousData: DashboardData | null,
  wishlist: WishlistItem[],
  year: number,
  monthIndex: number,
  cycleDay: number,
  transactions?: Transaction[],
  loans: Loan[] = [],
) {
  const income = data.stats.monthlyIncome
  const inflow = data.stats.monthlyInflow
  const expenses = data.stats.monthlyExpenses
  const net = inflow - expenses
  const envelopes = ENVELOPES.map(name => {
    const category = data.categories.find(item => item.name === name)
    const moves = category?.incomeAllocated == null || category.spent == null
      ? 0
      : category.netChange - category.incomeAllocated + category.spent
    return {
      name,
      // Transfers between buckets, balance corrections and refunds: what the income and the
      // spending leave unexplained, so a bucket that was drawn down says so.
      moves: Math.abs(moves) >= EPSILON ? moves : 0,
      // What this cycle's income actually put into the bucket. Without it the card stated an
      // outflow and a closing balance but never what came in, so a bucket that ended lower read
      // as overspending even when it had simply been allocated less.
      allocated: category?.incomeAllocated ?? 0,
      spent: category?.spent ?? Math.max(0, -(category?.netChange ?? 0)),
      remaining: category?.remaining ?? 0,
      overspent: (category?.remaining ?? 0) < -EPSILON,
      accounts: [...(category?.accounts ?? [])]
        .sort((left, right) => Math.abs(right.remaining) - Math.abs(left.remaining) || left.name.localeCompare(right.name)),
    }
  })

  const rankedCategories = [...(data.monthlyCategoryBreakdown || [])]
    .filter(category => category.amount > 0)
    .sort((a, b) => b.amount - a.amount)
  const topCategories = rankedCategories.slice(0, 8)
  const topMax = topCategories.reduce((max, category) => Math.max(max, category.amount), 0)
  // "Where it went" charts the top eight. The rest used to disappear without a trace, so a cycle
  // spread over more categories showed a breakdown that did not add up to the spending the
  // header above it reported.
  const otherCategories = rankedCategories.slice(8)
  const bills = data.activeRecurringPayments || []
  const paidBills = bills.filter(bill => calendarBillStatus(bill) === 'Paid')
  const partPaidBills = bills.filter(bill => calendarBillStatus(bill) === 'PartiallyPaid')
  const paidOffBills = bills.filter(bill => calendarBillStatus(bill) === 'SettledByLoanPayoff')
  const pendingBills = bills.filter(bill => calendarBillStatus(bill) === 'Pending')
  const discardedBills = bills.filter(bill => calendarBillStatus(bill) === 'Discarded')
  const openBills = [...pendingBills, ...partPaidBills]
  const knownRemainingAmounts = openBills.flatMap(bill => {
    const remaining = bill.remainingAmount ?? bill.amount
    return remaining == null ? [] : [Math.abs(remaining)]
  })
  const { start, end } = getCycleRangeDates(year, monthIndex, cycleDay)
  const startKey = formatDateForApi(start)
  const endKey = formatDateForApi(end)
  const cycleTransactions = (transactions ?? []).filter(transaction => {
    const date = transaction.date.slice(0, 10)
    return !transaction.isPendingDelete && date >= startKey && date <= endKey
  })
  const purchasedThisCycle = wishlist.flatMap(item => {
    if (!item.isPurchased) return []
    const linkedTx = transactions?.find(transaction => !transaction.isPendingDelete && (
      transaction.wishlistItemId === item.id ||
      (item.purchaseTransactionId && String(transaction.id) === String(item.purchaseTransactionId))
    ))
    const purchasedAt = item.purchasedAt ? new Date(item.purchasedAt) : null
    const purchaseDateKey = linkedTx?.date.slice(0, 10) ??
      (item.purchasedAt?.length === 10 ? item.purchasedAt
        : purchasedAt && Number.isFinite(purchasedAt.getTime()) ? financialDate(purchasedAt) : '')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(purchaseDateKey) || purchaseDateKey < startKey || purchaseDateKey > endKey) return []
    return [{ ...item, price: linkedTx ? Math.abs(linkedTx.amount) : item.price }]
  })

  const loansByPaymentId = new Map(
    loans
      .filter(loan => !loan.isPendingDelete)
      .map(loan => [loan.recurringPaymentId, loan] as const),
  )
  const loanActivityById = new Map<string, {
    id: string
    name: string
    total: number
    paymentCount: number
    paidAheadCount: number
    paidAheadTotal: number
    paidOffThisCycle: boolean
  }>()
  for (const transaction of cycleTransactions) {
    if (!transaction.recurringPaymentId || !isReportableOutflow(transaction)) continue
    const loan = loansByPaymentId.get(transaction.recurringPaymentId)
    if (!loan) continue
    const amount = Math.abs(transaction.amount)
    const postedDate = transaction.date.slice(0, 10)
    const occurrenceDate = transaction.recurringOccurrenceDate?.slice(0, 10)
    const paidAhead = Boolean(occurrenceDate && postedDate && occurrenceDate > postedDate)
    const matchingReplay = loan.snapshot.payments.find(payment => String(payment.transactionId) === String(transaction.id))
    const current = loanActivityById.get(loan.id) ?? {
      id: loan.id,
      name: loan.name,
      total: 0,
      paymentCount: 0,
      paidAheadCount: 0,
      paidAheadTotal: 0,
      paidOffThisCycle: false,
    }
    current.total += amount
    current.paymentCount += 1
    if (paidAhead) {
      current.paidAheadCount += 1
      current.paidAheadTotal += amount
    }
    current.paidOffThisCycle ||= loan.settlementTransactionId === String(transaction.id)
      || (matchingReplay != null && matchingReplay.balanceAfter <= EPSILON)
    loanActivityById.set(loan.id, current)
  }
  const loanActivity = [...loanActivityById.values()]
    .sort((left, right) => right.total - left.total || left.name.localeCompare(right.name))

  const previousExpenses = previousData?.stats.monthlyExpenses ?? null
  const previousInflow = previousData?.stats.monthlyInflow ?? null
  const previousIncome = previousData?.stats.monthlyIncome ?? null
  const savingsRate = income > EPSILON ? (income - expenses) / income : null
  const previousSavingsRate = previousIncome !== null && previousIncome > EPSILON && previousExpenses !== null
    ? (previousIncome - previousExpenses) / previousIncome
    : null
  const spendingDelta = previousExpenses === null ? null : expenses - previousExpenses

  const toBreakdownMap = (items: typeof data.monthlyCategoryBreakdown) => {
    const result = new Map<string, { label: string; amount: number }>()
    for (const item of items || []) {
      const key = item.category.trim().toLocaleLowerCase()
      const existing = result.get(key)
      result.set(key, { label: existing?.label || item.category.trim(), amount: (existing?.amount || 0) + item.amount })
    }
    return result
  }
  const previousBreakdown = toBreakdownMap(previousData?.monthlyCategoryBreakdown || [])
  const currentBreakdown = toBreakdownMap(data.monthlyCategoryBreakdown || [])
  const categoryNames = new Set([...currentBreakdown.keys(), ...previousBreakdown.keys()])
  const biggestCategoryShift = [...categoryNames]
    .map(category => ({
      category: currentBreakdown.get(category)?.label || previousBreakdown.get(category)?.label || category,
      delta: (currentBreakdown.get(category)?.amount || 0) - (previousBreakdown.get(category)?.amount || 0),
    }))
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0] || null

  const growthNow = data.categories.find(category => category.name === 'Growth')?.remaining ?? null
  const growthBefore = previousData?.categories.find(category => category.name === 'Growth')?.remaining ?? null
  const growthDelta = growthNow === null || growthBefore === null ? null : growthNow - growthBefore
  const hasActivity = inflow > EPSILON || expenses > EPSILON || bills.length > 0 || purchasedThisCycle.length > 0 ||
    cycleTransactions.some(transaction => Math.abs(transaction.amount) > EPSILON)
  const previousHasActivity = previousData != null && (
    (previousInflow ?? 0) > EPSILON || (previousExpenses ?? 0) > EPSILON ||
    (previousData.monthlyCategoryBreakdown || []).length > 0
  )

  const insights = data.cycleSummaryInsights
  const categoryLimits = [...(data.categoryLimitProgress || [])]
    .sort((a, b) => {
      const rank = CATEGORY_LIMIT_STATUS_RANK
      return rank[a.status] - rank[b.status] || b.percentUsed - a.percentUsed
    })

  const stabilityBalance = data.categories.find(category => category.name === 'Stability')?.remaining ?? 0
  const stabilityTarget = data.stats.stabilityTargetAtCycleClose ?? data.setting.targetStabilityFund

  return {
    income,
    inflow,
    expenses,
    net,
    positive: net >= 0,
    hasActivity,
    previousHasActivity,
    savingsRate,
    previousSavingsRate,
    spendingDelta,
    biggestCategoryShift: biggestCategoryShift && Math.abs(biggestCategoryShift.delta) > EPSILON
      ? biggestCategoryShift
      : null,
    growthDelta,
    growthEnding: growthNow,
    envelopes,
    stabilityPct: stabilityTarget > 0 ? Math.max(0, Math.min(1, stabilityBalance / stabilityTarget)) : 0,
    stabilityTarget,
    stabilityBalance,
    topCategories,
    topMax,
    otherCategoriesCount: otherCategories.length,
    otherCategoriesTotal: otherCategories.reduce((sum, category) => sum + category.amount, 0),
    paidBillsCount: paidBills.length,
    paidTotal: [...paidBills, ...partPaidBills, ...paidOffBills].reduce(
      (sum, bill) => sum + Math.abs(bill.paidAmount ?? (calendarBillStatus(bill) === 'Paid' ? bill.amount ?? 0 : 0)),
      0,
    ),
    partPaidCount: partPaidBills.length,
    paidOffBillsCount: paidOffBills.length,
    clearedBillsCount: paidBills.length + paidOffBills.length,
    outstandingCount: openBills.length,
    unknownOutstandingCount: openBills.length - knownRemainingAmounts.length,
    outstandingTotal: knownRemainingAmounts.length > 0
      ? knownRemainingAmounts.reduce((sum, amount) => sum + amount, 0)
      : null,
    discardedCount: discardedBills.length,
    billsCount: bills.length,
    loanActivity,
    loanPaymentCount: loanActivity.reduce((sum, loan) => sum + loan.paymentCount, 0),
    loanPaymentTotal: loanActivity.reduce((sum, loan) => sum + loan.total, 0),
    loanPaidAheadCount: loanActivity.reduce((sum, loan) => sum + loan.paidAheadCount, 0),
    loanPaidAheadTotal: loanActivity.reduce((sum, loan) => sum + loan.paidAheadTotal, 0),
    loansPaidOffCount: loanActivity.filter(loan => loan.paidOffThisCycle).length,
    purchasedThisCycle,
    purchasedTotal: purchasedThisCycle.reduce((sum, item) => sum + item.price, 0),
    cycleLabel: data.cycleLabel,
    // Backend insights
    largestTxn: insights?.largestExpenseAmount != null
      ? { description: insights.largestExpenseDescription || 'Unnamed expense', amount: insights.largestExpenseAmount }
      : null,
    biggestDay: insights?.biggestDayDate && insights.biggestDayTotal != null
      ? { date: insights.biggestDayDate, total: insights.biggestDayTotal }
      : null,
    avgDailySpend: insights?.avgDailySpend ?? null,
    velocityFirstHalf: insights?.velocityFirstHalf ?? null,
    velocitySecondHalf: insights?.velocitySecondHalf ?? null,
    cycleLengthDays: insights?.cycleLengthDays ?? 1,
    noSpendDays: insights?.noSpendDays ?? 0,
    transactionCount: insights?.transactionCount ?? 0,
    committedSpend: insights?.committedSpend ?? 0,
    discretionarySpend: insights?.discretionarySpend ?? 0,
    categoryLimits,
    categoryLimitsMet: categoryLimits.filter(limit => limit.spent <= limit.limit + EPSILON).length,
  }
}
