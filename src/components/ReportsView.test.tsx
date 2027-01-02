import { CycleReportHero } from './reports/CycleReportHero'
import { Button } from './ui/Button'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ReportsView } from './ReportsView'
import type { DashboardData } from '../types'

vi.mock('./dashboard/useDashboardView', () => ({
  useDashboardView: () => ({
    months: ['Jun', 'Jul'],
    years: [2025, 2026],
    activeSettings: {
      selectedMonth: 'Jun',
      selectedYear: 2026,
      cycleDay: 1,
      growthAlloc: 0.25,
      targetStabilityFund: 10000,
    },
    cycleLabel: 'Jun 01 ~ Jun 30, 2026',
    categories: [{ name: 'Growth', remaining: 400 }],
    stats: { monthlyIncome: 1000, monthlyInflow: 1200, monthlyExpenses: 300, activeRecurringTotal: 80 },
    pendingDeductionsByCategory: {},
    areBalanceAmountsMasked: false,
    essentialsMetric: {},
    stabilityMetric: {},
    activeRecurring: [],
    categoryLimitProgress: [],
    formatCurrency: (value: number) => `$${value}`,
    formatSensitive: (value: number) => `$${value}`,
    formatCompactSensitive: (value: number) => String(value),
  }),
}))

vi.mock('./reports/BucketsSection', () => ({
  BucketsSection: ({ onNavigate, isUpcomingCycle }: { onNavigate?: (tab: string) => void; isUpcomingCycle?: boolean }) => (
    <div data-testid="buckets" data-upcoming={isUpcomingCycle}>
      Buckets report
      <Button variant="tertiary" onClick={() => onNavigate?.('investments')}>View Growth Investments</Button>
    </div>
  ),
}))
vi.mock('./dashboard/TrendLineChart', () => ({
  TrendLineChart: ({ categories }: { categories: Array<{ name: string; remaining: number }> }) => (
    <div>Trend report<data value={categories.find(category => category.name === 'Growth')?.remaining ?? 0} data-testid="trend-balance" /></div>
  ),
}))
vi.mock('./reports/OutflowCategories', () => ({ OutflowCategories: () => <div>Category report</div> }))
vi.mock('./dashboard/CycleCalendar', () => ({
  CycleCalendar: ({
    onSelectDate,
    onSelectWeek,
  }: {
    onSelectDate: (date: string) => void
    onSelectWeek?: (week: { startDate: string; endDate: string; weekNumber: number }) => void
  }) => (
    <div>
      <Button variant="tertiary" onClick={() => onSelectDate('2026-07-30')}>Activity calendar</Button>
      <Button variant="tertiary" onClick={() => onSelectWeek?.({ startDate: '2026-06-01', endDate: '2026-06-07', weekNumber: 1 })}>
        Week 1 pacing
      </Button>
    </div>
  ),
}))

describe('ReportsView', () => {
  it.each([
    ['overview', ['Net this cycle', 'Buckets report', 'Bills']],
    ['spending', ['Where it went', 'Category report', 'Category limits', 'Activity calendar']],
    ['trends', ['Trend report']],
  ] as const)('shows the %s section and nothing from the other two', (section, own) => {
    const everything = ['Net this cycle', 'Buckets report', 'Bills', 'Where it went', 'Category report', 'Category limits', 'Activity calendar', 'Trend report']
    render(<ReportsView section={section} dashboardData={null} transactions={[]} hideBalanceAmounts={false} />)

    expect(screen.getByRole('heading', { name: 'Insights' })).toBeTruthy()
    expect(everything.filter(text => screen.queryByText(text))).toEqual(everything.filter(text => (own as readonly string[]).includes(text)))
  })

  it('counts a past cycle’s bills from its transactions, in one line that opens Bills', () => {
    const onNavigate = vi.fn()
    render(
      <ReportsView
        dashboardData={null}
        transactions={[
          {
            id: 'paid', date: '2026-06-12', description: 'Internet', amount: -120,
            category: 'Utilities', ledgerCategory: 'Essentials', recurringPaymentId: 'bill-1',
            recurringOccurrenceDate: '2026-06-12',
          },
          {
            id: 'discarded', date: '2026-06-20', description: 'Gym', amount: 0,
            category: 'Health', ledgerCategory: 'Discarded', recurringPaymentId: 'bill-2',
            recurringOccurrenceDate: '2026-06-20',
          },
        ]}
        hideBalanceAmounts={false}
        onNavigate={onNavigate}
      />,
    )

    // The skipped gym bill is not one of the cycle's bills.
    fireEvent.click(screen.getByRole('button', { name: /^Bills 0 of 1 paid.*Some payment statuses are unknown/ }))
    expect(onNavigate).toHaveBeenCalledWith('recurring')
  })

  it('heads the trend with the last point of its line in a cycle that has not started', () => {
    const dashboardData = { last3TrendPoints: [{ cycleKey: '2026-04', month: 'Apr', balance: 300 }, { cycleKey: '2026-05', month: 'May', balance: 350 }] } as unknown as DashboardData
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-05-10T04:00:00Z') })
    try {
      const { rerender } = render(<ReportsView section="trends" dashboardData={dashboardData} transactions={[]} hideBalanceAmounts={false} />)
      expect(screen.getByTestId('trend-balance').getAttribute('value')).toBe('350')
      rerender(<ReportsView dashboardData={dashboardData} transactions={[]} hideBalanceAmounts={false} isCurrentCycle={false} />)
      expect(screen.getByTestId('buckets').getAttribute('data-upcoming')).toBe('true')
    } finally {
      vi.useRealTimers()
    }
    cleanup()
    // June has started by now, so its own balance is the one to show.
    render(<ReportsView section="trends" dashboardData={dashboardData} transactions={[]} hideBalanceAmounts={false} />)
    expect(screen.getByTestId('trend-balance').getAttribute('value')).toBe('400')
  })

  it('links a calendar date back to the addressable ledger', () => {
    const onNavigateToLedger = vi.fn()
    render(
      <ReportsView
        section="spending"
        dashboardData={null}
        transactions={[]}
        hideBalanceAmounts={false}
        onNavigateToLedger={onNavigateToLedger}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Activity calendar' }))
    expect(onNavigateToLedger).toHaveBeenCalledWith({ date: '2026-07-30' })
  })

  it('opens long-term Growth Investments from Reports', () => {
    const onNavigate = vi.fn()
    render(
      <ReportsView
        dashboardData={null}
        transactions={[]}
        hideBalanceAmounts={false}
        onNavigate={onNavigate}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /Growth Investments/ }))
    expect(onNavigate).toHaveBeenCalledWith('investments')
  })

  it('opens the cycle inflow and outflow in the ledger from the hero', () => {
    const onNavigateToLedger = vi.fn()
    render(
      <ReportsView
        dashboardData={null}
        transactions={[]}
        hideBalanceAmounts={false}
        onNavigateToLedger={onNavigateToLedger}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /^Inflow/ }))
    expect(onNavigateToLedger).toHaveBeenCalledWith({ txType: 'inflow' })
    fireEvent.click(screen.getByRole('button', { name: /^Outflow/ }))
    expect(onNavigateToLedger).toHaveBeenCalledWith({ txType: 'outflow' })
  })

  it('reads the net, the glance facts and the biggest expense as one aligned strip', () => {
    render(
      <ReportsView
        dashboardData={{
          cycleSummaryInsights: {
            transactionCount: 7, noSpendDays: 4, avgDailySpend: 10, largestExpenseAmount: 120,
            largestExpenseDescription: 'Groceries', cycleLengthDays: 30, committedSpend: 0, discretionarySpend: 300,
          },
        } as any}
        transactions={[]}
        hideBalanceAmounts={false}
      />,
    )
    expect(screen.getByTestId('cycle-net').textContent).toContain('900')
    expect(screen.getByText('Kept 75% of what came in.')).toBeTruthy()
    const strip = document.querySelector('dl[aria-label="This cycle at a glance"]')!
    expect(strip.textContent).toContain('Expense entries7')
    expect(strip.textContent).toContain('No-spend days4')
    expect(strip.textContent).toContain('Biggest expense$120Groceries')
    // Nothing in the ledger matched the expense, so the cell stays a plain figure.
    expect(screen.queryByRole('button', { name: /View biggest expense/ })).toBeNull()
  })

  it('shows a dash for a glance count the server left out', () => {
    render(
      <ReportsView
        dashboardData={{
          cycleSummaryInsights: { cycleLengthDays: 30, committedSpend: 0, discretionarySpend: 0 },
        } as any}
        transactions={[]}
        hideBalanceAmounts={false}
      />,
    )
    const strip = document.querySelector('dl[aria-label="This cycle at a glance"]')!
    expect(strip.textContent).toContain('Expense entries—')
    expect(strip.textContent).toContain('No-spend days—')
  })

  it('offers a compact summary action for an ended cycle', () => {
    const onViewCycleSummary = vi.fn()
    render(
      <ReportsView
        dashboardData={null}
        transactions={[]}
        hideBalanceAmounts={false}
        onViewCycleSummary={onViewCycleSummary}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'View cycle summary' }))
    expect(onViewCycleSummary).toHaveBeenCalledWith(6, 2026)
  })

  it('opens the cycle that closed last while the current one is still running', () => {
    vi.useFakeTimers({ now: new Date('2026-06-15T04:00:00Z'), toFake: ['Date'] })
    try {
      const onViewCycleSummary = vi.fn()
      render(
        <ReportsView
          dashboardData={null}
          transactions={[]}
          hideBalanceAmounts={false}
          onViewCycleSummary={onViewCycleSummary}
        />,
      )

      fireEvent.click(screen.getByRole('button', { name: 'View last cycle summary' }))
      expect(onViewCycleSummary).toHaveBeenCalledExactlyOnceWith(5, 2026)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the ended-cycle controls touch-friendly without forcing a narrow-screen overflow', () => {
    render(
      <ReportsView
        dashboardData={null}
        transactions={[]}
        hideBalanceAmounts={false}
        onViewCycleSummary={vi.fn()}
        onExplainWithAi={vi.fn()}
      />,
    )

    const askAi = screen.getByRole('button', { name: 'Explain this cycle with Ask AI' })
    expect(askAi.className).toContain('size-11')
    expect(askAi.className).toContain('sm:size-auto')
    expect(askAi.parentElement?.className).toContain('flex-wrap')
    // The cycle pickers now live in the shared switcher above the page, not in this header.
    expect(screen.queryByRole('combobox', { name: 'Report cycle' })).toBeNull()
  })

  it('links weekly spend pacing back to ledger with week dates and outflow filter', () => {
    const onNavigateToLedger = vi.fn()
    render(
      <ReportsView
        section="spending"
        dashboardData={null}
        transactions={[]}
        hideBalanceAmounts={false}
        onNavigateToLedger={onNavigateToLedger}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Week 1 pacing' }))
    expect(onNavigateToLedger).toHaveBeenCalledWith({
      startDate: '2026-06-01',
      endDate: '2026-06-07',
      txType: 'outflow',
    })
  })

  it('links biggest expense card back to ledger and highlights the transaction', () => {
    const onNavigateToLedger = vi.fn()
    const tx = {
      id: 'tx-biggest',
      date: '2026-06-15',
      description: 'Air Conditioner Repair',
      amount: -450,
      category: 'Home',
      ledgerCategory: 'Essentials',
    }
    render(
      <ReportsView
        dashboardData={{
          cycleSummaryInsights: {
            transactionCount: 1,
            noSpendDays: 20,
            avgDailySpend: 15,
            largestExpenseAmount: 450,
            largestExpenseDescription: 'Air Conditioner Repair',
            cycleLengthDays: 30,
            committedSpend: 0,
            discretionarySpend: 450,
          },
        } as any}
        // The same repair in another cycle, and earlier in this one: the figure names the last.
        transactions={[{ ...tx, id: 'last-year', date: '2025-06-15' }, { ...tx, id: 'earlier', date: '2026-06-02' }, tx]}
        hideBalanceAmounts={false}
        onNavigateToLedger={onNavigateToLedger}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /View biggest expense: Air Conditioner Repair/ }))
    expect(onNavigateToLedger).toHaveBeenCalledWith({ highlightedTxId: 'tx-biggest' })
  })
})

it.each([150, 49.5])('reports the actual share for expenses of %s', monthlyExpenses => {
  render(<CycleReportHero stats={{ monthlyIncome: 100, monthlyInflow: 100, monthlyExpenses }}
    currency="MYR" isMasked={false} formatSensitive={String} />)
  if (monthlyExpenses > 100) expect(screen.getByLabelText("150% of this cycle's inflow went out")).toBeTruthy()
  else expect(screen.getByText('Kept 51% of what came in.')).toBeTruthy()
})

describe('CycleReportHero', () => {
  const insights = { cycleLengthDays: 31, noSpendDays: 31, transactionCount: 0, avgDailySpend: 0, committedSpend: 45, discretionarySpend: 0 }
  const hero = (props: Partial<Parameters<typeof CycleReportHero>[0]>) => render(
    <CycleReportHero stats={{ monthlyIncome: 100, monthlyInflow: 100, monthlyExpenses: 45 }} insights={insights}
      currency="MYR" isMasked={false} formatSensitive={value => `RM ${value}`} {...props} />)

  it('reports the bills this cycle paid and an average of zero when nothing was spent', () => {
    hero({})
    expect(screen.getByText('Bills RM 45')).toBeTruthy()
    expect(screen.getByText('Average per day').nextElementSibling?.textContent).toBe('RM 0')
  })

  it('does not wait for more to come in once the cycle is over', () => {
    const nothingIn = { monthlyIncome: 0, monthlyInflow: 0, monthlyExpenses: 45 }
    const { unmount } = hero({ stats: nothingIn })
    expect(screen.getByText('Nothing has come in yet this cycle.')).toBeTruthy()
    unmount()
    hero({ stats: nothingIn, hasEnded: true })
    expect(screen.getByText('Nothing came in this cycle.')).toBeTruthy()
  })

  it('draws the same bar for every cycle while amounts are hidden', () => {
    const bars = [45, 2100].map(monthlyExpenses => {
      const { unmount } = hero({ isMasked: true, stats: { monthlyIncome: 100, monthlyInflow: 100, monthlyExpenses } })
      const bar = screen.getByRole('img', { name: 'Outflow against inflow this cycle' }).outerHTML
      unmount()
      return bar
    })
    expect(bars[0]).not.toContain('width')
    expect(bars[1]).toBe(bars[0])
  })

  it('says when the Stability fund paid for part of a deficit', () => {
    hero({ stats: { monthlyIncome: 100, monthlyInflow: 100, monthlyExpenses: 2100 }, stabilitySpent: 2000 })
    expect(screen.getByText(/Spent RM 2000 more than came in\. RM 2000 of the spending came from your Stability fund\./)).toBeTruthy()
  })
})
