import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import type { InvestmentAllocationOverview, InvestmentPlan } from '../../src/types'
import { establishSession, mockApi, waitForStableLayout } from './visualTestSupport'

test('two-factor setup asks for the account password before contacting the server', async ({ page }) => {
  await establishSession(page)
  await mockApi(page)
  await page.route('**/api/auth/2fa/status', route => route.fulfill({ json: { enabled: false } }))
  let setupRequests = 0
  await page.route('**/api/auth/2fa/totp/setup', route => {
    setupRequests += 1
    expect(route.request().postDataJSON()).toEqual({ password: 'visual-test-password' })
    return route.fulfill({ status: 400, json: { message: 'The password is incorrect.' } })
  })

  await page.goto('/settings', { waitUntil: 'domcontentloaded' })
  await page.getByRole('tab', { name: 'Security & devices' }).click()
  await page.getByRole('button', { name: 'Two-Factor Authentication Disabled', exact: true }).click()
  await page.getByRole('button', { name: /set up two-factor|enable two-factor/i }).click()

  const prompt = page.getByRole('dialog', { name: 'Confirm two-factor setup' })
  await expect(prompt).toBeVisible()
  expect(setupRequests).toBe(0)
  const password = prompt.getByLabel(/^Password\b/)
  await expect(password).toBeVisible()
  await password.fill('visual-test-password')
  await prompt.getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(prompt.getByText('The password is incorrect.')).toBeVisible()
  expect(setupRequests).toBe(1)
})

test('portfolio groups can be added, assigned, and removed from Settings', async ({ page }) => {
  await establishSession(page)
  await mockApi(page)
  const instrument = { instrumentId: 'a771aff3-5101-4a98-8a5e-9e72bbf119d8', symbol: 'VNQ', name: 'Real estate ETF', order: 0, sleeve: 'Bonds' }
  const overview: InvestmentAllocationOverview = {
    status: 'OnTrack', appCurrency: 'MYR',
    plan: { usEquityTarget: 75, internationalExUsTarget: 10, bondsTarget: 15, watchDrift: 5, alertDrift: 10 },
    assignments: [instrument], sleeves: [], recommendations: [], incompleteReasons: [],
    freshness: { isStale: false, hasMissingData: false, maxAgeMinutes: 60, staleInputs: [] },
  }
  await page.route('**/api/investments/allocation', route => route.fulfill({ json: overview }))
  await page.route('**/api/investments/allocation/plan', async route => {
    overview.plan = route.request().postDataJSON() as InvestmentPlan
    await route.fulfill({ json: overview.plan })
  })
  await page.route('**/api/investments/instruments/*/allocation-sleeve', async route => {
    instrument.sleeve = route.request().postDataJSON().sleeve
    await route.fulfill({ status: 204 })
  })
  await page.goto('/settings', { waitUntil: 'domcontentloaded' })
  await page.getByRole('tab', { name: 'Investment plan' }).click()
  await expect(page.getByRole('region', { name: 'Investment groups' }).getByRole('combobox')).toHaveCount(0)
  // Settled, the plan is plain numbers: nothing to drag by accident and nothing to unlock.
  await expect(page.getByText(/50% and the group holds 55%/)).toBeVisible()
  await expect(page.getByText('From 10 points')).toBeVisible()
  await expect(page.getByRole('slider')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /lock/i })).toHaveCount(0)
  await page.getByRole('button', { name: 'Edit targets' }).click()
  await expect(page.getByRole('slider', { name: /Off target from/ })).toHaveAttribute('aria-valuetext', '10 percentage points')
  const mix = page.getByRole('list', { name: 'Target mix' })
  const total = () => mix.getByRole('slider').evaluateAll(sliders =>
    sliders.reduce((sum, slider) => sum + Number((slider as HTMLInputElement).value), 0))
  await expect(page.getByRole('button', { name: 'Remove Bonds group' })).toBeEnabled()
  await page.getByRole('button', { name: 'Add group' }).click()
  await page.getByRole('textbox', { name: 'Group name' }).fill('Real estate')
  await page.getByRole('button', { name: 'Add group' }).click()
  await expect(page.getByRole('slider', { name: 'Real estate target' })).toHaveValue('5')
  expect(await total()).toBe(100)
  const save = page.getByRole('button', { name: 'Save plan' })
  await save.click()
  await expect.poll(() => overview.plan.groups?.find(group => group.label === 'Real estate')?.targetPercentage).toBe(5)
  await expect(page.getByRole('combobox', { name: 'Classify VNQ' })).toBeEnabled()
  await page.getByRole('combobox', { name: 'Classify VNQ' }).click()
  await page.getByRole('option', { name: 'Real estate', exact: true }).click()
  await expect.poll(() => instrument.sleeve).toBe(overview.plan.groups!.find(group => group.label === 'Real estate')!.key)
  // Removing a group that still holds an investment says what the save will do, then allows it.
  await page.getByRole('button', { name: 'Remove Real estate group' }).click()
  await expect(page.getByText(/Saving moves VNQ to “Not sorted yet”/)).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('button', { name: 'Remove Real estate group' })).toBeVisible()
  await page.getByRole('button', { name: 'Remove Bonds group' }).click()
  await expect(mix.getByRole('listitem')).toHaveCount(3)
  await expect(mix.getByText('Bonds')).toHaveCount(0)
  await save.click()
  await expect.poll(() => overview.plan.groups?.some(group => group.key === 'Bonds')).toBe(false)
  await page.getByRole('switch', { name: 'Use portfolio targets' }).click()
  await expect(mix).toHaveCount(0)
  await expect(page.getByRole('combobox', { name: 'Classify VNQ' })).toBeVisible()
  await page.getByRole('switch', { name: 'Group investments' }).click()
  await expect(page.getByRole('switch', { name: 'Use portfolio targets' })).toBeDisabled()
  await expect(page.getByRole('combobox', { name: 'Classify VNQ' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Add group' })).toHaveCount(0)
  await save.click()
  await expect.poll(() => overview.plan).toMatchObject({ groupingEnabled: false, targetsEnabled: false })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
})

test('targets settle as plain numbers and one Edit button brings out a scale that works by touch', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await establishSession(page)
  await mockApi(page)
  const overview: InvestmentAllocationOverview = {
    status: 'OnTrack', appCurrency: 'MYR',
    plan: {
      groups: [['shares', 'US shares', 60], ['world', 'Shares outside the US', 15], ['bonds', 'Bonds', 15], ['property', 'Property', 10]]
        .map(([key, label, targetPercentage]) => ({ key: String(key), label: String(label), targetPercentage: Number(targetPercentage), forecastClass: null })),
      groupingEnabled: true, targetsEnabled: true, watchDrift: 3, alertDrift: 5,
    },
    assignments: [], sleeves: [], recommendations: [], incompleteReasons: [],
    freshness: { isStale: false, hasMissingData: false, maxAgeMinutes: 60, staleInputs: [] },
  }
  await page.route('**/api/investments/allocation', route => route.fulfill({ json: overview }))
  await page.goto('/settings?section=investment-plan', { waitUntil: 'domcontentloaded' })
  const targets = page.getByRole('region', { name: 'Portfolio targets' })
  await expect(targets).toBeVisible({ timeout: 15_000 })
  // Tall enough for the whole panel, so the phone's tab bar is not in the picture.
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 2_000 })
  await waitForStableLayout(page)
  await expect(targets.getByRole('slider')).toHaveCount(0)
  await expect(targets).toHaveScreenshot('investment-targets-settled.png')

  await targets.getByRole('button', { name: 'Edit targets' }).click()
  await targets.getByRole('switch', { name: 'Keep US shares at 60%' }).click()
  await expect(page.getByRole('button', { name: 'Save plan' })).toHaveCount(0)

  // Both handles are close together near the left end. A press anywhere on the scale takes the
  // nearer one, and a drag cannot carry it past the other.
  const drifting = targets.getByRole('slider', { name: /Drifting from/ })
  const offTarget = targets.getByRole('slider', { name: /Off target from/ })
  const scale = targets.getByRole('group', { name: 'How far a group may drift' })
  await scale.evaluate(element => element.scrollIntoView({ block: 'center' }))
  const box = (await scale.boundingBox())!
  expect(box.height).toBeGreaterThanOrEqual(44)
  const x = (value: number) => box.x + 10 + (box.width - 20) * (value / 30)
  const y = box.y + box.height / 2
  // The handles sit on the bar they move along.
  for (const handle of [drifting, offTarget]) {
    const { y: top, height } = (await handle.boundingBox())!
    expect(Math.abs(top + height / 2 - y)).toBeLessThanOrEqual(1)
  }
  await page.mouse.move(x(5), y)
  await page.mouse.down()
  await page.mouse.move(x(9), y, { steps: 3 })
  await page.mouse.move(x(12), y, { steps: 3 })
  await page.mouse.up()
  await expect(offTarget).toHaveValue('12')
  await expect(drifting).toHaveValue('3')
  await page.mouse.move(x(3), y)
  await page.mouse.down()
  await page.mouse.move(x(25), y, { steps: 4 })
  await page.mouse.up()
  await expect(drifting).toHaveValue('11')
  await expect(offTarget).toHaveValue('12')
  await page.mouse.click(x(6), y)
  await expect(drifting).toHaveValue('6')
  await page.keyboard.press('ArrowRight')
  await expect(drifting).toHaveValue('7')

  await expect(page.getByRole('button', { name: 'Save plan' })).toBeVisible()
  const { violations } = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(violations.map(violation => `${violation.id}: ${violation.nodes[0]?.target}`)).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
  await page.mouse.move(0, 0)
  await waitForStableLayout(page)
  await expect(targets).toHaveScreenshot('investment-targets-editing.png')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(targets.getByRole('slider')).toHaveCount(0)
  await expect(targets.getByText('From 5 points')).toBeVisible()
})

test('a new account starts with no groups and builds a plan from nothing', async ({ page }) => {
  await establishSession(page)
  await mockApi(page)
  const overview: InvestmentAllocationOverview = {
    status: 'NotStarted', appCurrency: 'MYR',
    plan: { groups: [], groupingEnabled: false, targetsEnabled: false, watchDrift: 3, alertDrift: 5 },
    assignments: [{ instrumentId: 'a771aff3-5101-4a98-8a5e-9e72bbf119d9', symbol: 'VOO', name: 'S&P 500 ETF', order: 0 }],
    sleeves: [], recommendations: [], incompleteReasons: [],
    freshness: { isStale: false, hasMissingData: false, maxAgeMinutes: 60, staleInputs: [] },
  }
  await page.route('**/api/investments/allocation', route => route.fulfill({ json: overview }))
  await page.route('**/api/investments/allocation/plan', async route => {
    overview.plan = route.request().postDataJSON() as InvestmentPlan
    await route.fulfill({ json: overview.plan })
  })
  await page.goto('/settings', { waitUntil: 'domcontentloaded' })
  await page.getByRole('tab', { name: 'Investment plan' }).click()
  await expect(page.getByText('Off. Turn it on to add your first group.')).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Use portfolio targets' })).toBeDisabled()
  await expect(page.getByRole('combobox', { name: 'Classify VOO' })).toHaveCount(0)
  await page.getByRole('switch', { name: 'Group investments' }).click()
  for (const name of ['Shares', 'Bonds']) {
    await page.getByRole('button', { name: 'Add group' }).click()
    await page.getByRole('textbox', { name: 'Group name' }).fill(name)
    await page.getByRole('button', { name: 'Add group' }).click()
  }
  await page.getByRole('switch', { name: 'Use portfolio targets' }).click()
  await expect(page.getByRole('slider', { name: 'Shares target' })).toHaveValue('50')
  await expect(page.getByRole('slider', { name: 'Shares target' })).toBeEnabled()
  await page.getByRole('button', { name: 'Save plan' }).click()
  await expect.poll(() => overview.plan).toMatchObject({ groupingEnabled: true, targetsEnabled: true })
  expect(overview.plan.groups?.map(group => group.targetPercentage)).toEqual([50, 50])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
})

test('the investment forecast accepts assumptions for a custom group', async ({ page }) => {
  const allocation: InvestmentAllocationOverview = {
    status: 'OnTrack', appCurrency: 'MYR',
    plan: {
      groups: [{ key: 'property', label: 'Property', targetPercentage: 100, forecastClass: null }],
      groupingEnabled: true, targetsEnabled: true, watchDrift: 3, alertDrift: 5,
    },
    assignments: [], recommendations: [], incompleteReasons: [],
    sleeves: [{ sleeve: 'property', label: 'Property', status: 'OnTrack', value: 10000, targetPercentage: 100, currentPercentage: 100 }],
    freshness: { isStale: false, hasMissingData: false, maxAgeMinutes: 60, staleInputs: [] },
  }
  await establishSession(page)
  await mockApi(page, { investmentPortfolio: {
    summary: { growthLedgerBalance: 0, totalValue: 10000 }, allocation,
    accounts: [{ id: 'broker', name: 'Broker', baseCurrency: 'MYR', isArchived: false }],
  } })
  await page.goto('/investments', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: /Investment forecast/ }).click()
  await page.getByRole('button', { name: 'Apply assumptions' }).click()
  await expect(page.getByRole('dialog', { name: 'Investment forecast' }).getByRole('alert')).toContainText('Property needs an annual return')
  await page.getByRole('spinbutton', { name: 'Property annual return (%)' }).fill('6')
  await page.getByRole('spinbutton', { name: 'Property annual volatility (%)' }).fill('12')
  await page.getByRole('button', { name: 'Apply assumptions' }).click()
  await expect(page.getByRole('table', { name: 'Investment forecast data' })).toBeAttached({ timeout: 15000 })
  await expect(page.getByRole('slider', { name: /Years ahead/ })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
})
