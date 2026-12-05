import { expect, test } from '@playwright/test'
import { establishSession, mockApi } from './visualTestSupport'

test('variable bill shows paid history and compares the edited final payment', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-23T10:00:00+08:00'))
  await establishSession(page)
  await mockApi(page, {
    recurringPayments: [{
      id: 'electricity', name: 'Electricity', amount: 200, amountMode: 'Average',
      recentBills: { '2026-11-19': 210, '2026-10-19': 190 },
      frequency: 'Monthly', category: 'Bills', ledgerCategory: 'Essentials',
      accountId: 'account-visual-essentials', nextDueDate: '2026-12-19', dueDate: 19,
      startDate: '2026-10-19', active: true, paymentMode: 'Manual',
    }],
  })
  await page.goto('/recurring', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Show details for Electricity' }).click()
  await expect(page.getByText('Recent paid bills')).toBeVisible()
  await page.getByRole('button', { name: 'Pay Early for Electricity' }).click()
  const input = page.getByLabel('Actual bill amount')
  await input.fill('170')
  await expect(page.getByText(/40.00 lower/)).toBeVisible()
  await expect(page.getByText(/30.00 lower/)).toBeVisible()
  await expect(page.getByRole('button', { name: /Pay now.*170/ })).toBeEnabled()
})
