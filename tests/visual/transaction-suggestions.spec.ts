import { expect, test } from '@playwright/test'
import { establishSession, mockApi, openTransactionForm } from './visualTestSupport'

test('switching to Transfer dismisses AI notes immediately and keeps them closed on return', async ({ page }) => {
  await establishSession(page)
  await mockApi(page)
  await page.route('**/api/categories/suggest-notes', route => route.fulfill({ json: { suggestions: [{ note: 'Coffee at the cafe', reason: 'Clear description' }] } }))
  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  await openTransactionForm(page)
  const form = page.getByRole('dialog')
  await form.getByLabel('Transaction description', { exact: false }).fill('Coffee')
  await form.getByRole('button', { name: 'AI', exact: true }).click()
  const suggestion = page.getByRole('button', { name: /Coffee at the cafe/ })
  await expect(suggestion).toBeVisible()
  await form.getByRole('radio', { name: 'Transfer', exact: true }).click()
  expect(await suggestion.count()).toBe(0)
  await form.getByRole('radio', { name: /Outflow/ }).click()
  await expect(suggestion).toHaveCount(0)
})

test('switching type dismisses focused description autocomplete', async ({ page }) => {
  await establishSession(page)
  await mockApi(page, { autocomplete: [{ description: 'Coffee house', category: 'Food', ledgerCategory: 'Essentials', txType: 'outflow' }] })
  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  await openTransactionForm(page)
  const form = page.getByRole('dialog')
  const description = form.getByLabel('Transaction description', { exact: false })
  await description.fill('Coffee')
  const suggestion = page.locator('[data-suggestion]').filter({ hasText: 'Coffee house' })
  await expect(suggestion).toBeVisible()
  await form.getByRole('radio', { name: 'Transfer', exact: true }).click()
  expect(await suggestion.count()).toBe(0)
  await form.getByRole('radio', { name: /Outflow/ }).click()
  await expect(suggestion).toHaveCount(0)
})

test('suggestion rows are highlighted as one even shape inside their menu', async ({ page }) => {
  await establishSession(page)
  await mockApi(page, { autocomplete: ['Coffee house', 'Coffee beans', 'Coffee cart'].map(description => (
    { description, category: 'Food', ledgerCategory: 'Essentials', txType: 'outflow' as const }
  )) })
  await page.route('**/api/categories/suggest-notes', route => route.fulfill({ json: { suggestions: [
    { note: 'Weekend expense', reason: 'Clearer' }, { note: 'Weekend spending', reason: 'Shorter' },
  ] } }))
  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  await openTransactionForm(page)
  const form = page.getByRole('dialog')
  await form.getByLabel('Transaction description', { exact: false }).fill('Coffee')

  const expectEvenRows = async (rows: ReturnType<typeof page.locator>, count: number) => {
    await expect(rows).toHaveCount(count)
    const shapes = await rows.evaluateAll(elements => elements.map(element => {
      const { borderTopLeftRadius, borderTopRightRadius, borderBottomLeftRadius, borderBottomRightRadius } = getComputedStyle(element)
      const menu = element.parentElement!.getBoundingClientRect()
      const row = element.getBoundingClientRect()
      return {
        radii: [...new Set([borderTopLeftRadius, borderTopRightRadius, borderBottomLeftRadius, borderBottomRightRadius])],
        inset: row.left - menu.left > 4 && menu.right - row.right > 4,
      }
    }))
    expect(shapes).toEqual(Array.from({ length: count }, () => ({ radii: ['10px'], inset: true })))
  }
  await expectEvenRows(page.locator('[data-suggestion]'), 3)
  await form.getByRole('button', { name: 'AI', exact: true }).click()
  await expectEvenRows(page.getByRole('button', { name: /^Weekend/ }), 2)
})
