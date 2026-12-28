import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { establishSession, mockApi, waitForStableLayout } from './visualTestSupport'

test('a scan of a new fund says what to settle and keeps its figures through adding the fund', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-08-30T10:00:00+08:00'))
  await establishSession(page)
  await mockApi(page, { investmentPortfolio: {
    appCurrency: 'MYR',
    accounts: [
      { id: 'moomoo', name: 'Moomoo MY', baseCurrency: 'MYR', isArchived: false },
      { id: 'ibkr', name: 'Interactive Brokers with a long account name', baseCurrency: 'USD', isArchived: false },
    ],
    instruments: [{ id: 'voo', symbol: 'VOO', name: 'Vanguard S&P 500 ETF', type: 'ETF', currency: 'USD', isCustom: false, isArchived: false }],
  } })
  // Left waiting: a fund that has not reached the server yet is already usable.
  await page.route('**/investments/instruments', () => undefined)
  await page.route('**/ocr/scan-receipt/jobs/ocr-scan-1', route => route.fulfill({ json: {
    scanId: 'ocr-scan-1', status: 'completed', createdAt: '2026-08-30T02:00:00Z', updatedAt: '2026-08-30T02:00:00Z',
    result: {
      type: 'Buy', accountId: null, instrumentId: null, tradeDate: '2026-08-28', units: 15.2731, unitPrice: 65.47, cashAmount: 999.95,
      fees: 1.99, taxes: 0, currency: 'USD', toCurrency: null, toAmount: null, confidence: 0.9,
      symbol: 'VT', instrumentName: 'Vanguard Total World Stock ETF', accountName: 'IBKR', activityCount: 2,
      checks: ['feesWorkedOut', 'severalActivities'],
    },
  } }))
  await page.addInitScript(() => localStorage.setItem('investment_scan_job_ids:visual-user', JSON.stringify(['ocr-scan-1'])))
  await page.goto('/wealth/investments', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Review scan' }).click({ timeout: 15_000 })

  const dialog = page.getByRole('dialog', { name: 'Add activity' })
  const review = dialog.getByRole('region', { name: 'Scan result' })
  await expect(review.getByText('4 things to check before you save.')).toBeVisible()
  await waitForStableLayout(page)
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  const axe = await new AxeBuilder({ page }).include('[role="dialog"]').analyze()
  expect(axe.violations.filter(v => v.impact === 'serious' || v.impact === 'critical')).toEqual([])

  await dialog.getByRole('combobox', { name: 'Account', exact: true }).click()
  await page.getByRole('option', { name: /Interactive Brokers/ }).click()
  await expect(review.getByText('3 things to check before you save.')).toBeVisible()
  const add = review.getByRole('button', { name: 'Add VT' })
  await add.scrollIntoViewIfNeeded()
  expect(await add.evaluate(element => {
    const rect = element.getBoundingClientRect()
    return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
  })).toBe(true)
  await add.click()

  const adding = page.getByRole('dialog', { name: 'Add investment' })
  await expect(adding.getByRole('textbox', { name: /Symbol or company/ })).toHaveValue('Vanguard Total World Stock ETF')
  await adding.getByRole('button', { name: 'Add it manually' }).click()
  await expect(adding.getByRole('textbox', { name: /^Symbol/ })).toHaveValue('VT')
  await adding.getByRole('button', { name: 'Save investment' }).click()

  await expect(dialog.getByRole('combobox', { name: 'Investment', exact: true })).toContainText('VT')
  await expect(dialog.getByRole('combobox', { name: 'Account', exact: true })).toContainText('Interactive Brokers')
  await expect(review.getByText('2 things to check before you save.')).toBeVisible()
  await expect(dialog.getByRole('textbox', { name: /Gross amount/ })).toHaveValue('999.95')
})
