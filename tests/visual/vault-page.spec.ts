import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'
import type { TaxReliefSharedCap } from '../../src/types'
import { establishSession, mockApi, vaultDocuments, waitForStableLayout } from './visualTestSupport'

const reliefs = [
  { id: 'lifestyle', name: 'Lifestyle', limit: 2_500, confirmedAmount: 2_500, pendingReviewAmount: 0, documentCount: 4, pendingReviewCount: 0 },
  { id: 'medical', name: 'Medical and check-ups', limit: 4_000, confirmedAmount: 700, pendingReviewAmount: 180, documentCount: 2, pendingReviewCount: 2 },
  { id: 'education', name: 'Education', limit: 2_500, confirmedAmount: 0, pendingReviewAmount: 0, documentCount: 0, pendingReviewCount: 0 },
]
const definitions = reliefs.map(({ id, name, limit }) => ({ id, name, limit, isInherited: false }))

async function openVault(page: Page, sharedCaps: TaxReliefSharedCap[] = []) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await establishSession(page)
  await mockApi(page, { documents: vaultDocuments, reliefCategories: definitions })
  await page.route(url => url.pathname.endsWith('/documents/overview'), route => {
    const taxYear = Number(new URL(route.request().url()).searchParams.get('taxYear') ?? 2026)
    const isThisYear = taxYear === 2026
    return route.fulfill({ json: {
      usage: { totalBytes: 344_064, documentCount: 2, quotaBytes: 1_073_741_824 },
      availableYears: [2026, 2025],
      retention: { taxYears: [], noticeWindowDays: 180, keepYears: 7 },
      selectedTaxYear: taxYear,
      currentTaxYear: 2026,
      summary: {
        taxYear,
        confirmedAmount: isThisYear ? 3_200 : 0,
        pendingReviewAmount: isThisYear ? 180 : 0,
        documentCount: isThisYear ? 2 : 0,
        categories: isThisYear ? reliefs : [],
      },
      reliefCategories: definitions,
      sharedCaps,
    } })
  })
  await page.goto('/vault', { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('2026-tax-return.pdf').first()).toBeVisible({ timeout: 15_000 })
  await waitForStableLayout(page)
}

test('Vault leads to the documents, with tax relief as one line above them', async ({ page }) => {
  await openVault(page)
  const isPhone = test.info().project.name.startsWith('mobile')

  // The year sits on the title's own line.
  const title = (await page.getByRole('heading', { name: 'Vault', exact: true }).boundingBox())!
  const year = (await page.getByRole('combobox', { name: 'Vault tax year' }).boundingBox())!
  expect(Math.abs((title.y + title.height / 2) - (year.y + year.height / 2))).toBeLessThanOrEqual(4)

  const relief = page.getByRole('region', { name: '2026 tax relief' })
  await expect(relief.getByText(/RM\s?3,200\.00 of RM\s?9,000\.00 claimed/)).toBeVisible()
  await expect(relief.getByRole('list')).toHaveCount(0)

  // The first document is clear of the tab bar without scrolling.
  const first = (await page.getByText('2026-tax-return.pdf').first().boundingBox())!
  expect(first.y + first.height).toBeLessThanOrEqual(isPhone ? 844 - 88 : page.viewportSize()!.height)

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
  const { violations } = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(violations.map(violation => `${violation.id}: ${violation.nodes[0]?.target}`)).toEqual([])
  await expect(page).toHaveScreenshot('vault-page.png')
})

test('the tax relief line opens in place and leads to a relief\'s documents', async ({ page }) => {
  await openVault(page)
  const relief = page.getByRole('region', { name: '2026 tax relief' })
  await relief.getByRole('button', { name: 'Details for 2026 tax relief' }).click()

  await expect(relief.getByRole('listitem')).toHaveCount(3)
  await expect(relief.getByText('Limit reached')).toBeVisible()
  await expect(relief.getByRole('button', { name: 'Manage limits' })).toBeVisible()
  await page.mouse.move(0, 0)
  await waitForStableLayout(page)
  await expect(relief).toHaveScreenshot('vault-relief-open.png')

  await relief.getByRole('button', { name: 'Show 2 docs in Medical and check-ups' }).click()
  await expect(page.getByRole('button', { name: 'Clear Medical and check-ups relief filter' })).toBeInViewport()

  // Another year keeps the view open, and the documents stay where they are while it loads.
  await page.getByRole('combobox', { name: 'Vault tax year' }).click()
  await page.getByRole('option', { name: '2025' }).click()
  await expect(page.getByRole('region', { name: '2025 tax relief' }).getByRole('listitem')).toHaveCount(3)
})

test('reliefs that share a cap stand under it, and the limits sheet sets the cap up', async ({ page }) => {
  // The narrowest phone is the hardest fit, so the phone projects run this one at 320 pixels.
  if (test.info().project.name.startsWith('mobile')) await page.setViewportSize({ width: 320, height: 844 })
  // Lifestyle is at its own 2,500 and Medical adds 700, which together pass the 3,000 they share.
  await openVault(page, [{ id: 'cap-1', name: 'Health and lifestyle', limit: 3_000, categoryIds: ['lifestyle', 'medical'] }])
  const width = page.viewportSize()!.width
  const fitsAcross = async (locator: Locator) => {
    const box = (await locator.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(width)
    return box
  }
  const relief = page.getByRole('region', { name: '2026 tax relief' })
  await expect(relief.getByText(/RM\s?3,000\.00 of RM\s?5,500\.00 claimed/)).toBeVisible()
  await relief.getByRole('button', { name: 'Details for 2026 tax relief' }).click()
  await waitForStableLayout(page)

  // The cap leads, its two reliefs follow in order, and the one that shares nothing comes last.
  const group = page.getByTestId('relief-cap-cap-1')
  await expect(group.getByRole('listitem')).toHaveCount(2)
  await expect(group.getByText(/Shared cap reached/)).toBeVisible()
  const boxes = []
  for (const row of [group.getByText('Health and lifestyle', { exact: true }), page.getByTestId('relief-row-lifestyle'), page.getByTestId('relief-row-medical'), page.getByTestId('relief-row-education')]) {
    boxes.push(await fitsAcross(row))
  }
  boxes.slice(1).forEach((box, index) => expect(box.y).toBeGreaterThanOrEqual(boxes[index].y + boxes[index].height - 1))
  // A relief's docs link lines up whether or not it shares a cap.
  const links = await Promise.all(['Lifestyle', 'Medical and check-ups'].map(async name =>
    (await group.getByRole('button', { name: new RegExp(`docs in ${name}$`) }).boundingBox())!))
  const alone = (await page.getByTestId('relief-row-education').getByText('No docs').boundingBox())!
  links.forEach(link => expect(Math.abs(link.x + link.width - alone.x - alone.width)).toBeLessThanOrEqual(1))
  const main = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(main.violations.map(violation => `${violation.id}: ${violation.nodes[0]?.target}`)).toEqual([])

  await relief.getByRole('button', { name: 'Manage limits' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('button', { name: 'Edit Health and lifestyle shared cap' }).click()
  await expect(sheet.getByRole('checkbox', { name: 'Lifestyle' })).toBeChecked()
  await expect(sheet.getByRole('checkbox', { name: 'Education' })).not.toBeChecked()
  for (const name of ['Lifestyle', 'Medical and check-ups', 'Education']) {
    const choice = sheet.locator('label').filter({ has: page.getByRole('checkbox', { name }) })
    expect((await fitsAcross(choice)).height).toBeGreaterThanOrEqual(44)
  }
  await sheet.getByRole('button', { name: 'Save', exact: true }).scrollIntoViewIfNeeded()
  await waitForStableLayout(page)
  await fitsAcross(sheet.getByRole('button', { name: 'Save', exact: true }))
  const dialog = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(dialog.violations.map(violation => `${violation.id}: ${violation.nodes[0]?.target}`)).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
})

test('the Vault controls fit a 320 pixel phone', async ({ page }) => {
  test.skip(test.info().project.name !== 'mobile-light', 'One narrow width proves the fit.')
  await page.setViewportSize({ width: 320, height: 844 })
  await openVault(page)

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  const sort = page.getByRole('combobox', { name: 'Sort vault documents' }).locator('span.truncate')
  expect(await sort.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  for (const name of ['Upload', 'Select', 'Filter documents by relief']) {
    const box = (await page.getByRole('button', { name, exact: true }).boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(320)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }
})
