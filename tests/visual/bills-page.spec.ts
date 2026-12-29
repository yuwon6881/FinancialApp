import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { establishSession, mockApi, waitForStableLayout } from './visualTestSupport'

const NAMES = ['Electricity', 'Internet', 'Phone', 'Rent', 'Gym', 'Streaming', 'Insurance'] as const
const DAYS = [12, 14, 20, 1, 2, 24, 26] as const
const AMOUNTS = [180.4, 129, 58, 1450, 95, 45.9, 210] as const
const PAID = new Set<string>(['Rent', 'Gym'])
const iso = (day: number, month = 8) => `2026-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`

async function openBills(page: Page, options: { reducedMotion?: boolean; whileLoading?: () => Promise<void> } = {}) {
  if (options.reducedMotion !== false) await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.clock.install({ time: new Date('2026-08-09T10:00:00+08:00') })
  await establishSession(page)
  await mockApi(page, {
    recurringPayments: NAMES.map((name, index) => ({
      id: `bill-${name}`, name, amount: AMOUNTS[index], frequency: 'Monthly', category: 'Bills',
      ledgerCategory: index % 2 ? 'Rewards' : 'Essentials', accountId: index % 2 ? 'account-visual-rewards' : 'account-visual-essentials',
      nextDueDate: iso(DAYS[index], PAID.has(name) ? 9 : 8), dueDate: DAYS[index], startDate: iso(DAYS[index], 1),
      active: true, paymentMode: 'Manual',
    })),
    dashboard: {
      activeRecurringPayments: NAMES.map((name, index) => ({
        id: `occ-${name}`, recurringPaymentId: `bill-${name}`, name, amount: AMOUNTS[index], scheduledAmount: AMOUNTS[index],
        category: 'Bills', ledgerCategory: index % 2 ? 'Rewards' : 'Essentials', dueDate: iso(DAYS[index]),
        isPaid: PAID.has(name), isDiscarded: false, status: PAID.has(name) ? 'Paid' : 'Pending',
        paidDate: PAID.has(name) ? iso(DAYS[index]) : null,
      })),
    },
  })
  let release = () => {}
  if (options.whileLoading) {
    const held = new Promise<void>(resolve => { release = resolve })
    await page.route('**/api/**/bootstrap*', async route => { await held; await route.fallback() })
  }
  await page.goto('/plan/bills?month=Jul&year=2026', { waitUntil: 'domcontentloaded' })
  await options.whileLoading?.()
  release()
  await expect(page.locator('#recur-card-bill-Electricity')).toBeVisible()
  await waitForStableLayout(page)
}

const width = () => test.info().project.use.viewport?.width ?? 0
const leftToPay = (page: Page) => page.locator('[data-figure="left-to-pay"]')

test('Bills answers what is left and shows the first bill without scrolling', async ({ page }) => {
  await openBills(page)

  await expect(leftToPay(page)).toHaveText(/623\.30/)
  await expect(page.getByText('2 of 7 paid')).toBeVisible()
  await expect(page.getByRole('button', { name: /Next.*Electricity.*Due in 3 days/ })).toBeVisible()

  const label = (await page.getByRole('heading', { name: 'Left to pay' }).boundingBox())!
  const currency = (await leftToPay(page).locator('.amount-currency').boundingBox())!
  expect(Math.abs(currency.x - label.x)).toBeLessThanOrEqual(1)

  // Everything still to pay sits above what is paid.
  const groups = await page.locator('h2[id^="bill-group-"]').allTextContents()
  expect(groups).toEqual(['Due this week2', 'Later this cycle3', 'Paid this cycle2'])

  // The first bill used to start on a phone's second screen; it must clear the bar that floats there.
  const first = (await page.locator('#recur-card-bill-Internet, #recur-card-bill-Electricity').first().boundingBox())!
  const floor = width() < 640
    ? (await page.getByRole('navigation', { name: 'Primary' }).boundingBox())!.y
    : page.viewportSize()!.height
  expect(first.y + first.height).toBeLessThanOrEqual(floor)

  // Neither the add action nor a lone filter chip takes a line of its own.
  const title = (await page.getByRole('heading', { level: 1 }).boundingBox())!
  const add = (await page.getByRole('button', { name: 'New bill' }).boundingBox())!
  expect(add.y).toBeLessThan(title.y + title.height)
  const chips = await page.getByRole('group', { name: /Filter recurring/ }).getByRole('button').evaluateAll(all =>
    new Set(all.map(chip => Math.round(chip.getBoundingClientRect().top))).size)
  expect(chips).toBeLessThanOrEqual(1)

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  const axe = await new AxeBuilder({ page }).include('#recurring-panel-recurring').analyze()
  expect(axe.violations.filter(item => item.impact === 'serious' || item.impact === 'critical')).toEqual([])
})

test('the loading page leaves the summary the same room above the first bill', async ({ page }) => {
  const top = (selector: string) => page.locator(selector).first().evaluate(element => element.getBoundingClientRect().top)
  let loading = 0
  await openBills(page, {
    whileLoading: async () => {
      await expect(page.getByTestId('recurring-skeleton')).toBeVisible({ timeout: 20_000 })
      loading = await top('[data-skeleton="bill-list"]') - await top('[data-skeleton="bill-summary"]')
    },
  })
  const loaded = await top('#recurring-panel-recurring ul:has(> [id^="recur-card-"])') - await top('section[aria-label="Bills this cycle"]')
  expect(Math.abs(loading - loaded)).toBeLessThanOrEqual(4)
})

test('Bills keeps its shape', async ({ page }) => {
  test.skip(!/^(mobile|medium|desktop)-(light|dark)$/.test(test.info().project.name), 'One picture per tier and theme.')
  await openBills(page)
  await expect(page).toHaveScreenshot('bills-page.png')
})

test('the next bill opens in a sheet at every width', async ({ page }) => {
  await openBills(page)
  await page.getByRole('button', { name: /Next.*Electricity/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Electricity' })
  await expect(sheet).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
})

test('the averages stay one tap away', async ({ page }) => {
  await openBills(page)
  await page.getByRole('button', { name: 'Averages' }).click()
  const sheet = page.getByRole('dialog', { name: 'Bill averages' })
  await expect(sheet.getByText('Monthly average')).toBeVisible()
  await expect(sheet.getByText('7 / 7')).toBeVisible()
  await expect(sheet.getByText('Rent', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await expect(page.getByRole('button', { name: 'Averages' })).toBeFocused()
})

test('phones and tablets filter and sort from one button that says when it is on', async ({ page }) => {
  test.skip(width() >= 1024, 'Wider screens keep the row of chips.')
  await openBills(page)
  await page.getByRole('button', { name: 'Filter and sort', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'Filter and sort' })
  await sheet.getByRole('button', { name: 'Rewards' }).click()
  await sheet.getByRole('button', { name: 'Done' }).click()
  await expect(sheet).toBeHidden()

  const trigger = page.getByRole('button', { name: 'Filter and sort, 1 on' })
  await expect(trigger).toBeFocused()
  await expect(page.locator('#recur-card-bill-Electricity')).toHaveCount(0)
  await expect(page.locator('#recur-card-bill-Internet')).toBeVisible()
  // What is left to pay is about the cycle, not about the filter.
  await expect(leftToPay(page)).toHaveText(/623\.30/)
})

test('paying a bill moves it to Paid at once, before the server has answered', async ({ page }) => {
  test.skip(!['mobile-dark', 'desktop-light'].includes(test.info().project.name), 'One phone and one desktop.')
  await openBills(page, { reducedMotion: false })
  await page.route('**/recurring-payments/*/occurrences/*/settle', route => route.abort('internetdisconnected'))

  const row = page.locator('#recur-card-bill-Electricity')
  await row.getByRole('button', { name: 'Show details for Electricity' }).click()
  await page.getByRole('button', { name: 'Pay Early for Electricity' }).click()
  await page.getByRole('button', { name: /^Pay now/ }).click()

  await expect(leftToPay(page)).toHaveText(/442\.90/)
  await expect(page.getByText('3 of 7 paid')).toBeVisible()
  const paid = page.getByRole('region', { name: /^Paid this cycle/ })
  await expect(paid.getByRole('button', { name: 'Show details for Electricity' })).toBeAttached()
  await expect(row).toHaveCount(1)
})
