import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { establishSession, mockApi, waitForStableLayout } from './visualTestSupport'

const SHARES = 'a1111111111111111111111111111111'
const WORLD = 'b2222222222222222222222222222222'
const BONDS = 'c3333333333333333333333333333333'
const groups = [
  { key: SHARES, label: 'US shares', targetPercentage: 60, forecastClass: null },
  { key: WORLD, label: 'Shares outside the US', targetPercentage: 20, forecastClass: null },
  { key: BONDS, label: 'Bonds', targetPercentage: 20, forecastClass: null },
]
const FUNDS = [
  ['VOO', 'Vanguard S&P 500 ETF', SHARES, 24_300, 3_120, 14.7], ['QQQM', 'Invesco NASDAQ 100 ETF', SHARES, 8_400, 1_260, 17.6],
  ['VXUS', 'Vanguard Total International Stock ETF', WORLD, 7_150, 310, 4.5], ['BND', 'Vanguard Total Bond Market ETF', BONDS, 4_900, -120, -2.4],
  ['SGOV', 'iShares 0-3 Month Treasury Bond ETF', BONDS, 1_250, 18, 1.5],
] as const
const invested = FUNDS.reduce((sum, fund) => sum + fund[3], 0)
const sleeve = (key: string, status: string) => {
  const group = groups.find(item => item.key === key)!
  const value = FUNDS.filter(fund => fund[2] === key).reduce((sum, fund) => sum + fund[3], 0)
  const currentPercentage = value / invested * 100
  return { sleeve: key, label: group.label, targetPercentage: group.targetPercentage, currentPercentage, value, driftPercentagePoints: currentPercentage - group.targetPercentage, status }
}

const portfolio = {
  summary: {
    growthLedgerBalance: 42_000, growthContributions: 42_800, netDeposits: 42_000, marketValue: invested, costBasis: 41_412,
    unrealisedProfitLoss: 4_588, unrealisedPercent: 11.1, realisedProfitLoss: 210.4, netDividends: 386.2, annualReturn: 0.084,
    dailyChange: -86.4, cashValue: 1_240.55, totalValue: invested + 1_240.55,
  },
  accounts: [{ id: 'broker', name: 'Interactive Brokers', baseCurrency: 'USD', isArchived: false }],
  instruments: FUNDS.map(([symbol, name, allocationSleeve]) => ({ id: symbol, symbol, name, type: 'ETF', currency: 'USD', allocationSleeve, isCustom: false, isArchived: false })),
  holdings: FUNDS.map(([symbol, name, , valueApp, gain, percent]) => ({
    accountId: 'broker', accountName: 'Interactive Brokers', instrumentId: symbol, symbol, name, type: 'ETF', currency: 'USD', units: 12.5,
    averageCostNative: 80, latestPriceNative: 92.4, valueNative: valueApp / 4.5, valueApp, dailyChangeApp: 12, unrealisedProfitLossApp: gain, unrealisedPercent: percent, fxIncomplete: false,
  })),
  cashBalances: [{ accountId: 'broker', accountName: 'Interactive Brokers', currency: 'USD', amount: 275.68, amountApp: 1_240.55 }],
  chart: Array.from({ length: 12 }, (_, index) => ({
    date: `2026-${String(5 + Math.floor(index / 4)).padStart(2, '0')}-${String(3 + (index % 4) * 7).padStart(2, '0')}`,
    totalValue: 36_000 + index * 1_020 - (index % 3) * 640, netDeposits: 35_500 + index * 590,
  })),
  allocation: {
    status: 'Watch', appCurrency: 'MYR',
    plan: { groups, groupingEnabled: true, targetsEnabled: true, watchDrift: 3, alertDrift: 15 },
    assignments: [], sleeves: [sleeve(SHARES, 'Watch'), sleeve(WORLD, 'Watch'), sleeve(BONDS, 'Watch')],
    recommendations: [], incompleteReasons: [], investedValue: invested, availableCash: 1_240.55,
    freshness: { isStale: false, hasMissingData: false, maxAgeMinutes: 60, staleInputs: [] },
  },
}

test('Investments answers worth and gain first, charts the mix once, then lists holdings', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await establishSession(page)
  await mockApi(page, { investmentPortfolio: portfolio })
  await page.goto('/investments', { waitUntil: 'domcontentloaded' })
  const hero = page.getByRole('region', { name: 'Investment summary' })
  await expect(hero).toBeVisible({ timeout: 15_000 })
  await waitForStableLayout(page)

  await expect(hero.locator('dl')).toHaveText(/Total gain\s*\+RM\s?5,240\.55\s*Latest move\s*-RM\s?86\.40/)
  await expect(hero.getByRole('region', { name: 'Value over time' })).toBeVisible()
  const mix = page.getByRole('region', { name: /^Your mix/ })
  await expect(mix.getByRole('list', { name: 'Your mix by group' }).getByRole('img')).toHaveCount(3)

  const firstHolding = page.getByRole('region', { name: 'What you hold' }).getByRole('button', { name: /VOO/ })
  const bottom = await firstHolding.evaluate(element => element.getBoundingClientRect().bottom + window.scrollY)
  const width = test.info().project.use.viewport?.width ?? 0
  if (width < 640) expect(bottom, 'the first holding is within two phone screens').toBeLessThanOrEqual(844 * 2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)

  const { violations } = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(violations.map(violation => `${violation.id}: ${violation.nodes[0]?.target}`)).toEqual([])
  await expect(page).toHaveScreenshot('investments-page.png', { fullPage: true })

  // Opening a group pushes nothing sideways, and its funds are full-size targets on touch.
  await mix.getByRole('button', { name: 'US shares: 2 funds' }).click()
  const inside = mix.getByRole('list', { name: 'Inside US shares' })
  await expect(inside.getByRole('button')).toHaveCount(2)
  expect((await inside.getByRole('button').first().boundingBox())!.height).toBeGreaterThanOrEqual(44)
  expect(await mix.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)

  await hero.getByRole('button', { name: 'Cost, cash and earnings' }).click()
  const breakdown = page.getByRole('dialog', { name: 'Portfolio breakdown' })
  await expect(breakdown.getByText('Yearly return', { exact: true })).toBeVisible()
  await waitForStableLayout(page)
  await expect(breakdown).toHaveScreenshot('investments-breakdown.png')
})
