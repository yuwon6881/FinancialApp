import { expect, test } from '@playwright/test'
import { establishSession, mockApi, openTransactionForm, stabilityRecoveryFixture } from './visualTestSupport'

const isCompact = () => (test.info().project.use.viewport?.width ?? 0) < 640

test('a transfer within Essentials keeps the bucket balance unchanged', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-08-10T04:00:00Z'))
  await establishSession(page)
  await mockApi(page, {
    dashboard: {
      categories: [{ id: 'essentials', name: 'Essentials', allocation: 0.5, target: 0,
        incomeAllocated: 0, budget: 0, netChange: -657.25, spent: 657.25, remaining: -657.25 }],
    },
    accounts: ['Essentials', 'Essentials', 'Growth', 'Stability', 'Rewards'].map((bucket, index) => ({
      id: `transfer-account-${index}`, name: ['Everyday bank', 'Cash wallet', 'Growth', 'Emergency fund', 'Rewards'][index],
      bucket, kind: 'Bank', interestEnabled: false, interestRatePercent: 0, interestFrequency: 'Monthly',
      isArchived: false, remaining: 0, createdAt: '2026-01-01', updatedAt: '2026-01-01',
    })),
  })
  await page.goto('/ledger')
  await openTransactionForm(page)
  const dialog = page.getByRole('dialog', { name: 'Add Transaction' })
  await dialog.getByRole('radio', { name: 'Transfer' }).click()
  await dialog.getByPlaceholder('0.00', { exact: true }).fill('50.00')
  await expect(dialog.getByText(/left this cycle/)).toBeVisible()
  await dialog.getByRole('combobox', { name: 'Transfer target category' }).click()
  await page.getByRole('option', { name: 'Essentials', exact: true }).click()
  await expect(dialog.getByText(/left this cycle/)).toHaveCount(0)
  await expect(dialog.getByText(/more than Essentials has left/)).toHaveCount(0)
  await dialog.getByRole('combobox', { name: 'Source account' }).click()
  await page.getByRole('option', { name: 'Everyday bank', exact: true }).click()
  await expect(dialog.getByRole('combobox', { name: 'Destination account' })).toHaveText(/Cash wallet/)
  await dialog.getByRole('button', { name: 'Add Transaction', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Review drafts', level: 1 })).toBeVisible()
  const draft = page.getByRole('listitem').filter({ hasText: 'Transfer within Essentials' })
  await expect(draft.getByText('Between accounts', { exact: true })).toBeVisible()
  await expect(draft.getByText('Ready', { exact: true })).toBeVisible()
})

test('the transaction sheet keeps its save actions pinned inside a short viewport', async ({ page }) => {
  const width = test.info().project.use.viewport?.width ?? 390
  await page.setViewportSize({ width, height: 560 })
  await establishSession(page)
  await mockApi(page)
  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Neighbourhood Grocer', { exact: true }).first()).toBeVisible({ timeout: 25_000 })
  await openTransactionForm(page)
  const dialog = page.getByRole('dialog', { name: 'Add Transaction' })
  await expect(dialog).toBeVisible()

  const save = dialog.getByRole('button', { name: 'Add Transaction', exact: true })
  const another = dialog.getByRole('button', { name: 'Save & new', exact: true })
  const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true })
  // The compact sheet slides up into place; measure once it has settled.
  await expect.poll(
    () => dialog.evaluate(element => element.getBoundingClientRect().bottom <= window.innerHeight + 1),
    { timeout: 5_000 },
  ).toBe(true)
  const geometry = await dialog.evaluate(element => {
    const panel = element.getBoundingClientRect()
    const footer = element.querySelector('form > :last-child')!.getBoundingClientRect()
    return { scrolls: element.scrollHeight > element.clientHeight + 1, panelBottom: panel.bottom, footerBottom: footer.bottom, viewport: window.innerHeight }
  })
  // The form is taller than this viewport, yet the actions sit on the sheet's visible bottom edge.
  expect(geometry.scrolls).toBe(true)
  // Flush with the sheet's bottom edge: no form content may show beneath the bar.
  expect(Math.abs(geometry.footerBottom - geometry.panelBottom)).toBeLessThanOrEqual(2)
  expect(geometry.footerBottom).toBeLessThanOrEqual(geometry.viewport + 1)
  for (const button of [save, another, cancel]) {
    await expect(button).toBeInViewport()
    const box = (await button.boundingBox())!
    // Rounded: the centered sheet scales in, which leaves a sub-pixel shortfall mid-animation.
    expect(Math.round(box.height)).toBeGreaterThanOrEqual(44)
    // One line of label: a wrapped label doubles the height.
    expect(box.height).toBeLessThan(60)
  }
  if (isCompact()) {
    // Primary on its own row above Cancel and "add another", which share one row.
    const [saveBox, anotherBox, cancelBox] = await Promise.all([save.boundingBox(), another.boundingBox(), cancel.boundingBox()])
    expect(saveBox!.y).toBeLessThan(anotherBox!.y)
    expect(Math.abs(anotherBox!.y - cancelBox!.y)).toBeLessThanOrEqual(1)
  }
  // Scrolling the form leaves the actions where they are.
  await dialog.evaluate(element => { element.scrollTop = element.scrollHeight })
  await expect(save).toBeInViewport()
  await dialog.evaluate(element => { element.scrollTop = 0 })
  await expect(save).toBeInViewport()
})

test('Save & new keeps the sheet open on a blank entry', async ({ page }) => {
  await establishSession(page)
  await mockApi(page)
  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Neighbourhood Grocer', { exact: true }).first()).toBeVisible({ timeout: 25_000 })
  await openTransactionForm(page)
  const dialog = page.getByRole('dialog', { name: 'Add Transaction' })
  const description = dialog.getByLabel('Transaction description', { exact: false })
  await description.fill('Morning coffee')
  await dialog.getByRole('textbox', { name: /Amount/ }).fill('6.50')
  await dialog.getByRole('radiogroup', { name: 'Quick categories' }).getByRole('radio', { name: 'Food', exact: true }).click()
  await dialog.getByRole('radiogroup', { name: 'From bucket' }).getByRole('radio', { name: 'Essentials', exact: true }).click()
  await dialog.getByRole('button', { name: 'Save & new', exact: true }).click()
  await expect(dialog).toBeVisible()
  await expect(description).toHaveValue('')
  await expect(dialog.getByRole('textbox', { name: /Amount/ })).toHaveValue('')
  await expect(description).toBeFocused()
  // A second draft must be possible before the app navigates to review.
  await description.fill('Afternoon coffee')
  await dialog.getByRole('textbox', { name: /Amount/ }).fill('8.00')
  await dialog.getByRole('radiogroup', { name: 'Quick categories' }).getByRole('radio', { name: 'Food', exact: true }).click()
  await dialog.getByRole('radiogroup', { name: 'From bucket' }).getByRole('radio', { name: 'Essentials', exact: true }).click()
  await dialog.getByRole('button', { name: 'Add Transaction', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Review drafts', level: 1 })).toBeVisible()
  await expect(page.getByText('Morning coffee', { exact: true })).toBeVisible()
  await expect(page.getByText('Afternoon coffee', { exact: true })).toBeVisible()
})

test('a transaction for another cycle says where it went only once it is in the Ledger', async ({ page }) => {
  await establishSession(page)
  await page.addInitScript(value => localStorage.setItem('draft_transactions', JSON.stringify(value)), [{
    id: 'draft-last-cycle', date: '2026-01-05', description: 'Late receipt', category: 'Food',
    ledgerCategory: 'Essentials', amount: -18, accountId: 'account-visual-essentials',
  }])
  await mockApi(page)
  await page.goto('/drafts', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main').getByText('Late receipt')).toBeVisible({ timeout: 25_000 })

  const notice = page.getByText('Saved in another cycle', { exact: true })
  if (test.info().project.name.startsWith('mobile')) await page.locator('main').getByText('Late receipt').click()
  else await page.getByRole('button', { name: 'Edit Late receipt' }).click()
  const editor = page.getByRole('dialog', { name: 'Edit Draft' })
  await editor.getByLabel('Transaction description', { exact: false }).fill('Late lunch receipt')
  await editor.getByRole('button', { name: /^Save/ }).click()
  await expect(editor).toBeHidden()
  await expect(page.locator('main').getByText('Late lunch receipt')).toBeVisible()
  await expect(notice).toHaveCount(0)

  await page.getByRole('button', { name: 'Add 1 draft to Ledger' }).click()
  await expect(notice.first()).toBeVisible()
})

test('tapping a compact ledger row opens it for editing', async ({ page }) => {
  test.skip(!isCompact(), 'Tap-to-edit is the compact swipe row shortcut; wider tiers show inline actions.')
  await establishSession(page)
  await mockApi(page)
  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  const row = page.locator('[data-swipe-content]').filter({ hasText: 'Neighbourhood Grocer' }).first()
  await expect(row).toBeVisible({ timeout: 25_000 })
  await row.click({ position: { x: 120, y: 20 } })
  await expect(page.getByRole('dialog', { name: 'Edit Transaction' })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Edit Transaction' }).getByLabel('Transaction description', { exact: false })).toHaveValue('Neighbourhood Grocer')
})

test('Enter in a transaction field performs an ordinary save', async ({ page }) => {
  await establishSession(page)
  await mockApi(page)
  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Neighbourhood Grocer', { exact: true }).first()).toBeVisible({ timeout: 25_000 })
  await openTransactionForm(page)
  const dialog = page.getByRole('dialog', { name: 'Add Transaction' })
  const description = dialog.getByLabel('Transaction description', { exact: false })
  await description.fill('Keyboard coffee')
  await dialog.getByRole('textbox', { name: /Amount/ }).fill('6.50')
  await dialog.getByRole('radiogroup', { name: 'Quick categories' }).getByRole('radio', { name: 'Food', exact: true }).click()
  await dialog.getByRole('radiogroup', { name: 'From bucket' }).getByRole('radio', { name: 'Essentials', exact: true }).click()
  await description.press('Enter')
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Review drafts', level: 1 })).toBeVisible()
})

test('compact ledger actions can be opened and dismissed by keyboard', async ({ page }) => {
  test.skip(!isCompact(), 'Wider ledger rows already expose inline actions.')
  await establishSession(page)
  await mockApi(page)
  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  const trigger = page.getByRole('button', { name: 'Actions for Neighbourhood Grocer', exact: true }).first()
  await trigger.focus({ timeout: 25_000 })
  await trigger.press('Enter')
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  const edit = page.getByRole('button', { name: 'Edit Neighbourhood Grocer', exact: true })
  await expect(edit).toBeFocused()
  await edit.press('Escape')
  await expect(trigger).toBeFocused()
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await trigger.press('Enter')
  await edit.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Edit Transaction' })).toBeVisible()
})

test('income put-back previews the before and after split in the transaction sheet', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-08-10T04:00:00Z'))
  if (isCompact()) await page.setViewportSize({ width: 320, height: 720 })
  await establishSession(page)
  await mockApi(page, { stabilityRecovery: stabilityRecoveryFixture })
  await page.goto('/ledger')
  await openTransactionForm(page)

  const dialog = page.getByRole('dialog', { name: 'Add Transaction' })
  await dialog.getByRole('radio', { name: 'Inflow' }).click()
  await dialog.getByPlaceholder('0.00', { exact: true }).fill('1000.00')
  await dialog.getByRole('radio', { name: 'Split income', exact: true }).click()
  await dialog.getByRole('checkbox', { name: /Put money back into your Stability fund/ }).check()

  const table = dialog.getByRole('table', { name: /Estimated split of this income/ })
  const essentials = table.getByRole('row', { name: /^Essentials/ }).getByRole('cell')
  await expect(essentials.nth(0)).toHaveText(/500\.00/)
  await expect(essentials.nth(2)).toHaveText('—')
  await dialog.getByRole('textbox', { name: /Amount to put back \(up to/ }).fill('100.00')
  await expect(essentials.nth(1)).toHaveText('−58.82')
  await expect(essentials.nth(2)).toHaveText(/441\.18/)
  const fund = table.getByRole('row', { name: /^Stability fund/ }).getByRole('cell')
  await expect(fund.nth(0)).toHaveText(/150\.00/)
  await expect(fund.nth(1)).toHaveText('+100.00')
  await expect(fund.nth(2)).toHaveText(/250\.00/)
  await expect.poll(() => dialog.evaluate(panel => panel.scrollWidth - panel.clientWidth)).toBeLessThanOrEqual(1)
  await dialog.getByRole('button', { name: /^All RM/ }).click()
  // Everything still owed less what this income's own 150 share already puts back.
  await expect(fund.nth(2)).toHaveText(/351\.77/)
})
