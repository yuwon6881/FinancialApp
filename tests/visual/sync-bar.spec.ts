import { expect, test, type Page } from '@playwright/test'
import { establishSession, FIRST_LOAD, mockApi, openTransactionForm, waitForStableLayout } from './visualTestSupport'

async function addDraft(page: Page) {
  await openTransactionForm(page)
  const form = page.getByRole('dialog', { name: 'Add Transaction' })
  await form.getByLabel('Transaction description', { exact: false }).fill('Queued groceries')
  await form.getByRole('textbox', { name: /Amount/ }).fill('20.00')
  await form.getByRole('radiogroup', { name: 'Quick categories' }).getByRole('radio', { name: 'Food', exact: true }).click()
  await form.getByRole('radiogroup', { name: 'From bucket' }).getByRole('radio', { name: 'Essentials', exact: true }).click()
  await form.getByRole('button', { name: 'Add Transaction', exact: true }).click()
  await expect(form).toBeHidden()
  await waitForStableLayout(page)
}

/** Notes where the page starts on every frame from here on, in `window.pageTops`. */
const watchPageTop = (page: Page) => page.evaluate(() => {
  const tops = new Set<number>()
  Object.assign(window, { pageTops: tops })
  const main = document.getElementById('main-content')!
  const read = () => {
    tops.add(Math.round((main.getBoundingClientRect().top + scrollY) * 10) / 10)
    requestAnimationFrame(read)
  }
  read()
})

test('the page stays exactly where it is while a change syncs', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-07-30T10:00:00+08:00'))
  await establishSession(page)
  await mockApi(page)
  let release = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/transactions', async route => {
    if (route.request().method() !== 'POST') return route.fallback()
    await held
    await route.fulfill({ status: 201, json: route.request().postDataJSON() })
  })
  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Neighbourhood Grocer', { exact: true })).toBeVisible(FIRST_LOAD)

  await addDraft(page)
  const bar = page.locator('.nav-activity-bar')
  await expect(bar).toHaveCount(0)
  await watchPageTop(page)
  await page.getByRole('button', { name: 'Add 1 draft to Ledger', exact: true }).click()
  await expect(bar).toBeVisible()
  // It runs along the very top edge, over the page rather than in it.
  expect(await bar.evaluate(element => element.getBoundingClientRect().top)).toBe(0)
  await page.waitForTimeout(500)
  release()
  await expect(bar).toHaveCount(0)
  await page.waitForTimeout(200)

  expect(await page.evaluate(() => [...(window as unknown as { pageTops: Set<number> }).pageTops])).toHaveLength(1)
})

test.describe('after a failed attempt', () => {
  test.use({ reducedMotion: 'no-preference' })

  test('the message about it slides the page down and back rather than jumping it', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-07-30T10:00:00+08:00'))
    await establishSession(page)
    await mockApi(page)
    let posts = 0
    await page.route('**/api/transactions', route => {
      if (route.request().method() !== 'POST') return route.fallback()
      posts += 1
      return posts === 1
        ? route.fulfill({ status: 500, json: { message: 'Internal error' } })
        : route.fulfill({ status: 201, json: route.request().postDataJSON() })
    })
    await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
    await expect(page.getByText('Neighbourhood Grocer', { exact: true })).toBeVisible(FIRST_LOAD)
    await addDraft(page)
    const movement = () => page.evaluate(() => [...(window as unknown as { pageTops: Set<number> }).pageTops])
    await watchPageTop(page)
    const [start] = await movement()

    const message = page.getByRole('region', { name: 'Sync pending' })
    await page.getByRole('button', { name: 'Add 1 draft to Ledger', exact: true }).click()
    await expect(message).toBeVisible()
    await waitForStableLayout(page)
    const lowest = Math.max(...await movement())
    expect(lowest).toBeGreaterThan(start + 40)
    // It passed through places in between on the way.
    expect((await movement()).some(top => top > start + 2 && top < lowest - 2)).toBe(true)

    await message.getByRole('button', { name: 'Retry', exact: true }).click()
    await expect(message).toHaveCount(0)
    expect(await page.evaluate(() => document.getElementById('main-content')!.getBoundingClientRect().top + scrollY)).toBeCloseTo(start, 0)
  })
})
