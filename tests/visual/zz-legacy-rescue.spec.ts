// Temporary, side branch only: the release that is live today, stranded, then this one deployed.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { establishSession, mockApi, openTransactionForm } from './visualTestSupport'

test.skip(!process.env.REVIEW_SHOTS, 'On request only.')
test.use({ serviceWorkers: 'allow' })
const types: Record<string, string> = {
  '.css': 'text/css', '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2',
}
let server: Server
let origin = ''
let root = path.resolve('dist-old')
const misses: string[] = []
test.beforeEach(async () => {
  root = path.resolve('dist-old')
  misses.length = 0
  server = createServer((request, response) => {
    const { pathname } = new URL(request.url || '/', 'http://localhost')
    const requested = path.join(root, decodeURIComponent(pathname))
    const exists = existsSync(requested) && statSync(requested).isFile()
    if (pathname.startsWith('/assets/') && !exists) {
      misses.push(pathname)
      response.writeHead(404, { 'Content-Type': 'text/plain', 'Cache-Control': 'public, max-age=31536000, immutable' })
      response.end('NOT_FOUND')
      return
    }
    const file = exists ? requested : path.join(root, 'index.html')
    response.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream')
    response.setHeader('Cache-Control', pathname.includes('AiAssistantPanel') ? 'no-store' : pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate')
    response.end(readFileSync(file))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterEach(async () => {
  server.closeAllConnections()
  await new Promise<void>(resolve => server.close(() => resolve()))
})
const worker = (page: Page) => page.evaluate(async () => {
  const registration = await navigator.serviceWorker.getRegistration()
  return { active: registration?.active?.state, controlled: Boolean(navigator.serviceWorker.controller), waiting: Boolean(registration?.waiting), installing: Boolean(registration?.installing) }
})
const build = (page: Page) => page.locator('script[type="module"][src]').first().getAttribute('src')

async function install(page: Page) {
  await page.clock.setFixedTime(new Date('2026-07-30T10:00:00+08:00'))
  await establishSession(page)
  await mockApi(page)
  await page.goto(`${origin}/ledger`)
  await expect(page.getByText('Neighbourhood Grocer', { exact: true })).toBeVisible({ timeout: 20_000 })
  await expect.poll(() => worker(page), { timeout: 60_000 }).toMatchObject({ active: 'activated' })
  await page.reload()
  await expect.poll(() => worker(page)).toMatchObject({ controlled: true })
}

/** Follows the handover without touching the page, and says how long it took. */
async function untilTakenOver(page: Page, label: string) {
  const started = Date.now()
  let last = ''
  while (Date.now() - started < 120_000) {
    const state = JSON.stringify([await worker(page), await page.evaluate(() => caches.has('replaced-release-files'))])
    if (state !== last) console.log('LEGACY', label, Date.now() - started, 'ms', state)
    last = state
    if (/"waiting":false,"installing":false},true/.test(state) && /"activated"/.test(state)) return
    await page.waitForTimeout(250)
  }
}
async function strand(page: Page) {
  await install(page)
  await expect(page.getByText('Neighbourhood Grocer', { exact: true })).toBeVisible({ timeout: 20_000 })
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('app-assets')).keys()).map(request => request.url).join()), { timeout: 20_000 }).toContain('AiAssistantPanel')
  await page.waitForTimeout(1_000)
  await page.evaluate(async () => { await caches.delete('app-assets'); localStorage.setItem('probe', 'kept') })
  root = path.resolve('dist')
}

test('stranded old app gets out with its own Reload button', async ({ page }) => {
  test.setTimeout(240_000)
  await strand(page)
  const old = await build(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible({ timeout: 30_000 })
  await expect(page).toHaveScreenshot('10-old-app-stranded.png', { maxDiffPixelRatio: 1 })
  await untilTakenOver(page, 'screen left open')
  await page.getByRole('button', { name: 'Reload app' }).click()
  await expect(page.getByText('Neighbourhood Grocer', { exact: true })).toBeVisible({ timeout: 30_000 })
  expect(await build(page)).not.toBe(old)
  expect(await page.evaluate(() => localStorage.getItem('probe'))).toBe('kept')
  await expect(page).toHaveScreenshot('12-old-app-after-reload.png', { maxDiffPixelRatio: 1 })
})

test('stranded old app is fine the next time it is opened', async ({ page, context }) => {
  test.setTimeout(240_000)
  await strand(page)
  const old = await build(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(8_000)
  await page.close()
  const next = await context.newPage()
  await next.clock.setFixedTime(new Date('2026-07-30T10:00:00+08:00'))
  await mockApi(next)
  await next.goto(`${origin}/ledger`)
  await next.waitForTimeout(3_000)
  console.log('LEGACY reopened', await build(next) === old ? 'still old' : 'new', JSON.stringify(await worker(next)))
  await expect(next.getByText('Neighbourhood Grocer', { exact: true })).toBeVisible({ timeout: 30_000 })
})

test('an old app in use keeps working, form and all, after this release takes over', async ({ page }) => {
  test.setTimeout(180_000)
  await install(page)
  const old = await build(page)
  await openTransactionForm(page)
  const form = page.getByRole('dialog', { name: 'Add Transaction' })
  const amount = form.getByPlaceholder('0.00', { exact: true })
  await amount.fill('12.50')
  root = path.resolve('dist')
  await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update() })
  await expect.poll(() => page.evaluate(() => caches.has('replaced-release-files')), { timeout: 60_000 }).toBe(true)
  await expect.poll(() => worker(page), { timeout: 60_000 }).toMatchObject({ active: 'activated', waiting: false, installing: false })
  await expect(amount).toHaveValue('12.50')
  await page.keyboard.press('Escape')
  await expect(form).toHaveCount(0, { timeout: 15_000 })
  // Pages this session never opened: their files come from what the new worker kept.
  for (const name of ['Insights', 'Plan', 'Wealth']) {
    await page.getByRole('link', { name, exact: true }).or(page.getByRole('button', { name, exact: true })).first().click()
    await page.waitForTimeout(1_500)
    await expect(page.getByText('Something went wrong')).toHaveCount(0)
  }
  console.log('OLD PAGE build', await build(page), old, 'misses', misses.join(','))
  expect(await build(page)).toBe(old)
  expect(misses).toEqual([])
})
