import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { disableTransitions, establishSession, mockApi, waitForStableLayout } from './visualTestSupport'

const LONG_MESSAGE = `Cannot read properties of undefined (reading 'setting') at https://financialapp.example/assets/${'VeryLongFileName'.repeat(20)}.js `.repeat(3).trim()

/** Answers one on-demand file the way the host answers for a release it no longer has. */
const loseFile = (page: Page, name: string) =>
  page.route(`**/assets/${name}-*.js`, route => route.fulfill({ status: 404, contentType: 'text/plain', body: 'NOT_FOUND' }))

/** Replaces one on-demand screen with a component that crashes. */
const breakScreen = (page: Page, name: string) =>
  page.route(`**/assets/${name}-*.js`, route => route.fulfill({
    contentType: 'text/javascript',
    body: `export const ${name} = () => { throw new Error(${JSON.stringify(LONG_MESSAGE)}) }`,
  }))

async function expectTidyView(page: Page) {
  await disableTransitions(page)
  await page.getByRole('button', { name: 'Details' }).click()
  const details = page.getByRole('region', { name: 'Error details' })
  await expect(details).toBeVisible()
  await waitForStableLayout(page)

  const width = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, screen: document.documentElement.clientWidth }))
  expect(width.page).toBeLessThanOrEqual(width.screen)
  // However long the message is, it scrolls inside its own box.
  expect((await details.boundingBox())?.height ?? Infinity).toBeLessThanOrEqual(130)

  const alert = page.getByRole('alert')
  const middle = async (locator: ReturnType<Page['locator']>) => {
    const box = (await locator.boundingBox())!
    return box.x + box.width / 2
  }
  const buttons = alert.getByRole('button')
  expect(Math.abs(await middle(alert.getByRole('heading')) - await middle(alert))).toBeLessThanOrEqual(1)
  expect(Math.abs(await middle(buttons.first()) - await middle(alert))).toBeLessThanOrEqual(1)

  const { violations } = await new AxeBuilder({ page }).include('[role="alert"]').analyze()
  expect(violations.map(violation => violation.id)).toEqual([])
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-07-30T10:00:00+08:00'))
  await mockApi(page)
})

test('a crash of the whole app leaves one clear way on', async ({ page }) => {
  await establishSession(page)
  await breakScreen(page, 'AppOverlays')
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('alert').getByRole('button')).toHaveText(['Reload', 'Details'])
  await expectTidyView(page)

  // The same crash straight after a reload: a plain reload has been tried, so it offers more.
  await page.getByRole('button', { name: 'Reload', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Still not working' })).toBeVisible({ timeout: 20_000 })
})

test('a crash of one page keeps the rest of the app, and says so', async ({ page }) => {
  await establishSession(page)
  await breakScreen(page, 'DashboardView')
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'This page ran into a problem' })).toBeVisible({ timeout: 20_000 })
  await expectTidyView(page)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible()
})

test('a page whose file is missing says so in its own place, and opens once the file is back', async ({ page }) => {
  await establishSession(page)
  await loseFile(page, 'DashboardView')
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'This page did not load' })).toBeVisible({ timeout: 20_000 })
  await expectTidyView(page)

  await page.unroute('**/assets/DashboardView-*.js')
  const reloaded = page.waitForEvent('load')
  await page.getByRole('button', { name: 'Try again' }).click()
  await reloaded
  await expect(page.locator('main').getByRole('heading').first()).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('heading', { name: 'This page did not load' })).toHaveCount(0)
})

test('the app opens without the Ask AI file, and Ask AI explains itself', async ({ page }) => {
  await establishSession(page)
  await loseFile(page, 'AiAssistantPanel')
  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Neighbourhood Grocer', { exact: true })).toBeVisible({ timeout: 20_000 })
  await waitForStableLayout(page)

  // Without a worker in charge a reload is the update, and one is enough to know.
  const reloaded = page.waitForEvent('load')
  await page.getByRole('button', { name: 'Ask AI', exact: true }).click()
  await reloaded
  await expect(page.getByText('Neighbourhood Grocer', { exact: true })).toBeVisible({ timeout: 20_000 })
  await waitForStableLayout(page)
  await page.getByRole('button', { name: 'Ask AI', exact: true }).click()
  await expect(page.getByText('That did not load')).toBeVisible()
  await expect(page.getByText('Neighbourhood Grocer', { exact: true })).toBeVisible()
  await expect(page.getByRole('alert').filter({ hasText: 'did not load' }).getByRole('heading')).toHaveCount(0)

  await page.unroute('**/assets/AiAssistantPanel-*.js')
  const loadedAgain = page.waitForEvent('load')
  await page.getByRole('button', { name: 'Reload', exact: true }).click()
  await loadedAgain
  await expect(page.getByText('Neighbourhood Grocer', { exact: true })).toBeVisible({ timeout: 20_000 })
  await waitForStableLayout(page)
  await page.getByRole('button', { name: 'Ask AI', exact: true }).click()
  await expect(page.getByRole('combobox', { name: 'Ask AI', exact: true })).toBeVisible()
})

test('a missing sign-in screen takes the full page and never reloads for ever', async ({ page }) => {
  let loads = 0
  page.on('load', () => { loads += 1 })
  await loseFile(page, 'LoginView')
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'FinancialApp did not load' })).toBeVisible({ timeout: 20_000 })
  await expectTidyView(page)
  await page.waitForTimeout(1_500)
  expect(loads).toBeLessThanOrEqual(2)
})
