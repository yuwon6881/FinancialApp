import { expect, test } from '@playwright/test'
import { establishSession, mockApi, waitForStableLayout } from './visualTestSupport'

// Enough holdings that What you hold runs well past the first screen.
const instruments = Array.from({ length: 14 }, (_, index) => ({
  id: `i${index}`, symbol: `SYM${index}`, name: `Fund ${index}`, type: 'ETF', currency: 'USD',
  allocationSleeve: 'USEquity', isCustom: false, isArchived: false,
}))
const portfolio = {
  accounts: [{ id: 'a1', name: 'Broker', baseCurrency: 'USD', isArchived: false }],
  instruments,
  holdings: instruments.map(instrument => ({
    accountId: 'a1', accountName: 'Broker', instrumentId: instrument.id, symbol: instrument.symbol, name: instrument.name,
    type: 'ETF', currency: 'USD', units: 1, averageCostNative: 100, latestPrice: 110, marketValueApp: 110, fxIncomplete: false,
  })),
  summary: { growthLedgerBalance: 1540, netDeposits: 1400, totalValue: 1540 },
}

// Runs once per configured project, so compact, medium and expanded, light and dark, all apply.
test('the investment view tabs stay pinned over every card they switch', async ({ page }) => {
  await mockApi(page, { investmentPortfolio: portfolio })
  await establishSession(page)
  await page.goto('/investments', { waitUntil: 'domcontentloaded' })
  await waitForStableLayout(page)

  const tabs = page.getByRole('tablist', { name: 'Investment views' })
  await expect(page.getByText('Your plan, what you hold, charts and tools, as of today.')).toHaveCount(0)

  // Deep inside What you hold, the switch for it is still on screen and not covered.
  await page.getByRole('heading', { name: 'What you hold', exact: true }).evaluate(element => element.scrollIntoView({ block: 'start' }))
  await waitForStableLayout(page)
  const pinned = await tabs.boundingBox()
  expect(pinned).not.toBeNull()
  expect(pinned!.y).toBeGreaterThanOrEqual(0)
  expect(pinned!.y).toBeLessThan(120)
  const history = tabs.getByRole('tab', { name: 'History' })
  const point = await history.boundingBox()
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[role="tab"]')?.textContent, {
    x: point!.x + point!.width / 2, y: point!.y + point!.height / 2,
  })).toBe('History')

  // Switching from there opens the new view at its top, directly under the pinned row.
  await history.click()
  await waitForStableLayout(page)
  const row = await tabs.boundingBox()
  const panel = await page.locator('#investment-view-history-panel').boundingBox()
  expect(Math.abs(row!.y - pinned!.y)).toBeLessThan(1.5)
  expect(panel!.y).toBeGreaterThanOrEqual(row!.y + row!.height - 1)
  expect(panel!.y).toBeLessThan(row!.y + row!.height + 80)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})
