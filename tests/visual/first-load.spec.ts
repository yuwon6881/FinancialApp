import { expect, test, type Locator, type Page } from '@playwright/test'
import { establishSession, FIRST_LOAD, mockApi, seedDraftTransaction, waitForStableLayout } from './visualTestSupport'

const OLDER_CYCLE = '/insights?month=Jul&year=2026'

/** Every kind of bar above a page, and none: sections, a row of pages, the cycle picker, Review. */
const PAGES = [
  '/today', '/activity', '/activity/review', '/plan/budget', '/plan/bills', '/plan/loans', '/plan/stability-fund',
  '/plan/commitments', '/plan/rewards', '/wealth/accounts', '/wealth/investments', '/wealth/vault', '/insights',
  '/insights?section=trends', OLDER_CYCLE, '/forecast', '/settings',
]

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.clock.setFixedTime(new Date('2026-08-09T10:00:00+08:00'))
  await establishSession(page)
  await mockApi(page)
})

/** Opens a page and keeps its first figures back until `release`, as a slow first visit would. */
async function openSlowly(page: Page, address: string) {
  const figures = Promise.withResolvers<void>()
  await page.route('**/api/**/bootstrap*', async route => {
    await figures.promise
    await route.fallback()
  })
  await page.goto(address, { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('app-loading-skeleton')).toBeVisible(FIRST_LOAD)
  return figures.resolve
}

/** Where the page itself starts, below the app's bars, the section tabs and the cycle picker. */
async function pageStart(frame: Locator) {
  return frame.evaluate(element => {
    const { left, top, width } = element.lastElementChild!.getBoundingClientRect()
    return { left: Math.round(left), top: Math.round(top), width: Math.round(width) }
  })
}

for (const address of PAGES) {
  test(`${address} does not move when its first figures arrive`, async ({ page }) => {
    if (address.endsWith('review')) await seedDraftTransaction(page)
    // An older cycle carries the way back to the current one, a row of its own on a phone.
    if (address === OLDER_CYCLE) await page.clock.setFixedTime(new Date('2026-11-09T10:00:00+08:00'))
    const release = await openSlowly(page, address)
    await waitForStableLayout(page)
    const loading = await pageStart(page.locator('[data-testid="app-loading-skeleton"] > div').last())

    release()
    const main = page.locator('#main-content > div')
    await expect(main).toBeVisible(FIRST_LOAD)
    // Every late piece of the page, the tabs and the picker among them, has arrived.
    await page.waitForLoadState('networkidle')
    await waitForStableLayout(page)
    const loaded = await pageStart(main)

    expect(Math.abs(loaded.top - loading.top), `${loading.top} to ${loaded.top}`).toBeLessThanOrEqual(2)
    expect({ left: loaded.left, width: loaded.width }).toEqual({ left: loading.left, width: loading.width })
  })
}

test('a folded sidebar leaves the page where it was', async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 1024, 'the sidebar folds on wide screens only')
  await page.addInitScript(() => localStorage.setItem('lumen:sidebar-collapsed', '1'))
  const release = await openSlowly(page, '/today')
  const loading = await pageStart(page.locator('[data-testid="app-loading-skeleton"] > div').last())
  release()
  await expect(page.locator('#main-content > div')).toBeVisible(FIRST_LOAD)
  await waitForStableLayout(page)
  expect((await pageStart(page.locator('#main-content > div'))).left).toBe(loading.left)
})
