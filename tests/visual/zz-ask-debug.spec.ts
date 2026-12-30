// Temporary, side branch only.
import { expect, test } from '@playwright/test'
import { establishSession, mockApi, waitForStableLayout } from './visualTestSupport'

test.skip(!process.env.REVIEW_SHOTS, 'On request only.')
test('ask ai again', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-07-30T10:00:00+08:00'))
  await mockApi(page)
  await establishSession(page)
  const started = Date.now()
  const say = (...parts: unknown[]) => console.log('ASK', Date.now() - started, ...parts)
  page.on('console', message => say('console', message.type(), message.text().slice(0, 300)))
  page.on('pageerror', error => say('pageerror', String(error).slice(0, 300)))
  page.on('response', response => { if (response.url().includes('AiAssistantPanel')) say('response', response.status(), response.url()) })
  page.on('requestfailed', request => { if (request.url().includes('AiAssistantPanel')) say('failed', request.url()) })
  await page.route('**/assets/AiAssistantPanel-*.js', route => route.fulfill({ status: 404, contentType: 'text/plain', body: 'NOT_FOUND' }))
  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Neighbourhood Grocer', { exact: true })).toBeVisible({ timeout: 20_000 })
  await waitForStableLayout(page)
  const reloaded = page.waitForEvent('load')
  await page.getByRole('button', { name: 'Ask AI', exact: true }).click()
  await reloaded
  await expect(page.getByText('Neighbourhood Grocer', { exact: true })).toBeVisible({ timeout: 20_000 })
  await waitForStableLayout(page)
  say('second tap')
  await page.getByRole('button', { name: 'Ask AI', exact: true }).click()
  await expect(page.getByText('That did not load')).toBeVisible()
  await page.unroute('**/assets/AiAssistantPanel-*.js')
  for (const tap of ['third', 'fourth']) {
    say(tap, 'tap')
    await page.getByRole('button', { name: 'Ask AI', exact: true }).click({ timeout: 5_000 }).catch(error => say(String(error).slice(0, 400)))
    await page.waitForTimeout(3_000)
    say(tap, 'result', await page.getByRole('combobox', { name: 'Ask AI', exact: true }).count(), (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 500))
  }
  const url = await page.evaluate(() => [...document.querySelectorAll('link')].map(link => link.href).find(href => href.includes('AiAssistantPanel')) ?? performance.getEntriesByType('resource').map(entry => entry.name).find(name => name.includes('AiAssistantPanel')) ?? '')
  say('direct', url, await page.evaluate(address => import(address).then(() => 'imports', error => String(error)), url), await page.evaluate(address => import(`${address}?again`).then(() => 'imports', error => String(error)), url))
})
