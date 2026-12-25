import { expect, test } from '@playwright/test'
import { establishSession, mockApi } from './visualTestSupport'

const tileName = /total still owed.*breakdown/i
const breakdownName = 'Total Still Owed Distribution'

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-23T10:00:00+08:00'))
  await establishSession(page)
  await mockApi(page, {
    loans: Array.from({ length: 8 }, (_, index) => ({
      id: `loan-${index}`, name: index === 0 ? 'Xiaomi 18 pro installment' : `Household loan ${index}`,
      recurringPaymentId: `bill-${index}`, openingPrincipal: 9_000, trackingStartDate: '2026-01-01', annualRatePercent: 0,
      termPeriods: 12, interestMethod: 'ReducingBalance', scheduleStatus: 'Complete',
      snapshot: {
        outstandingBalance: 8_000 - index, scheduledPayment: 750, totalScheduledInterest: 0,
        totalInterestPaid: 0, payments: [], futureSchedule: [],
      },
    })),
  })
  await page.goto('/plan/loans', { waitUntil: 'domcontentloaded' })
})

test('mouse can move from a loan total into the wider breakdown and scroll', async ({ page, hasTouch }) => {
  test.skip(hasTouch, 'Requires a mouse.')
  const tile = page.getByRole('button', { name: tileName })
  const breakdown = page.getByRole('dialog', { name: breakdownName })
  await tile.hover()
  await expect(breakdown).toBeVisible()
  const tileBounds = (await tile.boundingBox())!
  const panelBounds = (await breakdown.boundingBox())!
  expect(panelBounds.width).toBeGreaterThanOrEqual(480)
  expect(panelBounds.x + panelBounds.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  const list = breakdown.getByLabel(`${breakdownName} list`)
  const listBounds = (await list.boundingBox())!
  const pointerX = Math.max(tileBounds.x, listBounds.x) + 24
  const tileBottom = tileBounds.y + tileBounds.height
  expect(panelBounds.y).toBeGreaterThan(tileBottom)
  await page.mouse.move(pointerX, tileBottom + (panelBounds.y - tileBottom) / 2)
  await page.mouse.move(pointerX, listBounds.y + 24, { steps: 4 })
  await page.mouse.wheel(0, 240)
  await expect.poll(() => list.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
  await expect(breakdown).toBeVisible()

  await page.mouse.move(1, 1)
  await expect(breakdown).toBeHidden()
  await tile.click()
  await page.mouse.move(1, 1)
  await expect(breakdown).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(breakdown).toBeHidden()
})

test('tapping a loan total opens the mobile breakdown sheet', async ({ page, hasTouch }) => {
  test.skip(!hasTouch, 'Requires a touch viewport.')
  const tile = page.getByRole('button', { name: tileName })
  const sheet = page.getByRole('dialog', { name: breakdownName })
  await expect(sheet).toBeHidden()
  await tile.tap()
  await expect(sheet).toBeVisible()
  await expect(sheet.getByText('Xiaomi 18 pro installment', { exact: true })).toBeVisible()
  await page.touchscreen.tap(8, 8)
  await expect(sheet).toBeHidden()
})
