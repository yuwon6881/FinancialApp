import { fireEvent, render, screen, within } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { AppPrefsContext } from '../contexts/AppContext'
import type { DashboardData, Transaction } from '../types'
import { CycleSummaryModal } from './CycleSummaryModal'
import { rankCategoryOutflow } from '../lib/categoryRanking'

const category = (name: string, figures: Partial<DashboardData['categories'][number]> = {}) => ({
  name, allocation: 0.25, target: 0, incomeAllocated: 0, budget: 0, netChange: 0, spent: 0, remaining: 0, ...figures,
})

const dashboard = (overrides: Partial<DashboardData> = {}): DashboardData => ({
  setting: { targetStabilityFund: 10_000, selectedMonth: 'Aug', selectedYear: 2026, cycleDay: 1 } as DashboardData['setting'],
  cycleLabel: 'Aug 01 ~ Aug 31, 2026',
  categories: [category('Essentials'), category('Growth'), category('Stability'), category('Rewards')],
  stats: { monthlyIncome: 1000, monthlyInflow: 1000, monthlyExpenses: 400 } as DashboardData['stats'],
  activeRecurringPayments: [], trendPoints: [], last3TrendPoints: [], last6TrendPoints: [], pendingNotifications: [],
  monthlyCategoryBreakdown: [{ category: 'Food', amount: 300 }, { category: 'Health', amount: 100 }],
  last3CategoryBreakdown: [], last6CategoryBreakdown: [], yearlyCategoryBreakdown: [],
  cycleSummaryInsights: {
    cycleLengthDays: 31, noSpendDays: 20, transactionCount: 2, avgDailySpend: 12.9, biggestDayDate: '2026-08-04', biggestDayTotal: 300,
    velocityFirstHalf: 400, velocitySecondHalf: 0, committedSpend: 0, discretionarySpend: 400,
  },
  ...overrides,
})

const entry = (id: string, amount: number, overrides: Partial<Transaction> = {}): Transaction => ({
  id, date: '2026-08-10', description: id, category: 'Food', ledgerCategory: 'Essentials', amount, ...overrides,
})

type Props = ComponentProps<typeof CycleSummaryModal>

const recap = (props: Partial<Props> = {}) => (
  <AppPrefsContext.Provider value={{ currency: 'USD', hideSensitive: false, formatSensitive: (value: number) => `$${value.toFixed(2)}` } as never}>
    <CycleSummaryModal isOpen onClose={vi.fn()} data={dashboard()} previousData={dashboard()} comparisonStatus="ready" isLoading={false}
      loadError={null} wishlist={[]} transactions={[]} monthIndex={8} year={2026} cycleDay={1} variant="manual" {...props} />
  </AppPrefsContext.Provider>
)
const chapters = () => within(screen.getByRole('group', { name: 'Recap chapters' })).getAllByRole('button').map(button => button.title)
const openChapter = (title: string) => fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Chapter \\d+: ${title}$`) }))
const figure = (label: string) => screen.getByText(label).nextElementSibling?.textContent

describe('CycleSummaryModal', () => {
  // The recap scrolls back to the top between chapters, which the test page cannot do.
  beforeAll(() => { Element.prototype.scrollTo ??= () => undefined })

  it('keeps the same chapters while last cycle loads, fails and arrives', () => {
    const onRetryComparison = vi.fn()
    const { rerender } = render(recap({ previousData: null, comparisonStatus: 'loading' }))
    const before = chapters()
    openChapter('Since last cycle')
    expect(screen.getByRole('status').textContent).toBe(' Loading last cycle…')
    // The savings rate belongs to this cycle, so it never waits for the one before.
    expect(screen.getByText('60% of income saved this cycle')).toBeTruthy()

    rerender(recap({ previousData: null, comparisonStatus: 'failed', onRetryComparison }))
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(onRetryComparison).toHaveBeenCalledTimes(1)

    rerender(recap())
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByText('Same as last cycle (60%)')).toBeTruthy()
    expect(chapters()).toEqual(before)
  })

  it('opens on a neutral line when as much went out as came in', () => {
    render(recap({ data: dashboard({ stats: { monthlyIncome: 0.3, monthlyInflow: 0.3, monthlyExpenses: 0.1 + 0.2 } as DashboardData['stats'] }) }))
    expect(screen.getByText('Broke even')).toBeTruthy()
    expect(screen.queryByText('Left after spending')).toBeNull()
  })

  it('tells the whole story of money taken from the Stability fund', () => {
    const data = dashboard({
      stats: { monthlyIncome: 1000, monthlyInflow: 1000, monthlyExpenses: 2400 } as DashboardData['stats'],
      categories: [
        category('Essentials'), category('Growth'), category('Rewards'),
        category('Stability', { budget: 11_950, netChange: -2000, spent: 2000, remaining: 9950 }),
      ],
      stabilityRecovery: { putBackThisCycle: 0, outstandingShortfall: 2000, paymentNextCycle: 666.67, isDeferred: true } as DashboardData['stabilityRecovery'],
    })
    render(recap({ data }))
    expect(screen.getByText('$2000.00 of what went out came from your Stability fund.')).toBeTruthy()

    openChapter('Your buckets')
    const fund = within(screen.getByTestId('recap-bucket-stability'))
    expect(fund.getByText('Drawn down')).toBeTruthy()
    expect(fund.getByText('Carried over').nextElementSibling?.textContent).toBe('$11950.00')

    openChapter('Cycle activity')
    // $50 short of the target is not 100% of it.
    expect(screen.getByText('99%')).toBeTruthy()
    expect(screen.getByText('$50.00 to go')).toBeTruthy()
    expect(figure('Spent from the fund')).toBe('−$2000.00')
    expect(figure('Still to put back')).toBe('$2000.00')
    expect(figure('First payment, next cycle')).toBe('$666.67')
  })

  it('shows the fund when it has no target but money moved through it', () => {
    const source = dashboard()
    render(recap({
      data: dashboard({
        setting: { ...source.setting, targetStabilityFund: 0 },
        categories: [category('Stability', { spent: 100, netChange: -100, remaining: 400 })],
        stabilityRecovery: { putBackThisCycle: 0, outstandingShortfall: 0, paymentNextCycle: 0, clearedAtTargetThisCycle: 75 } as DashboardData['stabilityRecovery'],
      }),
    }))
    openChapter('Cycle activity')
    expect(screen.getByRole('heading', { name: 'Stability fund' })).toBeTruthy()
    expect(screen.getByText('Balance at cycle close')).toBeTruthy()
    expect(screen.getByText(/cleared the \$75\.00 you still had to put back/)).toBeTruthy()
  })

  it('words a card balance as owed and a bucket in debt from before as below zero', () => {
    render(recap({
      data: dashboard({
        categories: [category('Essentials', {
          netChange: 50, incomeAllocated: 50, remaining: -450,
          accounts: [{ id: 'visa', name: 'Visa', kind: 'CreditCard', remaining: -450 }],
        })],
      }),
    }))
    openChapter('Your buckets')
    const essentials = within(screen.getByTestId('recap-bucket-essentials'))
    expect(essentials.getByText('Below zero')).toBeTruthy()
    expect(essentials.queryByText('Overspent')).toBeNull()
    expect(essentials.getByText('Visa · Credit card').nextElementSibling?.textContent).toBe('$450.00 owed')
  })

  it('skips the spending chapters in a cycle that had none', () => {
    render(recap({
      data: dashboard({
        stats: { monthlyIncome: 1000, monthlyInflow: 1000, monthlyExpenses: 0 } as DashboardData['stats'],
        monthlyCategoryBreakdown: [],
        cycleSummaryInsights: { cycleLengthDays: 31, noSpendDays: 31, transactionCount: 0, avgDailySpend: 0, committedSpend: 0, discretionarySpend: 0 },
      }),
    }))
    expect(chapters()).toEqual(['The bottom line', 'Your buckets', 'Since last cycle', 'Cycle activity'])
  })

  it('dates the halves and adds the categories up', () => {
    render(recap())
    openChapter('Spending moments')
    expect(screen.getByText(/First half · .*\b1\b.* to .*\b16\b.* \(16 days\)/)).toBeTruthy()
    expect(screen.getByText(/Second half · .*\b17\b.* to .*\b31\b.* \(15 days\)/)).toBeTruthy()
    openChapter('Where it went')
    expect(screen.getByText('75%')).toBeTruthy()
    expect(figure('Total spent')).toBe('$400.00')
  })

  it('gives a category the share that Spending gives it', () => {
    const monthlyCategoryBreakdown = [{ category: 'Housing', amount: 1200 }, { category: 'Food', amount: 1077 }, { category: 'Fees', amount: 3 }]
    render(recap({ data: dashboard({ monthlyCategoryBreakdown }) }))
    openChapter('Where it went')
    for (const share of rankCategoryOutflow(monthlyCategoryBreakdown).rows.map(row => row.share)) expect(screen.getByText(share)).toBeTruthy()
    expect(screen.getByText('53%')).toBeTruthy()
    expect(screen.getByText('<1%')).toBeTruthy()
  })

  it('says that loans are loading or failed instead of leaving them out', () => {
    const onRetryLoans = vi.fn()
    const transactions = [entry('car', -100, { recurringPaymentId: 'car' })]
    const { rerender } = render(recap({ transactions, loanStatus: 'loading' }))
    openChapter('Cycle activity')
    expect(screen.getByText('Loading loans…')).toBeTruthy()

    rerender(recap({ transactions, loanStatus: 'error', onRetryLoans }))
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(onRetryLoans).toHaveBeenCalledTimes(1)

    rerender(recap({ transactions, loanStatus: 'ready' }))
    expect(screen.queryByRole('heading', { name: 'Loan progress' })).toBeNull()
  })

  it('reports completed commitments and the interest earned on them', () => {
    render(recap({
      transactions: [
        entry('trip', -400, { savingsGoalId: 3, description: 'Completed commitment: Trip' }),
        entry('goal-interest-v2-4-a', 5, { category: 'Adjustment', ledgerCategory: 'Rewards' }),
      ],
    }))
    expect(screen.getByText('$400.00 of what went out paid for completed commitments.')).toBeTruthy()
    openChapter('Cycle activity')
    expect(screen.getByText('1 commitment completed')).toBeTruthy()
    expect(figure('Trip')).toBe('$400.00')
    expect(figure('Interest earned on commitments')).toBe('+$5.00')
  })

  it('calls a guide spent to the cent reached, in the header and the row alike', () => {
    render(recap({
      data: dashboard({
        categoryLimitProgress: [{ category: 'Food', limit: 300, spent: 300, remaining: 0, pendingCommitted: 0, projectedSpend: 300, percentUsed: 1, status: 'LimitReached' }],
      }),
    }))
    openChapter('Spending guides')
    expect(screen.getByText('Limit reached')).toBeTruthy()
    expect(screen.getByText('All met')).toBeTruthy()
  })
})
