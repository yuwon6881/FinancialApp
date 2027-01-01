import { describe, expect, it } from 'vitest'
import { buildCycleSummaryInsights } from '../../lib/reportCalculations'
import { readFixture } from './runParity'

interface CycleReportCase {
  id: string
  why: string
  input: {
    start: string
    end: string
    today: string
    expenses: { date: string; amount: number }[]
  }
  expected: {
    averageDailySpend: number | null
    noSpendDays: number
    expenseEntryCount: number
    spendFirstHalf: number | null
    spendSecondHalf: number | null
    largestExpense: string | null
    biggestDay: string | null
  }
}

describe('cycle report parity', () => {
  for (const { id, why, input, expected } of readFixture<CycleReportCase>('cycle-report')) {
    // The server always sends plain dates; a time on one must not drop the cycle's last day.
    for (const time of ['', 'T00:00:00Z']) {
      it(`[${id}] ${why}${time && ' Also with a time on each date.'}`, () => {
        const transactions = input.expenses.map((expense, index) => ({
          id: String(index), date: expense.date + time, amount: -expense.amount,
          category: 'Food', ledgerCategory: 'Essentials', description: `Expense ${expense.date}`,
        }))
        const result = buildCycleSummaryInsights(
          transactions,
          new Date(input.start + 'T00:00:00'),
          new Date(input.end + 'T00:00:00'),
          new Date(input.today + 'T00:00:00'),
        )

        expect({
          averageDailySpend: result.avgDailySpend ?? null,
          noSpendDays: result.noSpendDays,
          expenseEntryCount: result.transactionCount,
          spendFirstHalf: result.velocityFirstHalf ?? null,
          spendSecondHalf: result.velocitySecondHalf ?? null,
          largestExpense: result.largestExpenseDescription ?? null,
          biggestDay: result.biggestDayDate ?? null,
        }).toEqual(expected)
      })
    }
  }
})
