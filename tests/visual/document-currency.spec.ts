import { expect, test } from '@playwright/test'
import { establishSession, mockApi, vaultDocuments, waitForStableLayout } from './visualTestSupport'

test('receipt currency remains readable and editable with a different app currency', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.clock.setFixedTime(new Date('2026-07-30T10:00:00+08:00'))
  await establishSession(page)
  await mockApi(page, { documents: vaultDocuments, setting: { currency: 'USD' } })
  await page.goto('/vault', { waitUntil: 'domcontentloaded' })
  await waitForStableLayout(page)
  await expect(page.getByText('2026-tax-return.pdf').filter({ visible: true })).toBeVisible()
  const details = page.getByRole('button', { name: 'Details for 2026-tax-return.pdf' }).filter({ visible: true })
  if (await details.isVisible() && await details.getAttribute('aria-expanded') !== 'true') await details.click()
  const edit = page.getByRole('button', { name: /Edit amount RM.*1,250.*2026-tax-return.pdf/ }).filter({ visible: true })
  await expect(edit).toBeVisible()
  await edit.click()
  const currency = page.getByRole('combobox', { name: 'Currency for 2026-tax-return.pdf' }).filter({ visible: true })
  await expect(currency).toBeVisible()
  await currency.click()
  await expect(page.getByRole('option', { name: 'Other currency' })).toBeVisible()
  await page.getByRole('option', { name: 'Other currency' }).click()
  await expect(currency).toContainText('Other currency')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('the tax relief headline caps each category before adding claims', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-07-30T10:00:00+08:00'))
  await establishSession(page)
  await mockApi(page, { documents: vaultDocuments })
  const categories = [
    { id: 'education', name: 'Education', limit: 1000, confirmedAmount: 1500 },
    { id: 'lifestyle', name: 'Lifestyle', limit: 1000, confirmedAmount: 200 },
  ].map(category => ({
    ...category, isInherited: false, pendingReviewAmount: 0, documentCount: 1, pendingReviewCount: 0,
  }))
  await page.route('**/documents/overview*', route => route.fulfill({ json: {
    usage: { totalBytes: 0, documentCount: 2 },
    availableYears: [2026],
    retention: { taxYears: [], noticeWindowDays: 180, keepYears: 7 },
    selectedTaxYear: 2026,
    summary: { taxYear: 2026, confirmedAmount: 1700, pendingReviewAmount: 0, documentCount: 2, categories },
    reliefCategories: categories,
  } }))
  await page.goto('/vault', { waitUntil: 'domcontentloaded' })
  await waitForStableLayout(page)

  const tracker = page.getByRole('region', { name: '2026 tax relief' })
  await expect(tracker.getByText(/1,200/)).toBeVisible()
  await expect(tracker.getByTestId('relief-row-education')).toContainText(/1,500/)
})
