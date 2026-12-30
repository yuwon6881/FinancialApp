// Temporary, side branch only: real browser pictures of the changed screens for review. Runs only
// when REVIEW_SHOTS is set, so the normal visual run skips it.
import { expect, test, type Page } from '@playwright/test'
import { planCategories, planGoals } from './planFixtures'
import { establishSession, mockApi, openTransactionForm, waitForStableLayout } from './visualTestSupport'

test.skip(!process.env.REVIEW_SHOTS, 'Review pictures are drawn on request only.')
test.use({ actionTimeout: 10_000 })
test.skip(() => !/^(mobile|desktop)-(light|dark)$/.test(test.info().project.name), 'Phone and desktop only.')

const phone = () => test.info().project.name.startsWith('mobile')
const keep = async (page: Page, name: string) => {
  await waitForStableLayout(page)
  await page.waitForTimeout(400)
  await expect(page).toHaveScreenshot(name, { fullPage: true, maxDiffPixelRatio: 1 })
}

// When a scene fails, keep what the screen showed instead, so the cause can be seen.
test.afterEach(async ({ page }, info) => {
  if (info.status !== info.expectedStatus) {
    await expect(page).toHaveScreenshot(`failed-${info.title.replace(/\W+/g, '-')}.png`, { fullPage: true, maxDiffPixelRatio: 1, timeout: 5000 }).catch(() => undefined)
  }
})

const draft = (id: string, over: object) => ({
  id, date: '2026-08-02', category: 'Food', ledgerCategory: 'Essentials', accountId: 'account-visual-essentials', ...over,
})
const drafts = [
  draft('d1', { description: 'Weekend market', amount: -42.5 }),
  draft('d2', { description: 'Annual family dinner at the seafood restaurant by the river with everyone', amount: -386.4 }),
  draft('d3', {
    description: 'Transfer Rewards to Growth', category: 'Transfer', ledgerCategory: 'Transfer:Rewards->Growth', amount: 900,
    accountId: 'account-visual-rewards', counterAccountId: 'account-visual-growth',
  }),
  draft('d4', { description: 'Weekend market', amount: -42.5 }),
  draft('d5', { description: 'Side project payment', category: 'Salary', ledgerCategory: 'Essentials', amount: 250 }),
]

test('the draft queue counts its drafts together', async ({ page }) => {
  await establishSession(page)
  await page.addInitScript(value => localStorage.setItem('draft_transactions', JSON.stringify(value)), drafts)
  await mockApi(page, { savingsGoals: planGoals, dashboard: { categories: planCategories } })
  await page.goto('/drafts', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main').getByText('Side project payment')).toBeVisible({ timeout: 30_000 })
  await keep(page, '01-draft-queue.png')
  await page.locator('main').getByRole('button', { name: /^Review / }).last().click()
  await expect(page.getByRole('dialog', { name: 'Edit Draft' })).toBeVisible()
  await keep(page, '02-draft-commitment-tick.png')
})

test('an entry that was cut off is offered again', async ({ page }) => {
  if (phone()) await page.setViewportSize({ width: 390, height: 1100 })
  await establishSession(page)
  await page.addInitScript(value => localStorage.setItem('modal_drafts', JSON.stringify(value)), {
    'ledger-tx-form': {
      editorMode: 'create', description: 'Team lunch at the new place beside the office', amount: '48.90', transactionType: 'outflow',
      category: 'Food', ledgerCategory: 'Essentials', transferSource: 'Essentials', transferTarget: 'Growth', date: '2026-08-02',
      accountId: 'account-visual-essentials',
    },
  })
  await mockApi(page)
  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Neighbourhood Grocer', { exact: true }).first()).toBeVisible({ timeout: 30_000 })
  await openTransactionForm(page)
  await expect(page.getByRole('region', { name: 'Unfinished entry' })).toBeVisible()
  await keep(page, '03-unfinished-entry.png')
})

test('a refused entry can go back to the drafts', async ({ page }) => {
  await establishSession(page)
  await page.addInitScript(value => localStorage.setItem('failed_operations', JSON.stringify(value)), [{
    id: 'op-refused', entity: 'transaction', type: 'add', targetId: 't-refused', createdAt: 1_785_600_000_000, retryCount: 0,
    lastError: 'This account is closed. Choose another account.',
    payload: { id: 't-refused', date: '2026-08-02', description: 'Petrol on the way to Ipoh', category: 'Food', ledgerCategory: 'Essentials', amount: -80, accountId: 'account-visual-essentials' },
  }])
  await mockApi(page)
  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: /1 failed/ }).first().click({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'Edit in drafts' })).toBeVisible()
  await keep(page, '04-refused-entry.png')
})
