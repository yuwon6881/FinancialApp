import { expect, test, type Page } from '@playwright/test'
import type { InvestmentAllocationOverview, InvestmentPlan } from '../../src/types'
import { establishSession, FIRST_LOAD, mockApi, waitForStableLayout } from './visualTestSupport'

/** Two groups and twelve investments, more than the list shows at once. */
async function openPlan(page: Page) {
  const overview: InvestmentAllocationOverview = {
    status: 'OnTrack', appCurrency: 'MYR',
    plan: {
      groups: [['shares', 'Shares', 80], ['bonds', 'Bonds', 20]]
        .map(([key, label, targetPercentage]) => ({ key: String(key), label: String(label), targetPercentage: Number(targetPercentage), forecastClass: null })),
      groupingEnabled: true, targetsEnabled: true, watchDrift: 3, alertDrift: 5,
    },
    assignments: Array.from({ length: 12 }, (_, order) => ({
      instrumentId: `a771aff3-5101-4a98-8a5e-9e72bbf119${10 + order}`, symbol: `FUND${order + 1}`, name: `Fund number ${order + 1}`, order, sleeve: 'shares',
    })),
    sleeves: [], recommendations: [], incompleteReasons: [],
    freshness: { isStale: false, hasMissingData: false, maxAgeMinutes: 60, staleInputs: [] },
  }
  const saved: { order: string[]; plan?: InvestmentPlan } = { order: [] }
  await establishSession(page)
  await mockApi(page)
  await page.route('**/api/investments/allocation', route => route.fulfill({ json: overview }))
  await page.route('**/api/investments/allocation/plan', route => {
    saved.plan = overview.plan = route.request().postDataJSON() as InvestmentPlan
    return route.fulfill({ json: overview.plan })
  })
  await page.route('**/api/investments/allocation/order', route => {
    const { instrumentIds } = route.request().postDataJSON() as { instrumentIds: string[] }
    overview.assignments = instrumentIds.map((id, order) => ({ ...overview.assignments.find(item => item.instrumentId === id)!, order }))
    saved.order = overview.assignments.map(item => item.symbol)
    return route.fulfill({ status: 204 })
  })
  await page.goto('/settings?section=investment-plan', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('button', { name: /^Reorder FUND1\./ })).toBeVisible(FIRST_LOAD)
  await waitForStableLayout(page)
  return saved
}

const handle = (page: Page, symbol: string) => page.getByRole('button', { name: new RegExp(`^Reorder ${symbol}\\.`) })
const symbols = (count: number) => Array.from({ length: count }, (_, index) => `FUND${index + 1}`)

test('a row dragged after scrolling the list lands where it is dropped', async ({ page }) => {
  const saved = await openPlan(page)
  await handle(page, 'FUND12').scrollIntoViewIfNeeded()
  await waitForStableLayout(page)
  const from = (await handle(page, 'FUND11').boundingBox())!
  const to = (await handle(page, 'FUND10').boundingBox())!
  const x = from.x + from.width / 2
  const step = from.y - to.y
  await page.mouse.move(x, from.y + from.height / 2)
  await page.mouse.down()
  for (let part = 1; part <= 12; part += 1) {
    await page.mouse.move(x, from.y + from.height / 2 - (step * 0.9 * part) / 12)
    await page.waitForTimeout(16)
  }
  await page.waitForTimeout(200)
  // The row is still under the pointer that holds it.
  const held = (await handle(page, 'FUND11').boundingBox())!
  expect(Math.abs(held.y - (from.y - step * 0.9))).toBeLessThan(6)
  await page.mouse.up()
  await expect.poll(() => saved.order).toEqual([...symbols(9), 'FUND11', 'FUND10', 'FUND12'])
})

test('the arrow keys carry a row several places without losing it', async ({ page }) => {
  const saved = await openPlan(page)
  await handle(page, 'FUND1').focus()
  for (let press = 0; press < 3; press += 1) await page.keyboard.press('ArrowDown')
  await expect(handle(page, 'FUND1')).toBeFocused()
  await expect(handle(page, 'FUND1')).toHaveAccessibleName(/Position 4 of 12/)
  await expect.poll(() => saved.order).toEqual(['FUND2', 'FUND3', 'FUND4', 'FUND1', ...symbols(12).slice(4)])
})

test('a group is renamed where it stands and keeps everything in it', async ({ page }) => {
  const saved = await openPlan(page)
  const groups = page.getByRole('region', { name: 'Investment groups' })
  const [rename, remove] = [groups.getByRole('button', { name: 'Rename Shares group' }), groups.getByRole('button', { name: 'Remove Shares group' })]
  const [left, right] = [(await rename.boundingBox())!, (await remove.boundingBox())!]
  const target = page.viewportSize()!.width < 1024 ? 44 : 36
  for (const box of [left, right]) expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(target)
  expect(left.x + left.width).toBeLessThanOrEqual(right.x + 0.5)

  await rename.click()
  await expect(groups.getByRole('textbox', { name: 'Group name' })).toBeFocused()
  await groups.getByRole('textbox', { name: 'Group name' }).fill('World shares')
  await page.keyboard.press('Enter')
  await expect(groups.getByRole('button', { name: 'Rename World shares group' })).toBeFocused()
  await expect(groups.getByText('12 investments')).toBeVisible()
  await page.getByRole('button', { name: 'Save plan' }).click()
  await expect.poll(() => saved.plan?.groups?.map(group => [group.key, group.label, group.targetPercentage]))
    .toEqual([['shares', 'World shares', 80], ['bonds', 'Bonds', 20]])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
})
