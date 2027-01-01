import { expect, test } from '@playwright/test'
import { FIRST_LOAD, establishSession, mockApi, waitForStableLayout } from './visualTestSupport'

test('credit card figures and balance fields keep long names contained', async ({ page }) => {
  const names = ['CIMB', 'CIMB Credit Card with a very long account name for household spending']
  const accounts = ['Essentials', 'Growth', 'Stability', 'Rewards'].map((bucket, index) => ({
    id: `account-${index}`, name: index === 0 ? names[0] : bucket, bucket, kind: 'Bank',
    interestEnabled: false, interestRatePercent: 0, interestFrequency: 'Monthly',
    isArchived: false, remaining: index === 0 ? 2000 : 0,
    createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
  }))
  accounts.push({ ...accounts[0], id: 'visa', name: names[1], kind: 'CreditCard', remaining: -280 })
  await establishSession(page)
  await mockApi(page, { accounts: accounts.map(account => ({ ...account, ...(account.id === 'visa' ? { creditLimit: 4000 } : {}) })) })
  await page.goto('/settings?section=accounts', { waitUntil: 'domcontentloaded' })
  const card = page.locator('#account-row-visa')
  await expect(card.getByText('Owed', { exact: true })).toBeVisible()
  await card.getByRole('button', { name: `Details for ${names[1]}`, exact: true }).click()
  const panel = page.getByRole('dialog', { name: names[1] })
  await expect(panel.getByText('Available credit', { exact: true })).toBeVisible()
  await expect(panel.getByText('Credit limit', { exact: true })).toBeVisible()
  await waitForStableLayout(page)
  expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  await expect(panel).toHaveScreenshot('credit-card-panel.png')
  const edit = panel.getByRole('button', { name: `Edit ${names[1]}`, exact: true })
  expect(await edit.evaluate(element => {
    const rect = element.getBoundingClientRect()
    return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
  })).toBe(true)
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  // A line's hover fill runs to the edges of its bucket, so the bucket is what must contain it.
  const bucket = page.locator('#bucket-account-group-Essentials')
  expect(await bucket.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  // Centre the row so the floating phone tab bar cannot sit over it in the capture.
  await card.evaluate(element => element.scrollIntoView({ block: 'center' }))
  await waitForStableLayout(page)
  await expect(card).toHaveScreenshot('credit-card-row.png')
  await bucket.getByRole('button', { name: 'More actions for Essentials accounts' }).click()
  await page.getByRole('menuitem', { name: 'Update balances' }).click()
  const dialog = page.getByRole('dialog', { name: 'Update Essentials balances' })
  for (const name of names) {
    const input = dialog.getByRole('textbox', { name: `${name === names[0] ? 'Current balance' : 'Amount owed'} for ${name}`, exact: true })
    await expect(input).toBeVisible()
    await input.scrollIntoViewIfNeeded()
    expect(await input.evaluate(element => {
      const rect = element.getBoundingClientRect()
      return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
    })).toBe(true)
  }
  await expect(dialog.getByRole('textbox', { name: `Amount owed for ${names[1]}`, exact: true })).toHaveValue('280.00')
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  await expect(dialog).toHaveScreenshot('credit-card-balances.png')
})

test('inline calculator keys stay on the balance field once the live result appears', async ({ page }) => {
  const accounts = ['Essentials', 'Growth', 'Stability', 'Rewards'].map((bucket, index) => ({
    id: `account-${index}`, name: index === 0 ? 'CIMB' : bucket, bucket, kind: 'Bank',
    interestEnabled: false, interestRatePercent: 0, interestFrequency: 'Monthly',
    isArchived: false, remaining: index === 0 ? 63.08 : 0,
    createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
  }))
  await establishSession(page)
  await mockApi(page, { accounts })
  await page.goto('/settings?section=accounts', { waitUntil: 'domcontentloaded' })
  await page.locator('#account-row-account-0').getByRole('button', { name: 'Details for CIMB', exact: true }).click()
  await page.getByRole('dialog', { name: 'CIMB' }).getByRole('button', { name: 'Edit CIMB', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit account' })
  const balance = dialog.getByRole('textbox', { name: /Balance today/ })
  await balance.focus()
  const keys = dialog.locator('[data-smart-amount-calculator]')
  // The sheet's balance field is wide enough for the inline keys at every tier this suite runs.
  await expect(keys).toBeVisible()
  await dialog.getByRole('button', { name: 'Subtract' }).click()
  await expect(balance).toBeFocused()
  await balance.press('End')
  await balance.pressSequentially('2419.44')
  await expect(dialog.getByText(/= -?2,?356\.36/)).toBeVisible()
  // Both boxes are read in one frame and retried: reading them in two calls straddles the sheet
  // still settling on a loaded runner and reports motion as misalignment.
  await expect.poll(() => page.evaluate(() => {
    const input = document.querySelector('[role="dialog"] input[inputmode="decimal"]')
    const bar = document.querySelector('[role="dialog"] [data-smart-amount-calculator]')
    if (!input || !bar) return Number.POSITIVE_INFINITY
    const a = input.getBoundingClientRect()
    const b = bar.getBoundingClientRect()
    // Centred on the input itself, not on the input plus the live-result line beneath it.
    return Math.abs((b.y + b.height / 2) - (a.y + a.height / 2))
  }), { timeout: 5_000 }).toBeLessThanOrEqual(1)
})

test('a card with a statement offers the statement balance and keeps both choices tappable', async ({ page }) => {
  // The sheet shows the day the card is paid.
  await page.clock.setFixedTime(new Date('2026-12-01T10:00:00+08:00'))
  const accounts = ['Essentials', 'Growth', 'Stability', 'Rewards'].map((bucket, index) => ({
    id: `account-${index}`, name: index === 0 ? 'CIMB' : bucket, bucket, kind: 'Bank',
    interestEnabled: false, interestRatePercent: 0, interestFrequency: 'Monthly',
    isArchived: false, remaining: index === 0 ? 2000 : 0,
    createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
  }))
  accounts.push({
    ...accounts[0], id: 'visa', name: 'CIMB Credit Card', kind: 'CreditCard', remaining: -1681.13,
    ...{ creditLimit: 4000, statementDay: 15, statementDate: '2026-11-15', chargedSinceStatement: 412.5 },
  })
  await establishSession(page)
  await mockApi(page, { accounts })
  await page.goto('/settings?section=accounts', { waitUntil: 'domcontentloaded' })
  const card = page.locator('#account-row-visa')
  await expect(card.getByText('statement due')).toBeVisible(FIRST_LOAD)
  await card.getByRole('button', { name: 'Details for CIMB Credit Card', exact: true }).click()
  const panel = page.getByRole('dialog', { name: 'CIMB Credit Card' })
  await expect(panel.getByText('Statement · closed 15 Nov')).toBeVisible()
  await expect(panel.getByText('RM 1,268.63')).toBeVisible()
  await panel.getByRole('button', { name: 'Pay CIMB Credit Card', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Pay card' })
  await expect(dialog.getByRole('textbox', { name: /Amount paid/ })).toHaveValue('1268.63')
  const source = dialog.getByRole('combobox', { name: 'Account the payment comes from' })
  // The fullest account in the card's own bucket that can cover the statement is the likely source.
  await expect(source).toHaveText('CIMB')
  await expect(dialog.getByRole('textbox', { name: /Amount paid/ })).not.toHaveAttribute('aria-invalid', 'true')
  for (const name of [/Statement balance/, /Full balance/]) {
    const choice = dialog.getByRole('radio', { name })
    await choice.scrollIntoViewIfNeeded()
    expect(await choice.evaluate(element => {
      const rect = element.getBoundingClientRect()
      return rect.height >= 44 && element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
    })).toBe(true)
  }
  const submit = dialog.getByRole('button', { name: 'Pay statement' })
  await expect(submit).toBeEnabled()
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  await waitForStableLayout(page)
  await expect(dialog).toHaveScreenshot('credit-card-pay-statement.png')
  await dialog.getByRole('textbox', { name: /Amount paid/ }).fill('1700.00')
  await expect(dialog.getByText(/more than you owe/)).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Record payment' })).toBeEnabled()
})
