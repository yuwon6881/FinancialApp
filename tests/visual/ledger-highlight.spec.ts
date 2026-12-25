import { expect, test } from '@playwright/test'
import { establishSession, mockApi, waitForStableLayout } from './visualTestSupport'

test('Insights opens Food activity with the six-cycle bounds on the first request', async ({ page }) => {
  const transactions = [{
    id: 'older-food', date: '2026-04-15', description: 'Earlier Food purchase',
    category: 'Food', ledgerCategory: 'Essentials', amount: -30,
  }]
  await mockApi(page, {
    transactions,
    insights: { last6CategoryBreakdown: [{ category: 'Food', amount: 30 }] },
  })
  await establishSession(page)
  await page.goto('/insights?month=Jul&year=2026&section=spending')
  const outflow = page.getByRole('heading', { name: 'Outflow categories' }).locator('../..').locator('..')
  await outflow.getByRole('button', { name: 'Last 6 cycles' }).click()

  const pagedRequest = page.waitForRequest(request => {
    const url = new URL(request.url())
    return url.pathname.endsWith('/transactions') && url.searchParams.has('page')
  })
  await outflow.getByRole('button', { name: /^Food:.*%/ }).click()
  const url = new URL((await pagedRequest).url())
  expect(url.searchParams.get('category')).toBe('Food')
  expect(url.searchParams.get('startDate')).toBe('2026-02-28')
  expect(url.searchParams.get('endDate')).toBe('2026-08-27')
  await expect(page.getByText('Earlier Food purchase')).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page).not.toHaveURL(/filters=Food/)
})

// The suite runs with reduced motion, which switches the row entrance off and so hides the very
// restart this guards against; this test needs the real animations.
test.describe('with motion', () => {
  test.use({ reducedMotion: 'no-preference' })

  test('desktop ledger row never fades out again when its highlight ends', async ({ page }) => {
    test.skip(!test.info().project.name.startsWith('desktop'), 'Desktop projects only')

    const transactions = Array.from({ length: 3 }, (_, index) => ({
      id: `tx-probe-${index + 1}`,
      accountId: 'account-visual-essentials',
      date: '2026-08-01',
      description: `Probe row ${index + 1}`,
      category: 'Food',
      ledgerCategory: 'Essentials',
      amount: -10 - (index + 1),
    }))

    await mockApi(page, { transactions })
    await establishSession(page)
    await page.goto('/ledger?tx=tx-probe-1', { waitUntil: 'domcontentloaded' })
    const row = page.locator('tr').filter({ hasText: 'Probe row 1' })
    await expect(row).toHaveClass(/search-target-highlight/, { timeout: 3000 })

    // Sample the row's opacity every frame across the end of the highlight. Samples in the first
    // second are skipped: a cold start can still be inside the row's own entrance fade, and only
    // a dip after that is the row blinking.
    const lowestOpacity = await row.evaluate(el => new Promise<number>(resolve => {
      let lowest = 1
      let sawRemoval = false
      let settledFrames = 0
      const startedAt = performance.now()
      const sample = () => {
        if (performance.now() - startedAt > 1000) lowest = Math.min(lowest, Number(getComputedStyle(el).opacity))
        if (!el.classList.contains('search-target-highlight')) sawRemoval = true
        settledFrames = sawRemoval ? settledFrames + 1 : 0
        if (settledFrames > 30) resolve(lowest)
        else requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    }))
    expect(lowestOpacity).toBe(1)
  })
})

test('desktop ledger row highlight maintains stable row height and cell borders', async ({ page }) => {
  test.skip(!test.info().project.name.startsWith('desktop'), 'Desktop projects only')

  const transactions = Array.from({ length: 6 }, (_, index) => ({
    id: `tx-probe-${index + 1}`,
    accountId: 'account-visual-essentials',
    date: '2026-08-01',
    description: `Probe row ${index + 1}`,
    category: 'Food',
    ledgerCategory: 'Essentials',
    amount: -10 - (index + 1),
  }))

  await mockApi(page, { transactions })
  await establishSession(page)
  await page.goto('/ledger?tx=tx-probe-1', { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('text=Probe row 1')

  const row = page.locator('tr').filter({ hasText: 'Probe row 1' })
  await expect(row).toBeVisible()

  const readMetrics = () =>
    page.evaluate(() => {
      const targetRow = Array.from(document.querySelectorAll('tr')).find(r => r.textContent?.includes('Probe row 1'))
      if (!targetRow) return null
      const firstCell = targetRow.querySelector('td')
      if (!firstCell) return null
      const card = targetRow.closest('table')?.parentElement?.parentElement
      if (!card) return null
      return {
        height: targetRow.getBoundingClientRect().height,
        borderBottomWidth: getComputedStyle(firstCell).borderBottomWidth,
        cardBottom: card.getBoundingClientRect().bottom,
      }
    })

  // Sample before highlight class is applied (poll briefly while class is not yet present)
  let before = await readMetrics()
  for (let i = 0; i < 20; i++) {
    const hasHighlight = await row.evaluate(el => el.classList.contains('search-target-highlight'))
    if (!hasHighlight && before) {
      break
    }
    await page.waitForTimeout(10)
    before = await readMetrics()
  }

  expect(before).not.toBeNull()

  // Wait for the highlight to be applied
  await expect(row).toHaveClass(/search-target-highlight/, { timeout: 3000 })
  const during = await readMetrics()
  expect(during).not.toBeNull()

  // Wait for the highlight to be removed (2600ms lifetime)
  await expect(row).not.toHaveClass(/search-target-highlight/, { timeout: 6000 })
  const after = await readMetrics()
  expect(after).not.toBeNull()

  if (!before || !during || !after) {
    throw new Error('Failed to sample row metrics during all phases')
  }

  // The jump this guards against happens when the highlight ends, so compare the highlighted
  // state with the settled one. The 'before' sample can still be inside the list's entrance
  // animation, whose transform moves bounding boxes without any layout change, so it is only
  // trusted for what an animation cannot affect: the cell border width.
  expect(Math.abs(after.height - during.height)).toBeLessThanOrEqual(0.5)
  expect(Math.abs(after.cardBottom - during.cardBottom)).toBeLessThanOrEqual(0.5)

  // Cell border bottom width must never change
  expect(during.borderBottomWidth).toBe(before.borderBottomWidth)
  expect(after.borderBottomWidth).toBe(before.borderBottomWidth)

  await waitForStableLayout(page)
})

test.describe('with motion, one ring', () => {
  test.use({ reducedMotion: 'no-preference' })

  test('desktop ledger row highlight draws one ring, not a row outline as well', async ({ page }) => {
    test.skip(!test.info().project.name.startsWith('desktop'), 'Desktop projects only')

    await mockApi(page, {
      transactions: [{
        id: 'tx-ring', accountId: 'account-visual-essentials', date: '2026-08-01',
        description: 'Ring probe', category: 'Food', ledgerCategory: 'Essentials', amount: -12,
      }],
    })
    await establishSession(page)
    await page.goto('/ledger?tx=tx-ring', { waitUntil: 'domcontentloaded' })
    const row = page.locator('tr').filter({ hasText: 'Ring probe' })
    await expect(row).toHaveClass(/search-target-highlight/, { timeout: 3000 })

    const styles = await row.evaluate(el => ({
      rowAnimation: getComputedStyle(el).animationName,
      rowOutline: getComputedStyle(el).outlineStyle,
      cellAnimation: getComputedStyle(el.querySelector('td')!).animationName,
    }))
    expect(styles.rowAnimation).toBe('none')
    expect(styles.rowOutline).toBe('none')
    expect(styles.cellAnimation).toContain('search-target-highlight-cell')
  })
})
