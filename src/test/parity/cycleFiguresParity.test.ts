import { describe, expect, it } from 'vitest'
import type { DashboardData, Transaction } from '../../types'
import { splitBucketMoves } from '../../lib/bucketMoves'
import { buildCycleSummary } from '../../lib/cycleSummary'
import { netBucketAmount } from '../../lib/bucketAttribution'
import { rankCategoryOutflow } from '../../lib/categoryRanking'
import { buildCycleCalendar } from '../../lib/cycleCalendar'
import { MONTH_NAMES } from '../../lib/cycle'
import { roundMoney } from '../../lib/money'
import { computeOptimisticDashboard } from '../../lib/optimisticDashboard'
import type { QueuedOp } from '../../lib/outbox'
import { readFixture } from './runParity'

const BUCKETS = ['Essentials', 'Growth', 'Stability', 'Rewards'] as const
type Bucket = typeof BUCKETS[number]

interface Row { id: string; date: string; description: string; category: string; ledgerCategory: string; amount: number; bill?: boolean }

interface CycleFiguresCase {
  id: string
  why: string
  input: {
    cycleDay: number
    month: string
    year: number
    plan: Record<Bucket, number>
    targetStabilityFund: number
    before: Row[]
    rows: Row[]
  }
  expected: {
    income: number
    inflow: number
    outflow: number
    net: number
    buckets: Record<Bucket, {
      opening: number; income: number; spent: number; netChange: number; closing: number; target: number
      moves: Record<string, number>
    }>
    breakdown: Record<string, number>
    bills: number
    expenseEntries: number
    noSpendDays: number
    averagePerDay: number
    largestExpense: string
    biggestDay: string
    firstHalf: number
    secondHalf: number
  }
}

const toTransaction = ({ bill, ...row }: Row): Transaction => ({
  ...row,
  ...(bill && { recurringPaymentId: row.id, recurringOccurrenceDate: row.date }),
} as Transaction)

/** The cycle as the server answers it before any of its own entries exist. */
function untouchedCycle({ cycleDay, month, year, plan, targetStabilityFund, before }: CycleFiguresCase['input']): DashboardData {
  const opening = (bucket: Bucket) => netBucketAmount(before.map(toTransaction), bucket)
  const point = {
    cycleKey: `${year}-${String(MONTH_NAMES.indexOf(month) + 1).padStart(2, '0')}`,
    month,
    balance: opening('Growth'),
    balances: { Essentials: opening('Essentials'), Growth: opening('Growth'), Stability: opening('Stability'), Rewards: opening('Rewards') },
  }
  return {
    setting: {
      selectedMonth: month, selectedYear: year, cycleDay, currency: 'USD', targetStabilityFund,
      essentialsAlloc: plan.Essentials, growthAlloc: plan.Growth, stabilityAlloc: plan.Stability, rewardsAlloc: plan.Rewards,
    } as DashboardData['setting'],
    cycleLabel: '',
    categories: BUCKETS.map(name => ({
      name, allocation: plan[name], target: 0, incomeAllocated: 0, budget: opening(name), netChange: 0, spent: 0, remaining: opening(name),
    })),
    stats: {
      totalBalance: opening('Essentials') + opening('Stability') + opening('Rewards'),
      monthlyIncome: 0, monthlyInflow: 0, monthlyExpenses: 0, activeRecurringTotal: 0, growthPercentAchieved: 0,
      stabilityPercentReached: 0, pastThreeMonthsRewardsAverage: 0, hasRewardsHistory: false,
    },
    activeRecurringPayments: [], pendingNotifications: [],
    trendPoints: [point], last3TrendPoints: [point], last6TrendPoints: [point], allTimeTrendPoints: [point],
    monthlyCategoryBreakdown: [], last3CategoryBreakdown: [], last6CategoryBreakdown: [], yearlyCategoryBreakdown: [],
  }
}

describe('cycle figures parity', () => {
  for (const { id, why, input, expected } of readFixture<CycleFiguresCase>('cycle-figures')) {
    describe(`[${id}] ${why}`, () => {
      const activeOps = input.rows.map((row, index): QueuedOp => ({
        id: `op-${index}`, entity: 'transaction', type: 'add', targetId: row.id, createdAt: Date.parse('2027-01-03T00:00:00Z') + index, retryCount: 0,
        payload: { ...toTransaction(row) },
      }))
      const data = computeOptimisticDashboard(untouchedCycle(input), { activeOps, transactions: input.before.map(toTransaction) })!
      const rows = input.rows.map(toTransaction)
      const bucket = (name: Bucket) => data.categories.find(category => category.name === name)!

      const rowsTotal = (items: readonly { amount: number }[]) => roundMoney(items.reduce((sum, item) => sum + item.amount, 0))

      it('comes to the cycle totals worked out by hand', () => {
        expect(data.stats).toMatchObject({ monthlyIncome: expected.income, monthlyInflow: expected.inflow, monthlyExpenses: expected.outflow })
        expect(roundMoney(data.stats.monthlyInflow - data.stats.monthlyExpenses)).toBe(expected.net)
        expect(data.cycleSummaryInsights).toMatchObject({
          committedSpend: expected.bills, transactionCount: expected.expenseEntries, noSpendDays: expected.noSpendDays,
          avgDailySpend: expected.averagePerDay, largestExpenseDescription: expected.largestExpense, biggestDayDate: expected.biggestDay,
          velocityFirstHalf: expected.firstHalf, velocitySecondHalf: expected.secondHalf,
        })
      })

      it.each(BUCKETS)('fills and empties %s as worked out by hand, each line of the sum included', name => {
        const figures = expected.buckets[name]
        const category = bucket(name)
        expect(category).toMatchObject({
          budget: figures.opening, incomeAllocated: figures.income, spent: figures.spent,
          netChange: figures.netChange, remaining: figures.closing, target: figures.target,
        })
        const moves = splitBucketMoves(category, rows)
        expect(Object.fromEntries(moves.map(move => [move.kind, roundMoney(move.amount)]))).toEqual(figures.moves)
        expect(roundMoney(figures.opening + figures.income - figures.spent + rowsTotal(moves))).toBe(figures.closing)
      })

      it('says the same on Spending, on Trends and in the cycle summary', () => {
        const spending = rankCategoryOutflow(data.monthlyCategoryBreakdown)
        expect(Object.fromEntries(spending.rows.map(row => [row.category, row.amount]))).toEqual(expected.breakdown)
        expect(spending.total).toBe(expected.outflow)

        const calendar = buildCycleCalendar({
          selectedMonth: input.month, selectedYear: input.year, cycleDay: input.cycleDay, transactions: rows, recurringPayments: [],
        })
        expect(rowsTotal(calendar.weeks.map(week => ({ amount: week.totalOutflow })))).toBe(expected.outflow)
        expect(rowsTotal(calendar.weeks.map(week => ({ amount: week.totalInflow })))).toBe(expected.inflow)

        for (const name of BUCKETS) expect(data.trendPoints.at(-1)!.balances![name]).toBe(expected.buckets[name].closing)

        const summary = buildCycleSummary(data, null, [], input.year, MONTH_NAMES.indexOf(input.month) + 1, input.cycleDay, rows)
        expect(summary).toMatchObject({ income: expected.income, inflow: expected.inflow, expenses: expected.outflow, net: expected.net })
        expect(summary.categoriesTotal).toBe(expected.outflow)
        expect(rowsTotal(summary.spendingSources)).toBe(expected.outflow)
        expect(summary.spendingHalves.map(half => half.amount)).toEqual([expected.firstHalf, expected.secondHalf])
        for (const envelope of summary.envelopes) {
          const figures = expected.buckets[envelope.name]
          expect(roundMoney(envelope.carriedOver)).toBe(figures.opening)
          expect(envelope).toMatchObject({ allocated: figures.income, spent: figures.spent, netChange: figures.netChange, remaining: figures.closing })
          expect(Object.fromEntries(envelope.moves.map(move => [move.kind, roundMoney(move.amount)]))).toEqual(figures.moves)
        }
      })
    })
  }
})
