import { expect, test } from '@playwright/test'
import { establishSession, mockApi, waitForStableLayout } from './visualTestSupport'

// A portfolio holding a US fund while the app counts in ringgit. Every app-currency figure is the
// fund's own figure at today's rate (4.5), and the per-currency list shows the dollars untouched.
const summary = {
  growthLedgerBalance: 1000,
  growthContributions: 1000,
  netDeposits: 990,
  marketValue: 990,
  costBasis: 900,
  unrealisedProfitLoss: 90,
  unrealisedPercent: 10,
  realisedProfitLoss: 0,
  netDividends: 0,
  dailyChange: 9,
  cashValue: 90,
  totalValue: 1080,
  currencies: [
    {
      currency: 'USD', rateToAppCurrency: 4.5, rateDate: '2026-11-13', marketValue: 220, cashValue: 20,
      totalValue: 240, netDeposits: 220, costBasis: 200, unrealisedProfitLoss: 20, unrealisedPercent: 10,
      realisedProfitLoss: 0, netDividends: 0, dailyChange: 2,
    },
  ],
}

const holding = {
  accountId: 'broker', accountName: 'Broker', instrumentId: 'voo', symbol: 'VOO', name: 'Vanguard S&P 500 ETF',
  type: 'ETF', currency: 'USD', units: 2, averageCostNative: 100, latestPriceNative: 110,
  costBasisNative: 200, valueNative: 220, dailyChangeNative: 2, unrealisedProfitLossNative: 20,
  realisedProfitLossNative: 0, netDividendsNative: 0,
  valueApp: 990, dailyChangeApp: 9, unrealisedProfitLossApp: 90, unrealisedPercent: 10,
  realisedProfitLossApp: 0, netDividendsApp: 0, priceDate: '2026-11-13', fxIncomplete: false,
  fxRate: 4.5, fxDate: '2026-11-13', fxSource: 'Test direct', priceSource: 'Test daily close', valuationAsOf: '2026-11-13',
}

test('foreign holdings read in their own currency, converted only at today’s rate', async ({ page }) => {
  await mockApi(page, { investmentPortfolio: {
    summary,
    holdings: [holding],
    accounts: [{ id: 'broker', name: 'Broker', baseCurrency: 'USD', isArchived: false, canDelete: false, canArchive: false }],
    instruments: [{ id: 'voo', symbol: 'VOO', name: 'Vanguard S&P 500 ETF', type: 'ETF', currency: 'USD', isCustom: false, isArchived: false }],
    cashBalances: [{ accountId: 'broker', accountName: 'Broker', currency: 'USD', amount: 20, amountApp: 90 }],
  } })
  // Registered after mockApi so it wins: the shared mock has no per-fund price history.
  await page.route('**/investments/instruments/voo/history**', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      instrumentId: 'voo', symbol: 'VOO', name: 'Vanguard S&P 500 ETF', currency: 'USD', units: 2,
      averageCostNative: 100, latestPriceNative: 110, firstBoughtOn: '2026-07-03',
      points: [{ date: '2026-07-03', price: 100 }, { date: '2026-09-01', price: 104 }, { date: '2026-11-13', price: 110 }],
    }),
  }))
  await establishSession(page)
  await page.goto('/investments', { waitUntil: 'domcontentloaded' })
  await waitForStableLayout(page)

  await expect(page.getByText('From currency')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  const hero = page.getByRole('region', { name: 'Investment summary' })
  // Worth 1,080 after sending 990, and up 9 since the last price.
  await expect(hero.locator('dl')).toHaveText(/Total gain\s*\+RM\s?90\.00\s*Latest move\s*\+RM\s?9\.00/)
  await expect(hero.getByRole('button', { name: 'Manage cash' })).toBeVisible()
  // The "?" keeps its full target without stretching the label's line or drifting away from it.
  const spacing = await hero.getByRole('button', { name: 'What is portfolio value?' }).evaluate(button => {
    const label = button.parentElement!.querySelector('h2')!.getBoundingClientRect()
    return {
      gap: button.querySelector('svg')!.getBoundingClientRect().left - label.right,
      extraHeight: button.parentElement!.getBoundingClientRect().height - label.height,
    }
  })
  expect(spacing.gap).toBeLessThanOrEqual(8)
  expect(spacing.extraHeight).toBeLessThanOrEqual(1)
  // Centre the card in the viewport so the floating phone navigation stays outside the crop.
  await hero.evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await expect(hero).toHaveScreenshot('investment-summary.png')

  await hero.getByRole('button', { name: 'Cost, cash and earnings' }).click()
  const breakdown = page.getByRole('dialog', { name: 'Portfolio breakdown' })
  const cash = breakdown.getByRole('region', { name: 'Available cash' })
  await expect(cash.getByTestId('available-cash-total')).toHaveText(/RM\s?90\.00/)
  await expect(cash.getByRole('listitem')).toContainText([/US Dollar\s*\$\s?20\.00\s*≈ RM\s?90\.00/])
  await expect(breakdown.getByText(/\+RM\s?90\.00 · \+10\.0%/)).toBeVisible()
  const currencies = breakdown.getByRole('list', { name: 'Each currency' })
  await expect(currencies).toContainText('1 USD = 4.5 MYR today')
  await expect(currencies).toContainText(/\$\s?240\.00/)
  await expect(currencies).toContainText('+10.0% on paper')
  await expect(breakdown.getByRole('region', { name: 'Other currencies' })).toContainText('never counted as a gain or loss')
  await page.keyboard.press('Escape')
  await expect(breakdown).toBeHidden()

  // The one mix chart counts cash too; a fund inside it opens its own details.
  const mix = page.getByRole('region', { name: /^Your mix/ })
  await mix.getByRole('combobox', { name: 'Split the mix' }).click()
  await page.getByRole('option', { name: 'By currency' }).click()
  await expect(mix.getByRole('list', { name: 'Your mix by currency' }).locator('> li')).toHaveText([/USD\s*100\.0%\s*RM\s?1,080\.00/])

  const holdingHistoryRequest = page.waitForRequest(request => request.url().includes('/instruments/voo/history'))
  await mix.getByRole('button', { name: 'USD: 1 fund' }).click()
  await mix.getByRole('list', { name: 'Inside USD' }).getByRole('button', { name: /VOO/ }).click()
  expect(new URL((await holdingHistoryRequest).url()).searchParams.get('accountId')).toBe('broker')
  const sheet = page.getByRole('dialog', { name: 'Details for VOO' })
  await expect(sheet).toBeVisible()
  await expect(sheet).toContainText(/About RM\s?990\.00 at today’s rate/)
  await expect(sheet).toContainText('the exchange rate never moves it')
  await expect(sheet.getByText(/\+\$\s?20\.00 · 10\.0%/)).toBeVisible()
  await sheet.getByText('How this was worked out', { exact: true }).click()
  await expect(sheet.getByText(/2 × 110 USD = \$\s?220\.00/)).toBeVisible()
  await expect(sheet.getByText(/\$\s?220\.00 × 4\.5 = RM\s?990\.00/)).toBeVisible()
})
