import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { establishSession, mockApi, waitForStableLayout } from './visualTestSupport'

test('Rewards account edit shows fixed commitments, lets only free-to-spend change, and clears AA and layout checks', async ({ page }) => {
  const width = test.info().project.use.viewport?.width ?? 0
  await page.clock.setFixedTime(new Date('2026-08-30T10:00:00+08:00'))
  const accounts = ['Essentials', 'Growth', 'Stability', 'Rewards'].map((bucket, index) => ({
    id: `account-${index}`,
    name: bucket === 'Rewards' ? 'RYT Reward' : `${bucket} bank`,
    bucket,
    kind: 'Bank',
    interestEnabled: false,
    interestRatePercent: 0,
    interestFrequency: 'Monthly',
    isArchived: false,
    remaining: bucket === 'Rewards' ? 1052.43 : 1000,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  }))
  await establishSession(page)
  await mockApi(page, {
    accounts,
    savingsGoals: [{
      id: 1,
      name: 'Weekend trip',
      targetAmount: 600,
      earmarkedAmount: 400,
      fundingBucket: 'Rewards',
      targetDate: '2026-12-01',
      priority: 'Medium',
      status: 'active',
      isRecurring: false,
      recurrenceMonths: 12,
      cycleFundedAmount: 0,
      createdAt: '2026-01-01T00:00:00Z',
    }],
    currentCycleBills: [{
      id: 'bill-reward',
      recurringPaymentId: 'rec-reward',
      name: 'Music club',
      amount: 87.25,
      category: 'Subscriptions',
      ledgerCategory: 'Rewards',
      dueDate: '2026-08-29',
      isPaid: false,
      isDiscarded: false,
      status: 'Pending',
    }],
  })

  await page.goto('/wealth/accounts?month=Jul&year=2026', { waitUntil: 'domcontentloaded' })
  await waitForStableLayout(page)

  const rewardsGroup = page.locator('#bucket-account-group-Rewards')
  await expect(rewardsGroup.getByText(/487\.25/)).toBeVisible()
  await expect(rewardsGroup.getByText(/565\.18/)).toBeVisible()

  await rewardsGroup.getByRole('button', { name: 'Details for RYT Reward', exact: true }).click()
  await rewardsGroup.getByRole('button', { name: 'Edit RYT Reward', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit Rewards account' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('Fixed', { exact: true })).toBeVisible()
  await expect(dialog.getByText(/400\.00 in commitments · .*87\.25 in pending bills/)).toBeVisible()

  const freeInput = dialog.getByRole('textbox', { name: /^Free to spend/ })
  await expect(freeInput).toHaveValue('565.18')
  await expect(dialog.getByRole('textbox', { name: /^Balance today/ })).toHaveCount(0)

  await waitForStableLayout(page)
  if (width < 1024) {
    await expect.poll(async () => freeInput.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
  }
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)

  const axe = await new AxeBuilder({ page }).include('[role="dialog"]').analyze()
  const blocking = axe.violations.filter(v => v.impact === 'serious' || v.impact === 'critical')
  expect(blocking).toEqual([])

  await freeInput.fill('300.00')
  await freeInput.blur()
  await expect(dialog.getByText(/Was .*565\.18 · −.*265\.18 on RYT Reward/)).toBeVisible()
  await expect(dialog.getByText(/787\.25/).first()).toBeVisible()

  await dialog.getByRole('button', { name: 'Save changes' }).click()
  const confirm = page.getByRole('dialog', { name: 'Confirm balance correction' })
  await expect(confirm.getByText('Committed (fixed)')).toBeVisible()
  await expect(confirm.getByText('New free to spend')).toBeVisible()
  await expect(confirm.getByText(/300\.00/)).toBeVisible()
})
