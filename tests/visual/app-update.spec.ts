import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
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
/** Whether that release also renamed files, as one that changed the app does. The old names are gone. */
let renamed = false

/** The entry and the Ask AI panel, which the install leaves out, under the names of the next release. */
const nextNames = () => readdirSync(path.join(root, 'assets')).flatMap(file => {
  const hash = /^(?:index|AiAssistantPanel)-([\w-]{8})\.js$/.exec(file)?.[1]
  return hash ? [[hash, `next${hash.slice(4)}`] as const] : []
})
const swap = (text: string, direction: 'forward' | 'back') => nextNames()
  .reduce((result, [current, next]) => direction === 'forward' ? result.replaceAll(current, next) : result.replaceAll(next, current), text)

test.beforeEach(async () => {
  release = 1
  renamed = false
  server = createServer((request, response) => {
    const { pathname } = new URL(request.url || '/', 'http://localhost')
    const isAsset = pathname.startsWith('/assets/')
    const requested = path.join(root, renamed ? swap(decodeURIComponent(pathname), 'back') : decodeURIComponent(pathname))
    const exists = requested.startsWith(root) && existsSync(requested) && statSync(requested).isFile()
    // Like the host: a file of another release is not found, and any other address opens the app.
    if (isAsset && (!exists || (renamed && swap(pathname, 'forward') !== pathname))) {
      response.writeHead(404, { 'Content-Type': 'text/plain', 'Cache-Control': 'public, max-age=31536000, immutable' })
      response.end('NOT_FOUND')
      return
    }
    const file = exists ? requested : path.join(root, 'index.html')
    const type = types[path.extname(file)] || 'application/octet-stream'
    response.setHeader('Content-Type', type)
    response.setHeader('Cache-Control', 'no-store')
    if (!/html|javascript/.test(type)) {
      response.end(readFileSync(file))
      return
    }
    let text = readFileSync(file, 'utf8')
    if (renamed) text = swap(text, 'forward')
    if (pathname === '/sw.js') {
      if (renamed) text = text.replace(/"revision":"\w+","url":"index\.html"/, `"revision":"release-${release}","url":"index.html"`)
      text += `\n// release ${release}`
    }
    response.end(text)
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

test('an app whose release was replaced still opens, then moves itself to the new one', async ({ page, context }) => {
  test.setTimeout(120_000)
  // Playwright's own page checks count as user gestures; this is an app nobody has touched yet.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { hasBeenActive: false } })
  })
  const build = () => page.locator('script[type="module"][src]').first().getAttribute('src')
  await openApp(page)
  await expect.poll(() => worker(page), { timeout: 60_000 }).toMatchObject({ active: true })
  await page.reload()
  await expect.poll(() => worker(page)).toMatchObject({ controlled: true })
  const before = await build()

  // A device that installed this release but never opened it has no copy of the Ask AI file.
  await page.evaluate(async () => {
    await caches.delete('app-assets')
    localStorage.setItem('update-probe', 'kept')
  })
  const crashes: string[] = []
  page.on('console', message => { if (message.text().startsWith('[ErrorBoundary]')) crashes.push(message.text()) })
  release = 2
  renamed = true
  await page.reload()

  // The old worker can look busy to the browser for minutes; stopping it makes the handover land now.
  const devtools = await context.newCDPSession(page)
  await devtools.send('ServiceWorker.enable')
  await expect.poll(async () => {
    const state = await worker(page).catch(() => null)
    if (state?.waiting) await devtools.send('ServiceWorker.stopAllWorkers')
    return build().catch(() => before)
  }, { timeout: 45_000, intervals: [1_000] }).not.toBe(before)

  await expect(page.getByText('Neighbourhood Grocer', { exact: true })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('button', { name: 'Ask AI', exact: true })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('update-probe'))).toBe('kept')
  expect(crashes).toEqual([])
})
