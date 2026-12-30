import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { establishSession, mockApi, waitForStableLayout } from './visualTestSupport'

const ready = {
  id: 'draft-ready', date: '2026-08-02', description: 'Weekend market', category: 'Food',
  ledgerCategory: 'Essentials', amount: -42.5, accountId: 'account-visual-essentials',
}
// Money out of Stability has to say whether it will be put back.
const unanswered = {
  id: 'draft-unanswered', date: '2026-08-02', description: 'Car repair', category: 'Transport',
  ledgerCategory: 'Stability', amount: -380, accountId: 'account-visual-stability', stabilityReloadIntent: 'Unanswered',
}

async function openDrafts(page: Page, drafts: object[]) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await establishSession(page)
  await page.addInitScript(value => localStorage.setItem('draft_transactions', JSON.stringify(value)), drafts)
  await mockApi(page)
  await page.goto('/drafts', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main').getByText('Car repair')).toBeVisible({ timeout: 15_000 })
  await waitForStableLayout(page)
}

test('one draft shows one title and one Review button', async ({ page }) => {
  await openDrafts(page, [unanswered])
  const main = page.locator('main')

  await expect(main.getByText('Review drafts', { exact: true })).toHaveCount(1)
  await expect(main.getByText('Review', { exact: true })).toHaveCount(1)
  await expect(main.getByRole('region', { name: 'Queue summary' })).toHaveCount(0)
  await expect(main.getByRole('button', { name: /Reorder/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Review Car repair' })).toBeEnabled()

  const { violations } = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(violations.map(violation => `${violation.id}: ${violation.nodes[0]?.target}`)).toEqual([])
  await expect(page).toHaveScreenshot('drafts-one.png')

  if (test.info().project.name.startsWith('mobile')) await main.getByText('Car repair').click()
  else await page.getByRole('button', { name: 'Review Car repair' }).click()
  await expect(page.getByRole('dialog', { name: 'Edit Draft' })).toBeVisible()
})

test('several drafts add a summary and an order, and still one Review button', async ({ page }) => {
  await openDrafts(page, [ready, unanswered])
  const main = page.locator('main')

  await expect(main.getByRole('region', { name: 'Queue summary' }).getByText(/422\.50/)).toBeVisible()
  await expect(main.getByRole('button', { name: /Reorder/ })).toHaveCount(2)
  await expect(main.getByText('Review', { exact: true })).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Review Car repair' })).toBeEnabled()
  await expect(page).toHaveScreenshot('drafts-queue.png')
})
