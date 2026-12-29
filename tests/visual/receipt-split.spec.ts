import { expect, test } from '@playwright/test'
import { establishSession, mockApi } from './visualTestSupport'

test.use({ hasTouch: true })

test('a tablet can edit a fractional price, mark a line and delete another by touch', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'medium-light', 'This regression needs a touch viewport in the medium tier.')
  await establishSession(page)
  await mockApi(page)
  await page.addInitScript(() => {
    localStorage.setItem('receipt_split_scan_job_ids:visual-user', JSON.stringify(['ocr-visual-split']))
  })
  await page.route('**/api/ocr/scan-receipt/jobs/ocr-visual-split', route => route.fulfill({
    json: {
      scanId: 'ocr-visual-split',
      status: 'completed',
      result: {
        description: 'Shared lunch',
        date: '2026-06-01',
        currency: 'MYR',
        subtotal: 20,
        total: 20,
        category: 'Food',
        ledgerCategory: 'Essentials',
        items: [
          { name: 'Lunch', quantity: 1, unitPrice: 10, lineTotal: 10, confidence: 1 },
          { name: 'Tea', quantity: 3, unitPrice: null, lineTotal: 10, confidence: 1 },
        ],
        charges: [],
        fieldConfidence: { description: 1, date: 1, currency: 1, subtotal: 1, total: 1 },
        truncated: false,
        warnings: [],
        confidence: 1,
      },
    },
  }))
  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Review receipt items' }).tap()
  const sheet = page.getByRole('dialog', { name: 'Split receipt' })
  await sheet.getByRole('button', { name: 'Edit price for item 2' }).tap()
  const price = sheet.getByLabel('Item 2 price')
  await expect(price).toHaveValue('3.333333')
  await price.fill('1.')
  await expect(price).toHaveValue('1.')
  await price.fill('1.25')
  await sheet.getByRole('button', { name: 'Mine', exact: true }).nth(1).tap()
  await sheet.getByRole('button', { name: 'Increase quantity for item 2' }).tap()
  await sheet.getByRole('button', { name: 'Increase quantity for item 2' }).tap()

  const deleteLunch = sheet.getByRole('button', { name: 'Delete Lunch' })
  await expect(deleteLunch).toBeVisible()
  expect(await deleteLunch.evaluate(button => getComputedStyle(button).opacity)).toBe('1')
  await deleteLunch.tap()

  await expect(sheet.getByRole('heading', { name: 'Lunch' })).toHaveCount(0)
  await expect(sheet.getByRole('button', { name: /^Use .*3\.75$/ })).toBeEnabled()
})
