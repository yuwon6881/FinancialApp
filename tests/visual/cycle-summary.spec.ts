import { expect, test } from '@playwright/test'
import { establishSession, mockApi } from './visualTestSupport'

test('closed-cycle recap keeps dense spending and activity readable and reachable', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-28T04:00:00Z'))
  await establishSession(page)
  await mockApi(page, {
    dashboard: {
      stats: {
        totalBalance: 12480.25, monthlyIncome: 5500, monthlyInflow: 5500, monthlyExpenses: 775,
        activeRecurringTotal: 320, growthPercentAchieved: 0.64, stabilityPercentReached: 0.82,
      },
      categories: [{
        id: 'stability', name: 'Stability', allocation: 0.15, target: 825,
        incomeAllocated: 500, budget: 7793.91, netChange: 400, spent: 100, remaining: 8193.91,
      }],
      monthlyCategoryBreakdown: Array.from({ length: 10 }, (_, index) => ({
        category: index === 0 ? 'Household supplies and home maintenance' : `Category ${index + 1}`,
        amount: 100 - index * 5,
      })),
      cycleSummaryInsights: {
        cycleLengthDays: 31, transactionCount: 36, noSpendDays: 9, avgDailySpend: 25,
        largestExpenseDescription: 'Home repairs', largestExpenseAmount: 90,
        biggestDayDate: '2026-08-04', biggestDayTotal: 100,
        velocityFirstHalf: 400, velocitySecondHalf: 375, committedSpend: 600, discretionarySpend: 175,
      },
      activeRecurringPayments: [{
        id: 'bill', recurringPaymentId: 'utility', name: 'Electricity',
        dueDate: '2026-08-04', amount: 150, paidAmount: 150, remainingAmount: 0,
        category: 'Home', ledgerCategory: 'Essentials', status: 'Paid', isPaid: true, isDiscarded: false,
      }],
    },
    transactions: [{
      id: 'loan-payment', accountId: 'account-visual-essentials', date: '2026-08-06',
      description: 'Loan payment', category: 'Loan', ledgerCategory: 'Essentials', amount: -75,
      recurringPaymentId: 'loan-bill', recurringOccurrenceDate: '2026-09-06',
    }],
    loans: [{
      id: 'loan', name: 'Car loan', recurringPaymentId: 'loan-bill', openingPrincipal: 400,
      trackingStartDate: '2026-01-01', annualRatePercent: 0, termPeriods: 12, interestMethod: 'Flat',
      snapshot: {
        outstandingBalance: 325, scheduledPayment: 75, totalScheduledInterest: 0, totalInterestPaid: 0,
        payments: [], futureSchedule: [],
      },
    }],
    wishlist: [{
      id: 1, name: 'Headphones', price: 100, priority: 'High', isPurchased: true,
      isActive: false, purchasedAt: '2026-08-05T10:00:00Z', createdAt: '2026-06-01T00:00:00Z',
    }],
  })
  await page.goto('/reports')
  await expect(page.getByText('Expense entries', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'View cycle summary' }).click()
  const recap = page.getByRole('dialog', { name: 'Cycle summary' })
  const fits = () => expect.poll(() => recap.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await recap.getByRole('button', { name: /^Chapter \d+: Your buckets$/ }).click()
  await expect(recap.getByTestId('recap-bucket-stability').getByText('Carried over')).toBeVisible()
  await fits()
  await recap.getByRole('button', { name: /^Chapter \d+: Since last cycle$/ }).click()
  await expect(recap.getByText('Savings rate', { exact: true })).toBeVisible()
  await fits()
  await recap.getByRole('button', { name: /^Chapter \d+: Spending moments$/ }).click()
  const moments = recap.getByRole('region', { name: 'Spending moments' })
  const count = moments.getByText('36', { exact: true })
  await expect(count).toBeVisible()
  await expect.poll(() => count.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(26)

  await recap.getByRole('button', { name: /^Where it went/ }).click()
  const breakdown = recap.getByRole('region', { name: 'Where it went' })
  await expect(breakdown.getByText('Household supplies and home maintenance')).toBeVisible()
  await expect(breakdown.getByText('2 smaller categories')).toBeVisible()

  await recap.getByRole('button', { name: /^Cycle activity/ }).click()
  const activity = recap.getByRole('region', { name: 'Cycle activity' })
  await expect(activity.getByRole('heading', { name: 'Stability fund' })).toBeVisible()
  await expect(activity.getByRole('heading', { name: 'Bills', exact: true })).toBeVisible()
  await expect(activity.getByRole('heading', { name: 'Loan progress' })).toBeVisible()
  await expect(activity.getByText('Car loan')).toBeVisible()
  await expect(activity.getByText('Spent from the fund')).toBeVisible()
  await expect(activity.getByText('Headphones')).toBeVisible()
  await fits()
  const ledger = recap.getByRole('button', { name: 'View ledger' })
  await expect(ledger).toBeInViewport()
  await ledger.click()
  await expect(page.getByRole('tab', { name: 'This cycle' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('combobox', { name: 'Ledger cycle', exact: true })).toContainText('Jul 28')
})
