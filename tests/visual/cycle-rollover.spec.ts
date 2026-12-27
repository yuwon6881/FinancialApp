import { expect, test } from '@playwright/test'
import { establishSession, FIRST_LOAD, mockApi, openTransactionForm } from './visualTestSupport'

test('an entry in progress at midnight is kept, and the new cycle opens after it', async ({ page }) => {
  test.skip(!['mobile-light', 'desktop-light'].includes(test.info().project.name), 'The sheet has a phone shape and a desktop shape.')
  // Moving the clock forward leaves the browser's own fade minutes behind, so a sheet would never finish closing.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  // A cycle starts on the 28th, so July ends while the form is open.
  await page.clock.install({ time: new Date('2026-08-27T23:58:00+08:00') })
  await establishSession(page)
  await mockApi(page, { setting: { selectedMonth: 'Jul', selectedYear: 2026, lastSummaryCycleSeen: '2026-07' } })
  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Neighbourhood Grocer', { exact: true })).toBeVisible(FIRST_LOAD)
  await expect(page).toHaveURL(/month=Jul/)

  await openTransactionForm(page)
  const form = page.getByRole('dialog', { name: 'Add Transaction' })
  const amount = form.getByPlaceholder('0.00', { exact: true })
  await amount.fill('12.50')
  // Past midnight, but short of the five idle minutes that lock the session.
  await page.clock.runFor(3 * 60_000)
  await expect(amount).toHaveValue('12.50')
  await expect(page).toHaveURL(/month=Jul/)
  await expect(page.getByRole('dialog')).toHaveCount(1)

  await page.keyboard.press('Escape')
  await page.clock.runFor(2_000)
  await expect(form).toHaveCount(0)
  await page.clock.runFor(2_000)
  await expect(page).toHaveURL(/month=Aug/)
  await expect(page.getByRole('dialog', { name: 'Cycle summary' })).toBeVisible()
})
