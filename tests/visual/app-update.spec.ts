import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { establishSession, mockApi, openTransactionForm } from './visualTestSupport'

const root = path.resolve('dist')
const types: Record<string, string> = {
  '.css': 'text/css', '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2',
}

test.use({ serviceWorkers: 'allow' })

let server: Server
let origin = ''
/** A worker script with different bytes is all a browser needs to treat a deploy as new. */
let release = 1

test.beforeEach(async () => {
  release = 1
  server = createServer((request, response) => {
    const { pathname } = new URL(request.url || '/', 'http://localhost')
    const requested = path.join(root, decodeURIComponent(pathname))
    const file = requested.startsWith(root) && existsSync(requested) && statSync(requested).isFile()
      ? requested
      : path.join(root, 'index.html')
    response.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream')
    response.setHeader('Cache-Control', 'no-store')
    if (pathname === '/sw.js') response.end(`${readFileSync(file, 'utf8')}\n// release ${release}`)
    else createReadStream(file).pipe(response)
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
  return {
    active: registration?.active?.state === 'activated',
    controlled: Boolean(navigator.serviceWorker.controller),
    waiting: Boolean(registration?.waiting),
  }
})

async function openApp(page: Page) {
  await page.clock.setFixedTime(new Date('2026-07-30T10:00:00+08:00'))
  await establishSession(page)
  await mockApi(page)
  await page.goto(`${origin}/ledger`)
  await expect(page.getByText('Neighbourhood Grocer', { exact: true })).toBeVisible({ timeout: 20_000 })
}

test('a new release never reloads over an entry being typed', async ({ page, context }) => {
  // The first visit installs the whole offline copy before anything here can start.
  test.setTimeout(120_000)
  await openApp(page)
  await expect.poll(() => worker(page), { timeout: 60_000 }).toMatchObject({ active: true })
  await page.reload()
  await expect.poll(() => worker(page)).toMatchObject({ controlled: true })

  await openTransactionForm(page)
  const form = page.getByRole('dialog', { name: 'Add Transaction' })
  const amount = form.getByPlaceholder('0.00', { exact: true })
  await amount.fill('12.50')
  await page.evaluate(() => { document.documentElement.dataset.sameDocument = 'yes' })
  const sameDocument = () => page.locator('html[data-same-document]').count()

  release = 2
  await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update() })
  await expect.poll(() => worker(page), { timeout: 30_000 }).toMatchObject({ waiting: true })

  // A second tab starts fresh, so it moves to the new release at once and takes this tab with it.
  const second = await context.newPage()
  // Playwright's own page checks count as user gestures; this tab stands for one nobody touched.
  await second.addInitScript(() => {
    Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { hasBeenActive: false } })
  })
  await openApp(second)
  // The browser holds the handover for as long as the old worker looks busy, which can be minutes.
  // Stopping that worker makes it land now.
  const devtools = await context.newCDPSession(second)
  await devtools.send('ServiceWorker.enable')
  await expect.poll(async () => {
    const state = await worker(page)
    if (state.waiting) await devtools.send('ServiceWorker.stopAllWorkers')
    return state
  }, { timeout: 30_000, intervals: [1_000] }).toMatchObject({ waiting: false, active: true })
  // The second tab stays open: closing it just after its worker was stopped can hang the browser.
  // The old behaviour reloaded within a second or two of the takeover.
  await page.waitForTimeout(3_000)
  expect(await sameDocument()).toBe(1)
  await expect(amount).toHaveValue('12.50')

  await page.bringToFront()
  await page.keyboard.press('Escape')
  // The fixed clock stretches the closing animation to about four seconds; it takes 0.3 for real.
  await expect(form).toHaveCount(0, { timeout: 15_000 })
  expect(await sameDocument()).toBe(1)

  // Switching away with nothing open is when the new release loads.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(sameDocument).toBe(0)
  await expect(page.getByText('Neighbourhood Grocer', { exact: true })).toBeVisible()
})
