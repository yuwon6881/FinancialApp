// Temporary, side branch only: real browser pictures for review. Runs only when REVIEW_SHOTS is set.
import { expect, test, type Page } from '@playwright/test'
import { establishSession, mockApi, waitForStableLayout } from './visualTestSupport'

test.skip(!process.env.REVIEW_SHOTS, 'Review pictures are drawn on request only.')
test.use({ actionTimeout: 10_000 })
const MESSAGE = 'Failed to fetch dynamically imported module: https://financialapp-ecru.vercel.app/assets/AiAssistantPanel-387M2Ct1.js'
const lose = (page: Page, name: string) =>
  page.route(`**/assets/${name}-*.js`, route => route.fulfill({ status: 404, contentType: 'text/plain', body: 'NOT_FOUND' }))
const crash = (page: Page, name: string) =>
  page.route(`**/assets/${name}-*.js`, route => route.fulfill({
    contentType: 'text/javascript',
    body: `export const ${name} = () => { throw new TypeError("Cannot read properties of undefined (reading 'essentialsAlloc')") }`,
  }))
const holdUpdate = (page: Page) => page.addInitScript(() => {
  const never = new Promise(() => undefined)
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: Object.assign(new EventTarget(), {
    controller: {}, ready: never, getRegistration: () => never, register: () => never,
  }) })
})
const shot = async (page: Page, name: string) => {
  await waitForStableLayout(page)
  await page.waitForTimeout(400)
  await expect(page).toHaveScreenshot(`${name}.png`, { maxDiffPixelRatio: 1 })
}
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-07-30T10:00:00+08:00'))
  await mockApi(page)
})
test.afterEach(async ({ page }, info) => {
  if (info.status !== info.expectedStatus) {
    await expect(page).toHaveScreenshot(`failed-${info.title.replace(/\W+/g, '-')}.png`, { fullPage: true, maxDiffPixelRatio: 1, timeout: 5000 }).catch(() => undefined)
  }
})
test('whole app', async ({ page }) => {
  await establishSession(page)
  await crash(page, 'AppOverlays')
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible({ timeout: 20_000 })
  await shot(page, '01-whole-app')
  await page.getByRole('button', { name: 'Details' }).click()
  await shot(page, '02-whole-app-details')
  await page.getByRole('button', { name: 'Reload', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Still not working' })).toBeVisible({ timeout: 20_000 })
  await shot(page, '03-after-a-reload')
})
test('updating', async ({ page }) => {
  await holdUpdate(page)
  await establishSession(page)
  await crash(page, 'AppOverlays')
  await page.route('**/assets/AppOverlays-*.js', route => route.fulfill({
    contentType: 'text/javascript', body: `export const AppOverlays = () => { throw new TypeError(${JSON.stringify(MESSAGE)}) }`,
  }))
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'Updating FinancialApp' })).toBeVisible({ timeout: 20_000 })
  await shot(page, '04-updating')
})
test('did not load', async ({ page }) => {
  await lose(page, 'LoginView')
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'FinancialApp did not load' })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Details' }).click()
  await shot(page, '05-did-not-load-details')
})
test('one page', async ({ page }) => {
  await establishSession(page)
  await crash(page, 'DashboardView')
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'This page ran into a problem' })).toBeVisible({ timeout: 20_000 })
  await shot(page, '06-one-page')
  await page.getByRole('button', { name: 'Details' }).click()
  await shot(page, '07-one-page-details')
})
test('one page updating', async ({ page }) => {
  await holdUpdate(page)
  await establishSession(page)
  await lose(page, 'DashboardView')
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'Updating FinancialApp' })).toBeVisible({ timeout: 20_000 })
  await shot(page, '08-one-page-updating')
})
test('ask ai missing', async ({ page }) => {
  await establishSession(page)
  await lose(page, 'AiAssistantPanel')
  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Neighbourhood Grocer', { exact: true })).toBeVisible({ timeout: 20_000 })
  await waitForStableLayout(page)
  const reloaded = page.waitForEvent('load')
  await page.getByRole('button', { name: 'Ask AI', exact: true }).click()
  await reloaded
  await expect(page.getByText('Neighbourhood Grocer', { exact: true })).toBeVisible({ timeout: 20_000 })
  await waitForStableLayout(page)
  await page.getByRole('button', { name: 'Ask AI', exact: true }).click()
  await expect(page.getByText('That did not load')).toBeVisible()
  await shot(page, '09-ask-ai-missing')
})
