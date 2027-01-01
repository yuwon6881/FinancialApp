import { expect, test, type Page } from '@playwright/test'
import { establishSession, mockApi } from './visualTestSupport'

const NAMES: ReadonlyArray<[name: string, amount: number, category: string, billingDate: string]> = [
  ['Water', 22.1, 'Utilities', '2026-06-30'], ['Season parking', 150, 'Transport', '2026-07-01'],
  ['Rent', 1450, 'Home', '2026-07-28'], ['Home Internet', 129, 'Utilities', '2026-07-28'],
  ['Electricity', 184.35, 'Utilities', '2026-07-29'], ['Gym', 172.8, 'Hobbies', '2026-07-29'],
  ['Car insurance renewal instalment', 210.5, 'Transport', '2026-07-30'], ['Netflix', 55, 'Entertainment', '2026-07-30'],
  ['Spotify Family', 27.9, 'Subscriptions', '2026-07-30'], ['Phone plan', 68, 'Utilities', '2026-07-30'],
]
const accountId = 'account-visual-essentials'
const pending = NAMES.map(([name, amount, category, billingDate], index) => ({
  id: `occurrence-${index}`, recurringPaymentId: `bill-${index}`, name, amount, category, ledgerCategory: 'Essentials', accountId,
  billingDate, year: 2026, month: 7,
  cycleLabel: billingDate < '2026-07-28' ? 'Jun 28th ~ Jul 27th, 2026' : 'Jul 28th ~ Aug 27th, 2026',
}))
const bills = pending.map((item, index) => ({
  id: item.recurringPaymentId, name: item.name, amount: item.amount, frequency: 'Monthly' as const, category: item.category,
  ledgerCategory: 'Essentials', accountId, nextDueDate: `2026-08-${String(2 + index * 2).padStart(2, '0')}`, dueDate: 28,
  startDate: '2026-01-28', active: true, paymentMode: 'Manual' as const,
  amountMode: item.name === 'Electricity' ? 'Average' as const : 'Fixed' as const,
}))

test.beforeEach(() => {
  test.skip(test.info().project.name.startsWith('medium'), 'The sheet has a phone shape and a desktop shape; medium shares the second.')
})

const skipped = pending.slice(5, 7).map(item => ({ ...item, status: 'Discarded', transactionId: `skip-${item.id}` }))

async function openReview(page: Page, count: number, skippedBills: typeof skipped = []) {
  await page.clock.setFixedTime(new Date('2026-07-30T10:00:00+08:00'))
  await establishSession(page)
  await mockApi(page, { pendingNotifications: pending.slice(0, count), skippedBills, recurringPayments: bills })
  // The fixture's server never settles anything, so a payment stays queued instead of coming back.
  await page.route(/\/api\/recurring.*settle/, () => undefined)
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: /^(Review \d+ pending bills|Bills: all caught up|Bills to review.*)$/ }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Bills to review' })
  await expect(dialog).toBeVisible()
  return dialog
}

test('a long list confirms together, with its actions always in reach', async ({ page }) => {
  const dialog = await openReview(page, pending.length)
  const confirm = dialog.getByRole('button', { name: /^Confirm/ })
  // The list is taller than the sheet, and the action still shows without scrolling to its end.
  expect(await dialog.evaluate(element => element.scrollHeight - element.clientHeight)).toBeGreaterThan(40)
  await expect(confirm).toBeInViewport({ ratio: 1 })
  await expect(confirm).toBeDisabled()
  await expect(dialog).toHaveScreenshot('bill-review-many.png')

  // Nothing of the list shows under the action bar.
  const bar = confirm.locator('xpath=ancestor::div[contains(@class,"sticky")]')
  const edges = await Promise.all([bar.boundingBox(), dialog.boundingBox()])
  expect(Math.abs((edges[0]!.y + edges[0]!.height) - (edges[1]!.y + edges[1]!.height))).toBeLessThanOrEqual(1.5)

  await dialog.getByLabel('Select all fixed (9)').click()
  await expect(dialog.getByRole('checkbox', { name: /Select Electricity/ })).not.toBeChecked()
  await dialog.getByRole('checkbox', { name: /Select Rent/ }).click()
  await expect(confirm).toHaveText('Confirm 8 paid')
  await confirm.click()

  // Rent and the varying bill are left, still unticked, so pressing again does nothing.
  await expect(dialog.getByRole('article')).toHaveCount(2)
  await expect(confirm).toBeDisabled()
})

test('one bill shows its details at once and an empty list shows what is next', async ({ page }) => {
  const dialog = await openReview(page, 1)
  await expect(dialog.getByRole('button', { name: /^Choose date/ })).toBeVisible()
  await expect(dialog).toHaveScreenshot('bill-review-one.png')
  await dialog.getByRole('button', { name: 'Confirm paid' }).click()

  await expect(dialog.getByText('All caught up')).toBeVisible()
  await expect(dialog.getByRole('listitem')).toHaveCount(3)
  await expect(dialog).toHaveScreenshot('bill-review-empty.png')
  await dialog.getByRole('button', { name: 'View all bills' }).click()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(/\/plan\/bills/)
})

test('a skip is asked about first, and can be taken back from the same sheet', async ({ page }) => {
  const dialog = await openReview(page, 1)
  await dialog.getByRole('button', { name: 'Skip Water' }).click()
  const question = page.getByRole('dialog', { name: 'Skip this bill?' })
  await expect(question).toHaveScreenshot('bill-review-skip-question.png')
  await question.getByRole('button', { name: 'Cancel' }).click()
  await expect(question).toBeHidden()
  await expect(dialog.getByRole('button', { name: 'Confirm paid' })).toBeEnabled()

  await dialog.getByRole('button', { name: 'Skip Water' }).click()
  await question.getByRole('button', { name: 'Skip bill' }).click()
  await expect(question).toBeHidden()
  await expect(dialog.getByText('All caught up')).toBeVisible()
  // The button that was pressed is gone, and the keyboard is still inside the sheet.
  await expect.poll(() => dialog.evaluate(element => element.contains(document.activeElement))).toBe(true)

  // Nothing else is waiting, so the skipped bill is already in view.
  await dialog.getByRole('button', { name: /^Undo skip of Water/ }).click()
  await expect(dialog.getByRole('button', { name: 'Confirm paid' })).toBeEnabled()
  await expect(dialog.getByText(/^Skipped in the last/)).toHaveCount(0)
})

test('bills skipped lately sit under the ones still waiting', async ({ page }) => {
  const dialog = await openReview(page, 2, skipped)
  await dialog.getByText('Skipped in the last 30 days (2)').click()
  await dialog.getByRole('button', { name: /^Undo skip of Gym/ }).scrollIntoViewIfNeeded()
  await expect(dialog).toHaveScreenshot('bill-review-skipped.png')
  await dialog.getByRole('button', { name: /^Undo skip of Gym/ }).click()
  await expect(dialog.getByRole('article')).toHaveCount(3)
})
