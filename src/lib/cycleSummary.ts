import type { CycleComparison, DashboardData, Loan, Transaction, WishlistItem } from '../types'
import { splitBucketMoves } from './bucketMoves'
import { CATEGORY_LIMIT_STATUS_RANK } from './categoryLimitProjection'
import { formatDateForApi, getCycleRangeDates } from './cycle'
import { summarizeBills, summarizeCommitments, summarizeLoans, summarizeRewards, summarizeStability } from './cycleSummaryActivity'
import { isReportableOutflow } from './transactionReportSemantics'

const ENVELOPES = ['Essentials', 'Growth', 'Stability', 'Rewards'] as const
const EPSILON = 0.005

/** Less than half a cent is rounding left over from adding up, not money. */
const settle = (value: number) => Math.abs(value) < EPSILON ? 0 : value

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

/**
 * The two halves with their dates. An odd number of days gives the first half the extra one, as the
 * server and Ask AI split it.
 */
function cycleHalves(start: Date, end: Date) {
  // Whole calendar days: the range ends late on its last day, and a clock change moves the hours.
  const dayNumber = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000
  const days = dayNumber(end) - dayNumber(start) + 1
  const firstDays = Math.ceil(days / 2)
  const dayAt = (offset: number) => formatDateForApi(new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset))
  return {
    first: { from: dayAt(0), to: dayAt(firstDays - 1), days: firstDays },
    second: { from: dayAt(Math.min(firstDays, days - 1)), to: dayAt(days - 1), days: days - firstDays },
  }
}

export function buildCycleSummary(
  data: DashboardData,
  previousData: CycleComparison | null,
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
  const net = settle(inflow - expenses)
  const { start, end } = getCycleRangeDates(year, monthIndex, cycleDay)
  const startKey = formatDateForApi(start)
  const endKey = formatDateForApi(end)
  const cycleTransactions = (transactions ?? []).filter(transaction => {
    const date = transaction.date.slice(0, 10)
    return !transaction.isPendingDelete && date >= startKey && date <= endKey
  })

  const envelopes = ENVELOPES.map(name => {
    const category = data.categories.find(item => item.name === name)
    const remaining = settle(category?.remaining ?? 0)
    const netChange = settle(category?.netChange ?? 0)
    return {
      name,
      // Carried over + income - spent + moves = the closing balance, a sum the reader can check.
      carriedOver: settle((category?.remaining ?? 0) - (category?.netChange ?? 0)),
      allocated: category?.incomeAllocated ?? 0,
      spent: category?.spent ?? Math.max(0, -(category?.netChange ?? 0)),
      // Transfers, refunds, interest and corrections: what the income and the spending leave
      // unexplained, so a bucket that was drawn down says so and says why.
      moves: category?.incomeAllocated == null || category.spent == null ? [] : splitBucketMoves(category, cycleTransactions),
      netChange,
      remaining,
      // Below zero because this cycle took out more than it had. A bucket can also sit below zero
      // from before, such as one holding a card that is still being paid down.
      overspent: remaining < 0 && netChange < 0,
      accounts: (category?.accounts ?? [])
        .filter(account => !account.isArchived || settle(account.remaining) !== 0)
        .sort((left, right) => Math.abs(right.remaining) - Math.abs(left.remaining) || left.name.localeCompare(right.name)),
    }
  })

  const rankedCategories = [...(data.monthlyCategoryBreakdown || [])]
    .filter(category => category.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category))
  const topCategories = rankedCategories.slice(0, 8)
  // "Where it went" charts the top eight. The rest used to disappear without a trace, so a cycle
  // spread over more categories showed a breakdown that did not add up to the spending the
  // header above it reported.
  const otherCategories = rankedCategories.slice(8)

  const allBills = data.activeRecurringPayments || []
  const bills = summarizeBills(allBills)
  const rewards = summarizeRewards(wishlist, transactions, startKey, endKey)
  const commitments = summarizeCommitments(cycleTransactions)
  const stability = summarizeStability(data, cycleTransactions)

  const previousExpenses = previousData?.stats.monthlyExpenses ?? null
  const previousIncome = previousData?.stats.monthlyIncome ?? null
  const savingsRate = income > EPSILON ? (income - expenses) / income : null
  const previousSavingsRate = previousIncome !== null && previousIncome > EPSILON && previousExpenses !== null
    ? (previousIncome - previousExpenses) / previousIncome
    : null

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
  const biggestCategoryShift = [...new Set([...currentBreakdown.keys(), ...previousBreakdown.keys()])]
    .map(category => ({
      category: currentBreakdown.get(category)?.label || previousBreakdown.get(category)?.label || category,
      delta: (currentBreakdown.get(category)?.amount || 0) - (previousBreakdown.get(category)?.amount || 0),
    }))
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.category.localeCompare(b.category))[0]

  const growth = data.categories.find(category => category.name === 'Growth')
  const previousGrowth = previousData?.categories.find(category => category.name === 'Growth')

  const insights = data.cycleSummaryInsights
  const halves = cycleHalves(start, end)
  // Bill payments first, so the lines never count an expense twice and always add up to spending.
  const unlinkedOutflow = (matches: (row: Transaction) => boolean) => cycleTransactions
    .filter(row => !row.recurringPaymentId && isReportableOutflow(row) && matches(row))
    .reduce((sum, row) => sum + Math.abs(row.amount), 0)
  const fromCommitments = unlinkedOutflow(row => row.savingsGoalId != null)
  const fromStability = unlinkedOutflow(row => row.savingsGoalId == null && row.ledgerCategory.toLowerCase() === 'stability')
  const spendingSources = insights ? [
    { label: 'Linked to bills', amount: insights.committedSpend },
    { label: 'Completed commitments', amount: fromCommitments },
    { label: 'From the Stability fund', amount: fromStability },
    { label: 'Other expenses', amount: insights.discretionarySpend - fromCommitments - fromStability },
  ].filter(source => source.amount >= EPSILON) : []

  const categoryLimits = [...(data.categoryLimitProgress || [])]
    .map(limit => ({
      ...limit,
      exceeded: limit.spent > limit.limit + EPSILON,
      reached: Math.abs(limit.spent - limit.limit) <= EPSILON,
    }))
    .sort((a, b) => CATEGORY_LIMIT_STATUS_RANK[a.status] - CATEGORY_LIMIT_STATUS_RANK[b.status] || b.percentUsed - a.percentUsed)

  const stabilityBalance = data.categories.find(category => category.name === 'Stability')?.remaining ?? 0
  const stabilityTarget = data.stats.stabilityTargetAtCycleClose ?? data.setting.targetStabilityFund

  return {
    income,
    inflow,
    expenses,
    net,
    hasActivity: inflow > EPSILON || expenses > EPSILON || bills.billsCount > 0 || rewards.purchasedThisCycle.length > 0 ||
      cycleTransactions.some(transaction => Math.abs(transaction.amount) > EPSILON),
    previousHasActivity: previousData != null && (
      previousData.stats.monthlyInflow > EPSILON || previousData.stats.monthlyExpenses > EPSILON ||
      (previousData.monthlyCategoryBreakdown || []).length > 0
    ),
    savingsRate,
    previousSavingsRate,
    spendingDelta: previousExpenses === null ? null : settle(expenses - previousExpenses),
    biggestCategoryShift: biggestCategoryShift && settle(biggestCategoryShift.delta) !== 0 ? biggestCategoryShift : null,
    // The movement since the last cycle closed is this cycle's own change in the bucket.
    growthDelta: growth ? settle(growth.netChange) : null,
    growthPreviousDelta: previousGrowth ? settle(previousGrowth.netChange) : null,
    growthEnding: growth?.remaining ?? null,
    envelopes,
    stability,
    stabilityPct: stabilityTarget > 0 ? Math.max(0, Math.min(1, stabilityBalance / stabilityTarget)) : 0,
    stabilityTarget,
    stabilityBalance,
    stabilityTargetReached: stabilityTarget > 0 && stabilityBalance >= stabilityTarget - EPSILON,
    topCategories,
    topMax: topCategories.reduce((max, category) => Math.max(max, category.amount), 0),
    categoriesTotal: rankedCategories.reduce((sum, category) => sum + category.amount, 0),
    otherCategoriesCount: otherCategories.length,
    otherCategoriesTotal: otherCategories.reduce((sum, category) => sum + category.amount, 0),
    ...bills,
    ...summarizeLoans(loans, cycleTransactions, endKey, allBills),
    ...rewards,
    ...commitments,
    cycleLabel: data.cycleLabel,
    // Backend insights
    largestTxn: insights?.largestExpenseAmount != null
      ? { description: insights.largestExpenseDescription || 'Unnamed expense', amount: insights.largestExpenseAmount }
      : null,
    biggestDay: insights?.biggestDayDate && insights.biggestDayTotal != null
      ? { date: insights.biggestDayDate.slice(0, 10), total: insights.biggestDayTotal }
      : null,
    avgDailySpend: insights?.avgDailySpend ?? null,
    spendingHalves: insights?.velocityFirstHalf != null && insights.velocitySecondHalf != null ? [
      { label: 'First half', amount: insights.velocityFirstHalf, ...halves.first },
      { label: 'Second half', amount: insights.velocitySecondHalf, ...halves.second },
    ] : [],
    noSpendDays: insights?.noSpendDays ?? 0,
    transactionCount: insights?.transactionCount ?? 0,
    spendingSources,
    categoryLimits,
    categoryLimitsMet: categoryLimits.filter(limit => !limit.exceeded).length,
  }
}

export type CycleSummary = ReturnType<typeof buildCycleSummary>
