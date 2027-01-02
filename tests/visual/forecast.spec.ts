import { expect, test } from '@playwright/test'
import type { CashFlowForecast, ForecastCycle, ForecastScenario } from '../../src/types'
import { establishSession, mockApi } from './visualTestSupport'

const buckets = (essentials: number, growth = 0, stability = 0, rewards = 0) =>
  ({ Essentials: essentials, Growth: growth, Stability: stability, Rewards: rewards })

function forecastFor(scenario: ForecastScenario): CashFlowForecast {
  const income = scenario.incomePerCycle ?? 0
  const skipped = scenario.skippedBills.includes('gym:2026-12-05')
  const crown = scenario.items.find(item => item.label === 'Tooth crown')
  // The crown is paid in this cycle, so the next one starts from what it left.
  const start = crown ? -800 : 1000
  const december: ForecastCycle = {
    start: '2026-11-28', end: '2026-12-27', label: 'Nov 28th ~ Dec 27th, 2026', isCurrent: false,
    opening: buckets(start, 5000, 9500, 300),
    moneyIn: buckets(income * 0.5, income * 0.25, income * 0.15, income * 0.1),
    moneyOut: buckets(skipped ? 60 : 230),
    closing: buckets(start + income * 0.5 - (skipped ? 60 : 230), 5000 + income * 0.25, 9500 + income * 0.15, 300 + income * 0.1),
    lines: [
      ...(skipped ? [] : [{ date: '2026-12-05', label: 'Gym', bucket: 'Essentials' as const, amount: -170, kind: 'Bill' as const, sourceId: 'gym:2026-12-05' }]),
      { date: '2026-12-05', label: 'Internet', bucket: 'Essentials', amount: -60, kind: 'Bill', sourceId: 'internet:2026-12-05' },
    ],
    shortBuckets: [],
    stabilityTargetReached: false,
  }
  if (december.closing.Essentials < 0) december.shortBuckets = ['Essentials']
  const changed = scenario.items.length > 0 || skipped
  return {
    today: '2026-11-24',
    stabilityTarget: 10000,
    skippedBills: skipped ? [{ date: '2026-12-05', amount: -170, bucket: 'Essentials', label: 'Gym', sourceId: 'gym:2026-12-05' }] : [],
    forecast: {
      cycles: [
        {
          ...december, start: '2026-11-24', end: '2026-11-27', label: 'Rest of this cycle', isCurrent: true, opening: buckets(1000, 5000, 9500, 300),
          moneyIn: buckets(0), moneyOut: buckets(crown ? 1800 : 0),
          closing: buckets(start, 5000, 9500, 300),
          lines: crown ? [{ date: crown.date, label: crown.label, bucket: crown.bucket, amount: crown.amount, kind: 'Scenario', sourceId: crown.id }] : [],
          shortBuckets: crown ? ['Essentials'] : [],
        },
        december,
      ],
      incomeKnown: income > 0,
      everydaySpendingIncluded: false,
      stabilityTargetReachedOn: null,
    },
    lastCycle: { income: 4750, everydaySpending: 820 },
    withoutChanges: changed ? forecastFor({ ...scenario, items: [], skippedBills: [] }).forecast : null,
  }
}

test('Forecast opens from its own shortcut and keeps what-ifs out of the records', async ({ page }, testInfo) => {
  await establishSession(page)
  await mockApi(page)
  const requests: ForecastScenario[] = []
  // Writes are recorded only once the workspace is open; the session heartbeat is not a record.
  const writes: string[] = []
  let recording = false
  page.on('request', request => {
    const url = request.url()
    if (!recording || request.method() === 'GET' || !url.includes('/api/')) return
    if (url.includes('/api/forecast/') || url.includes('/api/auth/sessions/heartbeat')) return
    writes.push(`${request.method()} ${url}`)
  })
  await page.route('**/api/forecast/cash-flow', async route => {
    const scenario = route.request().postDataJSON() as ForecastScenario
    requests.push(scenario)
    await route.fulfill({ json: forecastFor(scenario) })
  })

  await page.goto('/today', { waitUntil: 'domcontentloaded' })
  const forecastShortcut = page.getByRole('button', { name: 'Forecast', exact: true })
  await forecastShortcut.click()
  await expect(page).toHaveURL(/\/forecast(\?|$)/)
  await expect(forecastShortcut).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('heading', { name: 'Forecast', level: 1 })).toBeVisible()
  await expect(page.getByRole('note')).toContainText('without changing your records')
  // The answer and its balances come first; the cycles behind them follow.
  const outlook = page.getByRole('region', { name: 'Outlook' })
  await expect(outlook.getByRole('heading', { name: 'Nothing goes below zero' })).toBeInViewport()
  await expect(outlook.getByRole('button', { name: /^Total/ })).toHaveAttribute('aria-pressed', 'true')
  const cycles = page.getByRole('list', { name: 'Forecast by cycle' })
  await expect(cycles.getByRole('button', { name: /^Rest of this cycle/ })).toBeVisible()
  const december = cycles.getByRole('button', { name: /^28 Nov – 27 Dec|^Nov 28 – Dec 27/ })
  await expect(december).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Everyday spending per cycle' })).toHaveAccessibleDescription(/without bills or loan instalments/)
  // Missing amounts are named in place, and "Add" goes straight to the field.
  await outlook.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Income per cycle' })).toBeFocused()
  await page.getByRole('button', { name: 'Account menu' }).click()
  await expect(page.getByRole('menuitem', { name: 'Forecast' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  recording = true

  await page.getByRole('textbox', { name: 'Income per cycle' }).fill('4000+800')
  await page.getByRole('textbox', { name: 'Income per cycle' }).press('Enter')
  await expect(page.getByRole('textbox', { name: 'Income per cycle' })).toHaveValue('4800.00')
  await expect.poll(() => requests.at(-1)?.incomePerCycle).toBe(4800)

  // What can be changed sits right under the answer on a phone, ahead of the cycles it changes.
  const addWhatIf = page.getByRole('button', { name: 'Add what-if' })
  if (testInfo.project.name.startsWith('mobile')) {
    expect((await addWhatIf.boundingBox())!.y).toBeLessThan((await cycles.boundingBox())!.y)
  }
  await expect(page.getByRole('button', { name: 'Everyday spending per cycle: use last cycle' })).toBeVisible()
  await addWhatIf.click()
  const sheet = page.getByRole('dialog', { name: 'Add a what-if' })
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Tooth crown')
  await sheet.getByRole('textbox', { name: 'Amount (MYR)' }).fill('1800')
  const addToForecast = sheet.getByRole('button', { name: 'Add to forecast' })
  await expect(addToForecast).toBeInViewport({ ratio: 1 })
  if (testInfo.project.name.startsWith('mobile')) {
    await expect.poll(async () => {
      const bounds = await addToForecast.boundingBox()
      return bounds ? bounds.y + bounds.height : Number.POSITIVE_INFINITY
    }).toBeLessThanOrEqual(page.viewportSize()!.height - 8)
  }
  await addToForecast.click()
  await expect.poll(() => requests.at(-1)?.items.map(item => item.label)).toEqual(['Tooth crown'])

  await expect(outlook.getByRole('heading', { name: /^Essentials goes below zero on / })).toBeVisible()
  await expect(outlook.getByText(/than without your changes/)).toBeVisible()
  // A shortfall comes with the move that would cover it, ready to add.
  await outlook.getByRole('button', { name: 'Cover it' }).click()
  const cover = page.getByRole('dialog', { name: 'Cover the shortfall' })
  await expect(cover.getByRole('combobox', { name: 'Move from' })).toContainText('Growth')
  await expect(cover.getByRole('combobox', { name: 'Move to' })).toContainText('Essentials')
  // 800 short after the crown, and the next cycle's 230 in bills before its pay.
  await expect(cover.getByRole('textbox', { name: 'Amount (MYR)' })).toHaveValue('1030.00')
  await cover.getByRole('button', { name: 'Cancel' }).click()
  await expect(cover).toHaveCount(0)
  const rowSizes = () => cycles.getByRole('listitem').evaluateAll(elements => elements.map(({ clientWidth, clientHeight }) => [clientWidth, clientHeight]))
  const beforeSheet = await rowSizes()
  await december.click()
  const cycle = page.getByRole('dialog', { name: /28.*Nov|Nov.*28/ })
  await expect(cycle).toBeVisible()
  const descriptions = cycle.getByRole('listitem').locator('span.block').filter({ hasText: /^(Gym|Internet)$/ })
  await expect(descriptions).toHaveText(['Gym', 'Internet'])
  expect(await rowSizes()).toEqual(beforeSheet)

  await cycle.getByRole('button', { name: 'Skip Gym on 2026-12-05 in this forecast' }).click()
  await expect(cycle.getByText(/· Skipped/)).toBeVisible()
  await expect.poll(() => requests.at(-1)?.skippedBills).toEqual(['gym:2026-12-05'])
  await expect(page.getByText('Updating…')).toHaveCount(0)
  await expect(descriptions).toHaveText(['Gym', 'Internet'])
  const include = cycle.getByRole('button', { name: /Include again: Gym/ })
  await expect(include).toBeFocused()
  await include.click()
  await expect(cycle.getByText(/· Skipped/)).toHaveCount(0)
  await expect.poll(() => requests.at(-1)?.skippedBills).toEqual([])
  if (testInfo.project.name.startsWith('mobile')) {
    await cycle.getByRole('button', { name: 'Close cycle' }).click()
  } else {
    await page.keyboard.press('Escape')
  }
  await expect(cycle).toHaveCount(0)
  await expect(december).toBeFocused()

  // A cycle's own Adjust opens a move limited to that cycle, sent as two linked lines, and comes
  // back to that cycle.
  await december.click()
  await cycle.getByRole('button', { name: 'Adjust this cycle' }).click()
  const adjust = page.getByRole('dialog', { name: 'Adjust this cycle' })
  await expect(adjust.getByRole('combobox', { name: 'Move from' })).toBeVisible()
  await adjust.getByRole('button', { name: 'Swap direction' }).click()
  await expect(adjust.getByRole('combobox', { name: 'Move from' })).toContainText('Essentials')
  await expect(adjust.getByRole('combobox', { name: 'Move to' })).toContainText('Rewards')
  await adjust.getByRole('button', { name: 'Swap direction' }).click()
  await adjust.getByRole('textbox', { name: 'Amount (MYR)' }).fill('500*2')
  await adjust.getByRole('textbox', { name: 'Amount (MYR)' }).press('Enter')
  await expect(adjust.getByRole('textbox', { name: 'Amount (MYR)' })).toHaveValue('1000.00')
  await adjust.getByRole('button', { name: 'Add to forecast' }).click()
  await expect.poll(() => requests.at(-1)?.items.map(item => [item.bucket, item.amount])).toEqual([
    ['Essentials', -1800], ['Rewards', -1000], ['Essentials', 1000],
  ])
  await expect(cycle).toBeVisible()
  await cycle.getByRole('button', { name: 'Close cycle' }).click()
  await expect(cycle).toHaveCount(0)
  const changes = page.getByRole('list', { name: 'What-if items' })
  await expect(changes.getByText(/Rewards → Essentials/)).toBeVisible()

  // Every change sits in one list: each can be switched off, edited or deleted, or all go at once.
  await changes.getByRole('switch', { name: 'Count Tooth crown' }).click()
  await expect.poll(() => requests.at(-1)?.items.map(item => item.bucket)).toEqual(['Rewards', 'Essentials'])
  await changes.getByRole('switch', { name: 'Count Tooth crown' }).click()
  await expect.poll(() => requests.at(-1)?.items.length).toBe(3)
  await changes.getByRole('button', { name: /^Edit Tooth crown/ }).click()
  const edit = page.getByRole('dialog', { name: 'Edit what-if' })
  await edit.getByRole('switch', { name: 'Repeat every cycle' }).click()
  await edit.getByRole('button', { name: 'Save change' }).click()
  await expect.poll(() => requests.at(-1)?.items.map(item => Boolean(item.everyCycle))).toEqual([true, false, false])
  await changes.getByRole('button', { name: /^Edit Tooth crown/ }).click()
  await edit.getByRole('button', { name: 'Delete' }).click()
  await expect(edit).toHaveCount(0)
  await expect.poll(() => requests.at(-1)?.items.length).toBe(2)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => requests.at(-1)?.items.length).toBe(3)
  await page.getByRole('button', { name: 'Clear all' }).click()
  await expect.poll(() => requests.at(-1)?.items.length).toBe(0)
  await expect.poll(() => requests.at(-1)?.incomePerCycle).toBe(4800)

  expect(writes).toEqual([])
  const assertNoOverflow = async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
  }
  await assertNoOverflow()
  const viewport = page.viewportSize()!
  if (viewport.width === 390 || viewport.width === 1440) {
    await page.setViewportSize({ ...viewport, width: viewport.width === 390 ? 320 : 1024 })
    await assertNoOverflow()
    expect((await december.boundingBox())?.height).toBeGreaterThanOrEqual(viewport.width === 390 ? 44 : 36)
  }
})
