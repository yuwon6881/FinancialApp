import { expect, test } from '@playwright/test'
import { establishSession, mockApi, openTransactionForm } from './visualTestSupport'

test('the open ledger catches up when the device reconnects', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-07-30T10:00:00+08:00') })
  await establishSession(page)
  await mockApi(page)
  await page.route('**/api/realtime-capability', route => route.fulfill({ status: 204 }))

  const bootstrap = page.waitForResponse(response => new URL(response.url()).pathname === '/api/bootstrap' && response.ok())
  await page.goto('/ledger')
  await expect(page.getByText('Neighbourhood Grocer', { exact: true })).toBeVisible()
  const initial = await (await bootstrap).json()
  // A catch-up asks for every slice, so the response carries investments and documents too.
  const [allocation, documents] = await page.evaluate(() => Promise.all(
    ['/api/investments/allocation', '/api/documents/overview'].map(path => fetch(path).then(response => response.json())),
  ))

  await page.route('**/api/bootstrap/refresh?*', route => route.fulfill({
    json: {
      ...initial,
      investments: { allocation },
      documents,
      loans: [],
      transactions: [
        ...initial.transactions,
        { ...initial.transactions[0], id: 'remote-save', description: 'Groceries saved on phone' },
      ],
    },
  }))
  await expect(page.getByText('Groceries saved on phone', { exact: true })).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.getByText('Groceries saved on phone', { exact: true })).toBeVisible()
  await expect(page.getByText('Neighbourhood Grocer', { exact: true })).toBeVisible()
})

test('a refresh keeps an open form when another device last viewed a different cycle', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-07-30T10:00:00+08:00') })
  await establishSession(page)
  await mockApi(page)
  await page.route('**/api/realtime-capability', route => route.fulfill({ status: 204 }))

  const bootstrap = page.waitForResponse(response => new URL(response.url()).pathname === '/api/bootstrap' && response.ok())
  await page.goto('/ledger')
  await expect(page.getByText('Neighbourhood Grocer', { exact: true })).toBeVisible()
  const initial = await (await bootstrap).json()
  const [allocation, documents] = await page.evaluate(() => Promise.all(
    ['/api/investments/allocation', '/api/documents/overview'].map(path => fetch(path).then(response => response.json())),
  ))
  // The server answers for the cycle that was asked for but reports the stored selection.
  await page.route('**/api/bootstrap/refresh?*', route => route.fulfill({
    json: {
      ...initial,
      dashboard: { ...initial.dashboard, setting: { ...initial.dashboard.setting, selectedMonth: 'Mar' } },
      investments: { allocation },
      documents,
      loans: [],
      transactions: [{ ...initial.transactions[0], id: 'remote-save', description: 'Groceries saved on phone' }],
    },
  }))

  await openTransactionForm(page)
  const amount = page.getByRole('dialog', { name: 'Add Transaction' }).getByPlaceholder('0.00', { exact: true })
  await amount.fill('12.50')
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.getByText('Groceries saved on phone', { exact: true })).toBeAttached()
  await page.clock.runFor(1_000)
  await expect(amount).toHaveValue('12.50')
  expect(page.url()).not.toContain('month=Mar')
})
