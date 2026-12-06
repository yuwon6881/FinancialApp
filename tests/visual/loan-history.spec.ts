import { expect, test } from '@playwright/test'
import { establishSession, mockApi } from './visualTestSupport'

test('a mortgage history can jump to the last year and inspect settlement', async ({ page }) => {
  const payments = Array.from({ length: 360 }, (_, index) => {
    const date = new Date(Date.UTC(1996, index, 1)).toISOString().slice(0, 10)
    const last = index === 359
    return {
      occurrenceDate: date, paidDate: last ? '2025-11-27' : date, isSettlement: last,
      payment: 100, interest: last ? null : 0, principal: last ? null : 100,
      balanceBefore: (360 - index) * 100, balanceAfter: (359 - index) * 100,
      surplus: 0, paymentDidNotCoverInterest: false, transactionId: String(index),
    }
  })
  await establishSession(page)
  await mockApi(page, { loans: [{
    id: 'mortgage', name: 'Home loan', recurringPaymentId: 'house', openingPrincipal: 36000,
    trackingStartDate: '1996-01-01', annualRatePercent: 0, termPeriods: 360, interestMethod: 'ReducingBalance',
    scheduleFrequency: 'Monthly', scheduleDueDay: 1, scheduleStartDate: '1996-01-01', scheduleStatus: 'Complete',
    snapshot: { outstandingBalance: 0, scheduledPayment: 100, totalScheduledInterest: 0,
      totalInterestPaid: 0, payoffDate: '2025-11-27', payments, futureSchedule: [] },
  }] })
  await page.goto('/plan/loans')
  await page.getByRole('tab', { name: /History/ }).click()
  await page.getByRole('combobox', { name: 'Payment year' }).click()
  await page.getByRole('option', { name: '2025', exact: true }).click()
  await expect(page.getByText('Full settlement', { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(page.getByText(/breakdown was not recorded/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('a removed bill remains identifiable when only payment evidence survives', async ({ page }) => {
  // Ten years on, July 2026 is a past cycle. The server marks an occurrence it rebuilt from a
  // tagged payment because the original bill row was gone.
  await page.clock.setFixedTime(new Date('2036-12-06T12:00:00+08:00'))
  await mockApi(page, {
    recurringPayments: [],
    dashboard: { activeRecurringPayments: [{
      id: 'occ-removed', recurringPaymentId: 'removed', name: 'Former electricity plan', amount: 120,
      paidAmount: 120, category: 'Utilities', ledgerCategory: 'Essentials', dueDate: '2026-07-12',
      isPaid: true, status: 'Paid', reconstructed: true, isRecurringPaymentActive: false,
    }] } as never,
  })
  await establishSession(page)
  await page.goto('/recurring')
  const history = page.getByRole('region', { name: 'Historical bills' })
  await expect(history).toContainText('Former electricity plan')
  await expect(history).toContainText('Original bill and settlement status unavailable')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})
