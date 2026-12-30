// Temporary, side branch only: real browser pictures of the changed screens for review. Runs only
// when REVIEW_SHOTS is set, so the normal visual run skips it.
import { expect, test } from '@playwright/test'
import { establishSession, mockApi, waitForStableLayout } from './visualTestSupport'

test.skip(!process.env.REVIEW_SHOTS, 'Review pictures are drawn on request only.')
test.use({ actionTimeout: 10_000 })
test.skip(() => !/^(mobile|desktop)-(light|dark)$/.test(test.info().project.name), 'Phone and desktop only.')

const phone = () => test.info().project.name.startsWith('mobile')

// When a scene fails, keep what the screen showed instead, so the cause can be seen.
test.afterEach(async ({ page }, info) => {
  if (info.status !== info.expectedStatus) {
    await expect(page).toHaveScreenshot(`failed-${info.title.replace(/\W+/g, '-')}.png`, { fullPage: true, maxDiffPixelRatio: 1, timeout: 5000 }).catch(() => undefined)
  }
})

test('commitment form with its bucket choice open', async ({ page }) => {
  if (phone()) await page.setViewportSize({ width: 390, height: 1400 })
  await establishSession(page)
  await mockApi(page)
  await page.goto('/plan/commitments', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Add commitment' }).first().click({ timeout: 30_000 })
  const sheet = page.getByRole('dialog', { name: 'Add Commitment' })
  await sheet.getByLabel('Goal name').fill('Road tax and car service').catch(() => undefined)
  await sheet.getByRole('combobox', { name: 'Commitment funding bucket' }).click()
  await expect(page.getByRole('option', { name: 'Essentials' })).toBeVisible()
  await waitForStableLayout(page)
  await page.waitForTimeout(400)
  await expect(page).toHaveScreenshot('01-commitment-bucket-choice.png', { fullPage: true, maxDiffPixelRatio: 1 })
})
