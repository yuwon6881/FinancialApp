// Temporary, side branch only: real browser pictures of the changed screens for review. Runs only
// when REVIEW_SHOTS is set, so the normal visual run skips it.
import { expect, test, type Page } from '@playwright/test'
import { establishSession, mockApi, openTransactionForm, waitForStableLayout } from './visualTestSupport'

test.skip(!process.env.REVIEW_SHOTS, 'Review pictures are drawn on request only.')
test.use({ actionTimeout: 10_000 })
test.skip(() => !/^(mobile|desktop)-(light|dark)$/.test(test.info().project.name), 'Phone and desktop only.')

// Drawn with --update-snapshots, so each picture lands beside this spec for review.
const theme = () => test.info().project.name.replace(/^(mobile|desktop)-/, '')
const phone = () => test.info().project.name.startsWith('mobile')

// When a scene fails, keep what the screen showed instead, so the cause can be seen.
test.afterEach(async ({ page }, info) => {
  if (info.status !== info.expectedStatus) {
    await expect(page).toHaveScreenshot(`failed-${info.title.replace(/\W+/g, '-')}.png`, { fullPage: true, maxDiffPixelRatio: 1, timeout: 5000 }).catch(() => undefined)
  }
})

const goal = (id: number, name: string, earmarkedAmount: number, fundingBucket: string) => ({
  id, name, targetAmount: earmarkedAmount * 2, earmarkedAmount, fundingBucket, targetDate: '2027-06-01', priority: 'Medium',
  status: 'active', isRecurring: false, recurrenceMonths: 12, cycleFundedAmount: 0, createdAt: '2026-01-01T00:00:00Z',
})

const LONG_GOALS = [
  goal(1, 'Insurance renewal for the family car and the house contents policy', 1450, 'Rewards'),
  goal(2, 'HokkaidoSkiTripWithTheWholeFamilyDecember2027', 980, 'Rewards'),
  goal(3, 'New phone', 420.5, 'Rewards'),
  goal(4, 'Laptop', 300, 'Rewards'),
  goal(5, 'Road tax and car service', 1200, 'Stability'),
  goal(6, 'Wedding gift for cousin Mei Ling in Penang', 12345678.9, 'Essentials'),
]

const accounts = ['Essentials', 'Growth', 'Stability', 'Rewards'].map((bucket, index) => ({
  id: `review-${index}`,
  name: bucket === 'Rewards' ? 'Maybank Islamic Savings Account-i for Rewards and treats' : `${bucket} bank`,
  bucket, kind: 'Bank', interestEnabled: false, interestRatePercent: 0, interestFrequency: 'Monthly', isArchived: false,
  remaining: bucket === 'Rewards' ? 2100 : bucket === 'Essentials' ? 98765432.1 : 1000,
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
}))

const bills = [
  { id: 'b1', recurringPaymentId: 'r1', name: 'Spotify Family plan with the extra long name', amount: 37.5, category: 'Subscriptions',
    ledgerCategory: 'Rewards', dueDate: '2026-08-29', isPaid: false, isDiscarded: false, status: 'Pending' },
]

async function receipt(page: Page) {
  await page.addInitScript(() => localStorage.setItem('receipt_split_scan_job_ids:visual-user', JSON.stringify(['ocr-review'])))
  await page.route('**/api/ocr/scan-receipt/jobs/ocr-review', route => route.fulfill({ json: {
    scanId: 'ocr-review', status: 'completed', result: {
      description: 'Mamak dinner with the whole team after the quarterly review', date: '2026-12-28', currency: 'MYR',
      subtotal: 75.1, total: 87.12, category: 'Food', ledgerCategory: 'Essentials',
      items: [
        { name: 'Nasi lemak ayam goreng berempah special with extra sambal and telur mata', quantity: 1, unitPrice: 15.9, lineTotal: 15.9, confidence: 1 },
        { name: 'Teh tarik', quantity: 2, unitPrice: 3.4, lineTotal: 6.8, confidence: 1 },
        { name: 'Roti canai', quantity: 3, unitPrice: 1.8, lineTotal: 5.4, confidence: 1 },
        { name: 'MEEGORENGMAMAKSPECIALPEDASLEVEL5', quantity: 1, unitPrice: 9.5, lineTotal: 9.5, confidence: 0.5 },
        { name: 'Ikan bakar', quantity: 1, unitPrice: 37.5, lineTotal: 37.5, confidence: 1 },
      ],
      charges: [
        { label: 'Service charge 10%', kind: 'service', operation: 'add', basis: 'subtotal', amount: 7.51, ratePercent: 10, sequence: 0, eligibleItemIndexes: [], confidence: 1 },
        { label: 'SST 6%', kind: 'tax', operation: 'add', basis: 'subtotal', amount: 4.51, ratePercent: 6, sequence: 1, eligibleItemIndexes: [], confidence: 1 },
      ],
      fieldConfidence: { description: 1, date: 1, currency: 1, subtotal: 1, total: 1 }, truncated: false, warnings: [], confidence: 1,
    },
  } }))
  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Review receipt items' }).click()
  return page.getByRole('dialog', { name: 'Split receipt' })
}

test('split bill, items', async ({ page }) => {
  if (phone()) await page.setViewportSize({ width: 390, height: 2600 })
  await establishSession(page)
  await mockApi(page)
  const sheet = await receipt(page)
  const whose = (name: RegExp) => sheet.getByRole('group', { name })
  await whose(/Nasi lemak/).getByRole('button', { name: 'Mine', exact: true }).click()
  await whose(/Teh tarik/).getByRole('button', { name: 'Mine', exact: true }).click()
  await whose(/Roti canai/).getByRole('button', { name: 'Shared', exact: true }).click()
  await sheet.getByRole('button', { name: 'More people sharing item 3' }).click()
  await page.waitForTimeout(400)
  await expect(page).toHaveScreenshot('01-split-items.png', { fullPage: true, maxDiffPixelRatio: 1 })
})

test('split bill, evenly, with the receipt details open', async ({ page }) => {
  if (phone()) await page.setViewportSize({ width: 390, height: 1500 })
  await establishSession(page)
  await mockApi(page)
  const sheet = await receipt(page)
  await sheet.getByRole('tab', { name: 'Split evenly' }).click()
  await sheet.getByRole('button', { name: 'More people' }).click()
  await sheet.getByRole('button', { name: 'More people' }).click()
  await sheet.getByText('Receipt details').click()
  await page.waitForTimeout(400)
  await expect(page).toHaveScreenshot('02-split-evenly.png', { fullPage: true, maxDiffPixelRatio: 1 })
})

test('split bill on the narrowest phone with large text', async ({ page }) => {
  test.skip(!phone() || theme() === 'dark', 'One narrow light picture is enough.')
  await page.setViewportSize({ width: 320, height: 2600 })
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '125%' }))
  await establishSession(page)
  await mockApi(page)
  const sheet = await receipt(page)
  await sheet.getByRole('group', { name: /Teh tarik/ }).getByRole('button', { name: 'Mine', exact: true }).click()
  await sheet.getByRole('group', { name: /Roti canai/ }).getByRole('button', { name: 'Shared', exact: true }).click()
  await page.waitForTimeout(400)
  await expect(page).toHaveScreenshot('03-split-narrow-large-text.png', { fullPage: true, maxDiffPixelRatio: 1 })
})

async function accountsPage(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height })
  await page.clock.setFixedTime(new Date('2026-08-30T10:00:00+08:00'))
  await establishSession(page)
  await mockApi(page, { accounts, savingsGoals: LONG_GOALS as never, currentCycleBills: bills as never })
  await page.goto('/wealth/accounts?month=Jul&year=2026', { waitUntil: 'domcontentloaded' })
  await waitForStableLayout(page)
}

test('accounts with long and many commitments', async ({ page }) => {
  await accountsPage(page, phone() ? 390 : 1440, 3200)
  const rewards = page.locator('#bucket-account-group-Rewards')
  await rewards.getByText(/Set aside for \d+ commitments/).click().catch(() => undefined)
  await page.waitForTimeout(400)
  await expect(page).toHaveScreenshot('04-accounts.png', { fullPage: true, maxDiffPixelRatio: 1 })
})

test('accounts on the narrowest phone with large text', async ({ page }) => {
  test.skip(!phone() || theme() === 'dark', 'One narrow light picture is enough.')
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '125%' }))
  await accountsPage(page, 320, 3600)
  await expect(page.locator('#bucket-account-group-Rewards')).toBeVisible({ timeout: 15_000 })
  await page.waitForTimeout(600)
  await expect(page).toHaveScreenshot('05-accounts-narrow-large-text.png', { fullPage: true, maxDiffPixelRatio: 1 })
})

test('expense warning that reaches long and many commitments', async ({ page }) => {
  if (phone()) await page.setViewportSize({ width: 390, height: 1800 })
  await page.clock.setFixedTime(new Date('2026-08-10T04:00:00Z'))
  await establishSession(page)
  await mockApi(page, {
    accounts, savingsGoals: LONG_GOALS.slice(0, 4).map(item => ({ ...item, fundingBucket: 'Essentials' })) as never,
    currentCycleBills: bills.map(bill => ({ ...bill, ledgerCategory: 'Essentials' })) as never,
    dashboard: { categories: [
      { id: 'essentials', name: 'Essentials', allocation: 0.5, target: 0, incomeAllocated: 0, budget: 0, netChange: 0, spent: 0, remaining: 800 },
      { id: 'rewards', name: 'Rewards', allocation: 0.1, target: 0, incomeAllocated: 0, budget: 0, netChange: 0, spent: 0, remaining: 2100 },
    ] } as never,
  })
  await page.goto('/ledger')
  await openTransactionForm(page)
  const dialog = page.getByRole('dialog', { name: 'Add Transaction' })
  await dialog.getByPlaceholder('0.00', { exact: true }).fill('1500.00')
  await dialog.getByText('Food', { exact: true }).click().catch(() => undefined)
  await dialog.getByText('Essentials', { exact: true }).click().catch(() => undefined)
  await expect(dialog.getByText(/left this cycle/)).toBeVisible().catch(() => undefined)
  await dialog.getByText(/Set aside for \d+ commitments/).click().catch(() => undefined)
  await page.waitForTimeout(400)
  await expect(page).toHaveScreenshot('06-expense-warning.png', { fullPage: true, maxDiffPixelRatio: 1 })
})
