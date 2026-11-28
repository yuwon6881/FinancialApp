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
  expected: { averageDailySpend: number; noSpendDays: number; expenseEntryCount: number }
}

describe('cycle report parity', () => {
  for (const { id, why, input, expected } of readFixture<CycleReportCase>('cycle-report')) {
    it(`[${id}] ${why}`, () => {
      const transactions = input.expenses.map((expense, index) => ({
        id: String(index), date: expense.date, amount: -expense.amount,
        category: 'Food', ledgerCategory: 'Essentials', description: 'Expense',
      }))
      const result = buildCycleSummaryInsights(
        transactions,
        new Date(input.start + 'T00:00:00'),
        new Date(input.end + 'T00:00:00'),
        new Date(input.today + 'T00:00:00'),
      )

      expect(result.avgDailySpend).toBe(expected.averageDailySpend)
      expect(result.noSpendDays).toBe(expected.noSpendDays)
      expect(result.transactionCount).toBe(expected.expenseEntryCount)
    })
  }
})
