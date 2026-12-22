import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { planCategories, planForecast, planGoals } from './planFixtures'
import { disableTransitions, establishSession, FIRST_LOAD, hideFloatingBars, mockApi, stabilityRecoveryFixture, waitForStableLayout } from './visualTestSupport'

// The route-level baselines have no commitments and an empty forecast. These fill both pages with
// the states they exist for: money held in two buckets, a finished goal, and a bucket running short.

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-08-02T12:00:00+08:00'))
  await establishSession(page)
})

const pageOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

test('Commitments groups goals under the bucket holding their money', async ({ page }) => {
  await mockApi(page, { savingsGoals: planGoals, dashboard: { categories: planCategories } })
  await page.goto('/plan/commitments', { waitUntil: 'domcontentloaded' })

  const panel = page.locator('#commitments-rewards-panel-commitments')
  const essentials = panel.getByRole('region', { name: 'Essentials' })
  const rewards = panel.getByRole('region', { name: 'Rewards' })
  await expect(essentials.getByRole('heading', { name: 'Road tax and insurance' })).toBeVisible(FIRST_LOAD)
  await expect(rewards.getByRole('heading', { name: 'Tokyo trip' })).toBeVisible()
  await expect(rewards.getByText('Ready to use')).toBeVisible()
  await waitForStableLayout(page)

  // The bucket's name is never covered by its own action, however narrow the page.
  for (const bucket of [essentials, rewards]) {
    const name = (await bucket.getByRole('heading', { level: 3 }).boundingBox())!
    const action = (await bucket.getByRole('button', { name: /^Set aside/ }).boundingBox())!
    expect(action.y >= name.y + name.height || action.x >= name.x + name.width).toBe(true)
  }
  // The page's own action closes the title line on the content edge, at every width.
  const add = (await page.getByRole('button', { name: 'Add commitment' }).boundingBox())!
  const content = (await panel.boundingBox())!
  expect(Math.abs((add.x + add.width) - (content.x + content.width))).toBeLessThanOrEqual(1)
  expect(await pageOverflow(page)).toBeLessThanOrEqual(1)
  await hideFloatingBars(page)
  await expect(panel).toHaveScreenshot('plan-commitments.png')
})

test('Plan sections fit the window and return to the page last used in a group', async ({ page }) => {
  await mockApi(page, { stabilityRecovery: stabilityRecoveryFixture })
  await page.goto('/plan/rewards', { waitUntil: 'domcontentloaded' })
  const sections = page.getByRole('navigation', { name: 'Plan sections' })
  const savings = page.getByRole('navigation', { name: 'Savings pages' })
  await expect(savings.getByRole('button', { name: 'Rewards' })).toHaveAttribute('aria-current', 'page', FIRST_LOAD)
  for (const row of [sections, savings]) {
    expect(await row.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
  }

  await sections.getByRole('button', { name: 'Budget' }).click()
  await expect(savings).toHaveCount(0)
  await sections.getByRole('button', { name: 'Savings' }).click()
  await expect(page).toHaveURL(/\/plan\/rewards(\?|$)/)

  // The row outlives the page it opens, so the keyboard stays where it was.
  const fund = savings.getByRole('button', { name: 'Stability fund' })
  await fund.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: /Stability fund/, level: 1 })).toBeVisible()
  await expect(fund).toBeFocused()
})

test('Forecast leads with the answer and charts the bucket that runs short', async ({ page }) => {
  await mockApi(page, { dashboard: { categories: planCategories } })
  await page.route('**/api/forecast/cash-flow', route => route.fulfill({ json: planForecast() }))
  await page.goto('/forecast', { waitUntil: 'domcontentloaded' })

  const outlook = page.getByRole('region', { name: 'Outlook' })
  await expect(outlook.getByRole('heading', { name: 'Essentials goes below zero on 11 Nov 2026' })).toBeVisible(FIRST_LOAD)
  await waitForStableLayout(page)
  await hideFloatingBars(page)
  await expect(outlook).toHaveScreenshot('plan-forecast-total.png')

  await outlook.getByRole('button', { name: /^Essentials/ }).click()
  await expect(outlook.getByText('Essentials on 27 Dec 2026')).toBeVisible()
  await waitForStableLayout(page)
  await expect(outlook).toHaveScreenshot('plan-forecast-essentials.png')
  expect(await pageOverflow(page)).toBeLessThanOrEqual(1)
})

// The theme select once sat short of the edge that the switch and the button under it end on, and
// the two cards beside each other started their headings on different lines.
test('Preferences controls share one trailing edge and one heading line', async ({ page }) => {
  await mockApi(page)
  await page.goto('/settings', { waitUntil: 'domcontentloaded' })
  const card = page.getByRole('region', { name: 'App Preferences' })
  await expect(card).toBeVisible(FIRST_LOAD)
  await waitForStableLayout(page)

  const right = async (locator: ReturnType<Page['locator']>) => {
    const box = (await locator.boundingBox())!
    return box.x + box.width
  }
  const edges = [
    await right(card.getByRole('combobox', { name: 'Theme' })),
    await right(card.getByRole('switch', { name: /Sensitive mode/ }).locator('span[aria-hidden="true"]').first()),
    await right(card.getByRole('button', { name: 'Clear local data' })),
  ]
  expect(Math.max(...edges) - Math.min(...edges)).toBeLessThanOrEqual(1)

  const headings = [card.getByRole('heading'), page.getByRole('region', { name: 'Notifications' }).getByRole('heading', { level: 3 })]
  const [preferences, notifications] = [(await headings[0].boundingBox())!, (await headings[1].boundingBox())!]
  // Side by side on wide screens, stacked on narrow ones.
  if (notifications.x > preferences.x + preferences.width) expect(Math.abs(preferences.y - notifications.y)).toBeLessThanOrEqual(1)
  else expect(Math.abs(preferences.x - notifications.x)).toBeLessThanOrEqual(1)
  await hideFloatingBars(page)
  await expect(card).toHaveScreenshot('plan-app-preferences.png')
})

// The route sweep in accessibility.spec.ts sees these pages empty; every chart, meter and schedule
// on them only exists once there is money to show.
test('Plan pages with money on them have no serious or critical axe violations', async ({ page }) => {
  await mockApi(page, { savingsGoals: planGoals, dashboard: { categories: planCategories }, stabilityRecovery: stabilityRecoveryFixture })
  await page.route('**/api/forecast/cash-flow', route => route.fulfill({ json: planForecast() }))
  const ready: Record<string, () => ReturnType<Page['locator']>> = {
    '/forecast': () => page.getByRole('region', { name: 'Outlook' }).getByRole('heading', { name: 'Essentials goes below zero on 11 Nov 2026' }),
    '/plan/commitments': () => page.getByRole('heading', { name: 'Tokyo trip' }),
    '/plan/stability-fund': () => page.getByRole('table', { name: 'Payments ahead' }),
  }
  const findings: string[] = []
  for (const [route, content] of Object.entries(ready)) {
    await page.goto(route, { waitUntil: 'domcontentloaded' })
    await disableTransitions(page)
    await expect(content()).toBeVisible(FIRST_LOAD)
    await waitForStableLayout(page)
    const { violations } = await new AxeBuilder({ page }).analyze()
    for (const violation of violations) {
      if (violation.impact !== 'serious' && violation.impact !== 'critical') continue
      findings.push(`${route} [${violation.impact}] ${violation.id}: ${violation.nodes.map(node => node.target.join(' ')).join(' | ')}`)
    }
  }
  expect(findings, 'blocking accessibility violations').toEqual([])
})
