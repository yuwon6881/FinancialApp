import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { establishSession, mockApi, waitForStableLayout } from './visualTestSupport'

const account = (id: string, name: string, bucket: string, kind: string, remaining: number, extra: object = {}) => ({
  id, name, bucket, kind, remaining, isArchived: false,
  interestEnabled: false, interestRatePercent: 0, interestFrequency: 'Monthly',
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', ...extra,
})

const accounts = [
  account('bank', 'Everyday bank', 'Essentials', 'Bank', 4_250.4),
  account('visa', 'Visa Platinum', 'Essentials', 'CreditCard', -1_681.13, {
    creditLimit: 8_000, statementDay: 15, statementDate: '2026-07-15', chargedSinceStatement: 412.5,
  }),
  account('wallet', 'Phone wallet', 'Essentials', 'EWallet', 86.2),
  account('growth', 'Money for the broker', 'Growth', 'Bank', 3_988.5),
  account('fund', 'Emergency fund', 'Stability', 'Bank', 15_000),
  account('fun', 'Fun money', 'Rewards', 'Bank', 640),
]

const bill = (id: string, name: string, amount: number, nextDueDate: string) => ({
  id, name, amount, nextDueDate, frequency: 'Monthly', category: 'Utilities', ledgerCategory: 'Essentials',
  accountId: 'bank', dueDate: Number(nextDueDate.slice(8)), startDate: '2026-01-01', active: true, paymentMode: 'AutoDeduct',
})

test('Accounts gives each account one line and opens the rest in a panel', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.clock.setFixedTime(new Date('2026-07-30T10:00:00+08:00'))
  await establishSession(page)
  await mockApi(page, {
    accounts,
    recurringPayments: [bill('net', 'Fibre internet', 149, '2026-08-03'), bill('power', 'Electricity', 210.5, '2026-08-20')],
    investmentPortfolio: {
      appCurrency: 'MYR',
      accounts: [{ id: 'a1', name: 'Broker', baseCurrency: 'USD', isArchived: false }],
      summary: { growthLedgerBalance: 3988.5, netDeposits: 3988.5, totalValue: 4500 },
    },
  })
  await page.goto('/wealth/accounts', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('#accounts-total-card').getByText('Worth today')).toBeVisible({ timeout: 10_000 })
  await waitForStableLayout(page)

  const { width, height } = page.viewportSize()!
  const lines = page.locator('[id^="account-row-"]')
  await expect(lines).toHaveCount(6)
  if (width < 640) {
    const bottom = await lines.last().evaluate(element => element.getBoundingClientRect().bottom + window.scrollY)
    expect(bottom, 'six accounts fit in about one and a half phone screens').toBeLessThanOrEqual(844 * 1.5)
  }
  await expect(page.locator('#account-row-bank').getByText('bill due 3 Aug')).toBeVisible()
  await expect(page.locator('#account-row-visa').getByText('statement due')).toBeVisible()
  // What needs attention is read in full, not cut off after the kind of account.
  for (const text of ['bill due 3 Aug', 'statement due']) {
    expect(await page.getByText(text, { exact: true }).evaluate(element => {
      const line = element.parentElement!
      return line.scrollWidth <= line.clientWidth + 1
    }), text).toBe(true)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
  const { violations } = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(violations.map(violation => `${violation.id}: ${violation.nodes[0]?.target}`)).toEqual([])
  await expect(page).toHaveScreenshot('accounts-page.png', { fullPage: true })

  // The rest of an account opens over the list, so no line moves, and closing it returns to that line.
  const essentials = page.locator('#bucket-account-group-Essentials')
  const tops = () => lines.evaluateAll(elements => elements.map(element => element.getBoundingClientRect().top + window.scrollY))
  const before = await tops()
  for (const [name, kind] of [['Everyday bank', 'bank'], ['Visa Platinum', 'card']] as const) {
    const line = page.getByRole('button', { name: `Details for ${name}` })
    await line.click()
    const panel = page.getByRole('dialog', { name })
    await expect(panel.getByRole('button', { name: `Edit ${name}` })).toBeVisible()
    await waitForStableLayout(page)
    expect(await tops()).toEqual(before)
    // Opening must not leave Pay card or Delete one Enter away.
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('DIV')
    expect(await panel.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
    for (const button of await panel.getByRole('button').all()) {
      if (width < 1024) expect((await button.boundingBox())!.height, await button.innerText()).toBeGreaterThanOrEqual(44)
    }
    const opened = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(['wcag2a', 'wcag2aa']).analyze()
    expect(opened.violations.map(violation => `${violation.id}: ${violation.nodes[0]?.target}`)).toEqual([])
    await expect(panel).toHaveScreenshot(`account-panel-${kind}.png`)
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await expect(line).toBeFocused()
  }

  // The bucket and its total stay in sight, below the phone's top bar, while its accounts scroll by.
  await page.setViewportSize({ width, height: Math.min(height, 520) })
  const heading = essentials.getByRole('heading', { name: 'Essentials' })
  // Closing the panel steps back in history, and the browser then puts the page back where it was,
  // which can undo a scroll made right after it. So the scroll is part of what is tried again.
  await expect.poll(async () => {
    await page.locator('#account-row-wallet').evaluate(element => element.scrollIntoView({ block: 'end' }))
    return heading.evaluate(element => {
      const { x, y, width: across, height: down } = element.getBoundingClientRect()
      return element.contains(document.elementFromPoint(x + Math.min(across, 40) / 2, y + down / 2))
    })
  }).toBe(true)
})

test('Back closes the panel a link opened, once, and editing returns to it', async ({ page }) => {
  test.skip(test.info().project.name.endsWith('-dark'), 'Moving between panels is theme-independent.')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.clock.setFixedTime(new Date('2026-07-30T10:00:00+08:00'))
  await establishSession(page)
  await mockApi(page, { accounts })
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Search your records' }).click()
  await page.getByRole('combobox', { name: 'Search query' }).fill('Visa Platinum')
  await page.getByRole('option', { name: /^Visa Platinum / }).click()

  const panel = page.getByRole('dialog', { name: 'Visa Platinum' })
  await expect(panel).toBeVisible({ timeout: 10_000 })
  await expect(page).not.toHaveURL(/account=/)
  await panel.getByRole('button', { name: 'Edit Visa Platinum' }).click()
  const form = page.getByRole('dialog', { name: 'Edit account' })
  await expect(form).toBeVisible()
  await page.goBack()
  await expect(form).toHaveCount(0)
  await expect(panel).toBeVisible()

  await page.goBack()
  await expect(panel).toHaveCount(0)
  await expect(page).toHaveURL(/\/wealth\/accounts/)
  // Long enough for a link still in the address to have opened it again.
  await page.waitForTimeout(600)
  await expect(panel).toHaveCount(0)
  await page.goBack()
  await expect(page).toHaveURL(/\/today/)
})
