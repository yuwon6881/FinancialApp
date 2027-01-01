import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { establishSession, mockApi, waitForStableLayout } from './visualTestSupport'

const CATEGORIES = [
  ['Transport', 310.4], ['Housing', 1450], ['Food', 842.15], ['Health', 129.9], ['Utilities', 386.7],
  ['Entertainment', 95], ['Hobbies', 60.2], ['Stationery', 4.5],
] as const
const breakdown = CATEGORIES.map(([category, amount]) => ({ category, amount }))
const limit = (category: string, spent: number, max: number, status: string) => ({
  category, spent, limit: max, remaining: max - spent, percentUsed: spent / max, projectedSpend: spent * 1.2, status,
})
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul']
const bucket = (name: string, allocation: number, budget: number, income: number, spent: number) => ({
  id: name.toLowerCase(), name, allocation, target: income, incomeAllocated: income, budget, spent,
  netChange: income - spent, remaining: budget + income - spent,
  accounts: [{ id: `${name}-1`, name: `${name} savings`, remaining: budget + income - spent, isArchived: false }],
})
const bill = (index: number, isPaid: boolean) => ({
  id: `occ-${index}`, recurringPaymentId: `bill-${index}`, name: `Bill ${index}`, amount: 40 + index, scheduledAmount: 40 + index,
  category: 'Bills', ledgerCategory: 'Essentials', dueDate: `2026-08-0${index + 1}`, isPaid, isDiscarded: false,
  status: isPaid ? 'Paid' : 'Pending',
})

async function openInsights(page: Page, search = '') {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.clock.install({ time: new Date('2026-08-09T10:00:00+08:00') })
  await establishSession(page)
  await mockApi(page, {
    insights: { last6CategoryBreakdown: breakdown.slice(0, 3) },
    dashboard: {
      categories: [
        bucket('Essentials', 0.5, 120.5, 3250, 2874.35), bucket('Growth', 0.2, 18_400, 1300, 0),
        bucket('Stability', 0.2, 9_100, 1300, 0), bucket('Rewards', 0.1, 610, 650, 404.5),
      ],
      monthlyCategoryBreakdown: breakdown,
      categoryLimitProgress: [
        limit('Food', 842.15, 800, 'Exceeded'), limit('Transport', 310.4, 350, 'Watch'),
        limit('Entertainment', 95, 300, 'OnTrack'), limit('Health', 129.9, 400, 'OnTrack'), limit('Hobbies', 60.2, 200, 'OnTrack'),
      ],
      trendPoints: months.map((month, index) => {
        const growth = 12_600 + index * 1_180 - (index === 4 ? 900 : 0)
        return {
          month, cycleKey: `2026-0${index + 1}`, balance: growth,
          balances: { Essentials: [900, 640, 210, -85.4, 120, 480, 496.15][index], Growth: growth, Stability: 8_200 + index * 320, Rewards: 700 - index * 45 },
        }
      }),
      activeRecurringPayments: Array.from({ length: 7 }, (_, index) => bill(index, index < 5)),
      cycleSummaryInsights: {
        transactionCount: 41, noSpendDays: 3, avgDailySpend: 252.22, largestExpenseAmount: 1450,
        largestExpenseDescription: 'Rent', cycleLengthDays: 31, committedSpend: 0, discretionarySpend: 0,
      },
    },
  })
  await page.goto(`/insights?month=Jul&year=2026${search}`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'Insights', level: 1 })).toBeVisible()
  await waitForStableLayout(page)
}

const width = () => test.info().project.use.viewport?.width ?? 0
const sections = (page: Page) => page.getByRole('navigation', { name: 'Insights sections' })

for (const [section, search] of [['overview', ''], ['spending', '&section=spending'], ['trends', '&section=trends']] as const) {
  test(`Insights ${section} is short, accessible and stays inside the screen`, async ({ page }) => {
    await openInsights(page, search)

    await expect(sections(page).locator('[aria-current="page"]')).toHaveText(new RegExp(section, 'i'))
    const size = await page.evaluate(() => ({
      height: document.documentElement.scrollHeight,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }))
    expect(size.overflow).toBeLessThanOrEqual(1)
    // "About two phone screens"; the page used to run to nearly five.
    if (width() < 640) expect(size.height).toBeLessThanOrEqual(844 * 2.3)

    const { violations } = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze()
    expect(violations.map(violation => `${violation.id}: ${violation.nodes[0]?.target}`)).toEqual([])
    await expect(page).toHaveScreenshot(`insights-${section}.png`, { fullPage: true })
  })
}

test('Trends shows whichever bucket is picked, and both choices fit their labels', async ({ page }) => {
  await openInsights(page, '&section=trends')
  const picker = page.getByRole('group', { name: 'Bucket' })
  for (const group of [picker, page.getByRole('group', { name: 'Trend range' })]) {
    for (const option of await group.getByRole('button').all()) {
      // The space left around each label: even on both sides, and never squeezed to nothing.
      const gap = await option.evaluate(element => {
        const range = document.createRange()
        range.selectNodeContents(element)
        const text = range.getBoundingClientRect()
        const box = element.getBoundingClientRect()
        return { left: text.left - box.left, right: box.right - text.right }
      })
      expect(Math.min(gap.left, gap.right), await option.innerText()).toBeGreaterThanOrEqual(8)
      expect(Math.abs(gap.left - gap.right)).toBeLessThanOrEqual(1.5)
    }
  }
  await picker.getByRole('button', { name: 'Essentials' }).click()
  await expect(page.getByRole('region', { name: 'Essentials over time' }).getByRole('img', { name: /^Essentials balance over the full year/ })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Month by month' }).getByText(/85/)).toBeVisible()
  await waitForStableLayout(page)
  await expect(page).toHaveScreenshot('insights-trends-essentials.png', { fullPage: true })
})

test('the section is part of the address, so Back returns to it', async ({ page }) => {
  await openInsights(page)
  await sections(page).getByRole('button', { name: 'Spending' }).click()
  await expect(page).toHaveURL(/section=spending/)
  await expect(page.getByRole('heading', { name: 'Where it went' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Net this cycle' })).toHaveCount(0)

  await sections(page).getByRole('button', { name: 'Trends' }).click()
  await expect(page.getByRole('region', { name: 'Month by month' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Where it went' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Net this cycle' })).toBeVisible()
  await expect(page).not.toHaveURL(/section=/)
})

test('a category-limit link opens Spending on that category and stays there', async ({ page }) => {
  await openInsights(page, '&focus=category-limits&focusCategory=Hobbies')
  const card = page.locator('#report-category-limit-Hobbies')
  await expect(card).toBeInViewport()
  await page.clock.runFor(4_000)
  await expect(page).toHaveURL(/section=spending/)
  await expect(page).not.toHaveURL(/focus/)
  await expect(card).toBeVisible()
})

test('a bucket opens in place at every width, and bills are one line', async ({ page }) => {
  await openInsights(page)
  await expect(page.getByRole('button', { name: 'Bills 5 of 7 paid' })).toBeVisible()

  const essentials = page.getByTestId('bucket-essentials')
  await expect(essentials.getByText('Carried over')).toBeHidden()
  await essentials.getByRole('button', { name: 'Essentials details' }).click()
  await expect(essentials.getByText('Carried over')).toBeVisible()
  const spill = await essentials.evaluate(element => element.scrollWidth - element.clientWidth)
  expect(spill).toBeLessThanOrEqual(1)

  // Every action of the open row ends at the same trailing edge.
  const action = (await essentials.getByRole('button', { name: 'View account breakdown for Essentials' }).boundingBox())!
  const row = (await essentials.boundingBox())!
  expect(row.x + row.width - action.x - action.width).toBeLessThanOrEqual(21)

  await page.getByRole('button', { name: 'Bills 5 of 7 paid' }).click()
  await expect(page).toHaveURL(/\/plan\/bills/)
})

test('the last finished cycle can be summed up again while the next one runs', async ({ page }) => {
  await openInsights(page)
  await page.getByRole('button', { name: 'View last cycle summary' }).click()
  const recap = page.getByRole('dialog', { name: 'Cycle summary' })
  await expect(recap).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(recap).toBeHidden()
  // It closes back onto the cycle being viewed.
  await expect(page).toHaveURL(/month=Jul/)
})
