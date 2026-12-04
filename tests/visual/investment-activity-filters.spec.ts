import { expect, test } from '@playwright/test'
import { establishSession, mockApi, waitForStableLayout } from './visualTestSupport'

const portfolio = {
  accounts: [{ id: 'a1', name: 'Broker', baseCurrency: 'USD', isArchived: false }],
  instruments: [{ id: 'i1', symbol: 'VOO', name: 'Vanguard S&P 500', type: 'ETF', currency: 'USD', allocationSleeve: 'USEquity', isCustom: false, isArchived: false }],
  holdings: [],
  summary: { growthLedgerBalance: 0, netDeposits: 0, totalValue: 0 },
}

// The filter row once left Search and Clear all floating beside a half-empty second row of
// filters. Whatever the width, the actions sit on the trailing edge, no higher than the last
// filter row, so nothing is stranded beside empty space.
for (const width of [1024, 1180, 1280, 1366, 1440, 1600, 1920]) {
  test(`activity filter actions stay on the trailing edge at ${width}px`, async ({ page }, testInfo) => {
    test.skip(!testInfo.project.name.startsWith('desktop-light'), 'one theme is enough for a geometry check')
    await page.setViewportSize({ width, height: 900 })
    await mockApi(page, { investmentPortfolio: portfolio })
    await establishSession(page)
    await page.goto('/investments', { waitUntil: 'domcontentloaded' })
    await page.getByRole('tablist', { name: 'Investment views' }).getByRole('tab', { name: 'Activity' }).click()
    await waitForStableLayout(page)

    for (const mode of ['Investments', 'Cash flow']) {
      await page.getByRole('tab', { name: mode, exact: true }).click()
      const search = page.getByRole('button', { name: 'Search', exact: true })
      await expect(search).toBeVisible()
      const geometry = await search.evaluate(button => {
        const grid = button.parentElement!.parentElement!
        const gridBox = grid.getBoundingClientRect()
        const actions = button.parentElement!.getBoundingClientRect()
        const filters = Array.from(grid.children).filter(child => !child.contains(button)).map(child => child.getBoundingClientRect())
        const lastFilterTop = Math.max(...filters.map(box => box.top))
        return { trailingGap: gridBox.right - actions.right, actionsTop: actions.top, lastFilterTop, overflow: document.documentElement.scrollWidth - innerWidth }
      })
      expect(geometry.trailingGap).toBeLessThanOrEqual(1)
      expect(geometry.actionsTop).toBeGreaterThanOrEqual(geometry.lastFilterTop - 4)
      expect(geometry.overflow).toBeLessThanOrEqual(1)
    }
    await page.locator('section[aria-labelledby="activity-title"]').screenshot({ path: testInfo.outputPath(`activity-filters-${width}.png`) })
  })
}
