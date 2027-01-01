import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { establishSession, mockApi, waitForStableLayout } from './visualTestSupport'

test('Rewards account edit takes the real balance, shows what stays free, and clears AA and layout checks', async ({ page }) => {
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
  // Held back is shown as its parts: what Weekend trip holds and the bill still due, then what is free.
  await expect(rewardsGroup.getByText('Set aside for Weekend trip')).toBeVisible()
  await expect(rewardsGroup.getByText(/400\.00/).first()).toBeVisible()
  await expect(rewardsGroup.getByText(/87\.25/).first()).toBeVisible()
  await expect(rewardsGroup.getByText(/565\.18/)).toBeVisible()

  await rewardsGroup.getByRole('button', { name: 'Details for RYT Reward', exact: true }).click()
  await page.getByRole('dialog', { name: 'RYT Reward' }).getByRole('button', { name: 'Edit RYT Reward', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit account' })
  const balance = dialog.getByRole('textbox', { name: /^Balance today/ })
  await expect(balance).toHaveValue('1052.43')
  await expect(dialog.getByText('Reserved for bills and goals')).toBeVisible()
  await expect(dialog.getByText(/487\.25/)).toBeVisible()

  await waitForStableLayout(page)
  if (width < 1024) {
    await expect.poll(async () => balance.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
  }
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)

  const axe = await new AxeBuilder({ page }).include('[role="dialog"]').analyze()
  const blocking = axe.violations.filter(v => v.impact === 'serious' || v.impact === 'critical')
  expect(blocking).toEqual([])

  await balance.fill('787.25')
  await balance.blur()
  await expect(dialog.getByText('Rewards total').locator('..')).toContainText(/1,052\.43.*787\.25/)
  await expect(dialog.getByText('Free to spend').locator('..')).toContainText(/565\.18.*300\.00/)

  // Dipping into what the trip and the bill need is refused where the figures are, before saving.
  await balance.fill('400.00')
  await expect(dialog.getByRole('alert')).toContainText(/87\.25 short/)
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(dialog).toBeVisible()
})

test('Update balances covers every bucket on one page and keeps Save in view', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-08-30T10:00:00+08:00'))
  const accounts = ['Essentials', 'Growth', 'Stability', 'Rewards'].flatMap(bucket => ['main', 'spare'].map(slot => ({
    id: `${bucket}-${slot}`, name: `${bucket} ${slot}`, bucket, kind: 'Bank',
    interestEnabled: false, interestRatePercent: 0, interestFrequency: 'Monthly',
    isArchived: false, remaining: slot === 'main' ? 1000 : 50,
    createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
  })))
  await establishSession(page)
  await mockApi(page, { accounts })
  await page.goto('/wealth/accounts', { waitUntil: 'domcontentloaded' })
  await waitForStableLayout(page)
  await page.getByRole('button', { name: 'Update balances', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Update balances' })
  await expect(dialog.getByRole('textbox')).toHaveCount(8)

  await dialog.getByRole('textbox', { name: 'Current balance for Essentials main' }).fill('950.00')
  await dialog.getByRole('textbox', { name: 'Current balance for Essentials main' }).press('Enter')
  await expect(dialog.getByRole('textbox', { name: 'Current balance for Essentials spare' })).toBeFocused()
  await dialog.getByRole('textbox', { name: 'Current balance for Rewards main' }).fill('1100.00')
  await expect(dialog.getByText('2 balances changed')).toBeVisible()

  // The bar has to stay over the foot of the sheet wherever a long list is scrolled to.
  const save = dialog.getByRole('button', { name: 'Save 2 balances' })
  for (const position of [0, 1]) {
    await dialog.evaluate((element, part) => { element.scrollTop = element.scrollHeight * part }, position)
    // Polled: the sheet may still be sliding up when its fields are already there to type in.
    await expect.poll(() => save.evaluate(element => {
      const rect = element.getBoundingClientRect()
      return rect.height >= 36 && element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
    })).toBe(true)
  }
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  const axe = await new AxeBuilder({ page }).include('[role="dialog"]').analyze()
  expect(axe.violations.filter(v => v.impact === 'serious' || v.impact === 'critical')).toEqual([])
})
