import { expect, test, type Locator, type Page } from '@playwright/test'
import { establishSession, FIRST_LOAD, mockApi, waitForStableLayout } from './visualTestSupport'

test.use({ reducedMotion: 'no-preference' })

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-08-09T10:00:00+08:00'))
  await establishSession(page)
  await mockApi(page)
})

/** A real finger: the browser decides itself what is a scroll, a tap or a swipe. */
async function drag(page: Page, from: { x: number; y: number }, dx: number, dy = 0) {
  const client = await page.context().newCDPSession(page)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number }[]) =>
    client.send('Input.dispatchTouchEvent', { type, touchPoints: points })
  await send('touchStart', [from])
  for (let step = 1; step <= 6; step += 1) {
    await send('touchMove', [{ x: from.x + (dx * step) / 6, y: from.y + (dy * step) / 6 }])
  }
  await send('touchEnd', [])
  await client.detach()
}

async function middleOf(target: Locator) {
  const box = (await target.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** Notes every slide of the page: the side it came in from, as the sign of its first offset. */
async function watchSlides(page: Page) {
  await page.addInitScript(() => {
    const seen: number[] = []
    Object.assign(window, { cycleSlides: seen })
    const animate = Element.prototype.animate
    Element.prototype.animate = function (this: Element, frames, options) {
      const start = Array.isArray(frames) ? String((frames[0] as Keyframe | undefined)?.transform ?? '') : ''
      const offset = /^translateX\((-?\d+)px\)$/.exec(start)
      if (offset) seen.push(Math.sign(Number(offset[1])))
      return animate.call(this, frames, options)
    }
  })
  return () => page.evaluate(() => (window as unknown as { cycleSlides: number[] }).cycleSlides)
}

test('swiping the cycle picker moves one cycle and slides the page the same way', async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 640, 'touch')
  const slides = await watchSlides(page)
  await page.goto('/insights', { waitUntil: 'domcontentloaded' })
  const picker = page.getByRole('combobox', { name: 'Report cycle', exact: true })
  await expect(picker).toContainText('Jul', FIRST_LOAD)
  await waitForStableLayout(page)
  const pages = await page.evaluate(() => history.length)

  await drag(page, await middleOf(picker), 110)
  await expect(page).toHaveURL(/month=Jun/)
  await expect(picker).toBeEnabled()
  await drag(page, await middleOf(picker), -110)
  await expect(page).toHaveURL(/month=Jul/)
  await expect(picker).toBeEnabled()

  // One cycle each, from the matching side; no list opened, and the browser never went back.
  expect(await slides()).toEqual([-1, 1])
  await expect(page.getByRole('listbox')).toHaveCount(0)
  expect(await page.evaluate(() => history.length)).toBe(pages + 2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('the arrows, a tap and a scroll on the picker still do what they did', async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 640, 'touch')
  const slides = await watchSlides(page)
  await page.goto('/insights', { waitUntil: 'domcontentloaded' })
  const picker = page.getByRole('combobox', { name: 'Report cycle', exact: true })
  await expect(picker).toBeEnabled(FIRST_LOAD)
  await waitForStableLayout(page)
  const address = page.url()

  const point = await middleOf(picker)
  await page.touchscreen.tap(point.x, point.y)
  await expect(page.getByRole('listbox')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('listbox')).toHaveCount(0)

  await drag(page, await middleOf(picker), 12, -160)
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0)
  await page.evaluate(() => scrollTo(0, 0))
  // The left edge of the screen belongs to the browser's own back gesture.
  await drag(page, { x: 18, y: (await middleOf(picker)).y }, 150)
  expect(page.url()).toBe(address)
  expect(await slides()).toEqual([])

  await page.getByRole('button', { name: 'Previous cycle' }).click()
  await expect(page).toHaveURL(/month=Jun/)
  expect(await slides()).toEqual([-1])
})

test('swiping a row beneath the picker moves the row, never the cycle', async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 640, 'touch')
  const slides = await watchSlides(page)
  await page.goto('/activity', { waitUntil: 'domcontentloaded' })
  const row = page.getByText('Neighbourhood Grocer').first()
  await expect(row).toBeVisible(FIRST_LOAD)
  await waitForStableLayout(page)
  const address = page.url()
  const before = (await row.boundingBox())!.x

  await drag(page, { ...(await middleOf(row)), x: 300 }, -180)
  await expect.poll(async () => (await row.boundingBox())!.x).toBeLessThan(before - 40)
  expect(page.url()).toBe(address)
  expect(await slides()).toEqual([])
})

const ROWS = [
  { place: 'Accounts', address: '/wealth/accounts', row: /^Details for / },
  { place: 'Insights', address: '/insights', row: / details$/ },
] as const

for (const { place, address, row } of ROWS) {
  test(`a row on ${place} opens at the shared speed and stays under the finger`, async ({ page }) => {
    await page.goto(address, { waitUntil: 'domcontentloaded' })
    const rows = page.getByRole('button', { name: row })
    await expect(rows.first()).toBeVisible(FIRST_LOAD)
    await waitForStableLayout(page)
    const first = rows.first()
    await first.scrollIntoViewIfNeeded()

    const motion = await first.evaluate(async button => {
      const body = document.getElementById(button.getAttribute('aria-controls')!)!
      const { transitionDuration, transitionTimingFunction } = getComputedStyle(body)
      const steps: { top: number; height: number }[] = []
      const read = () => steps.push({ top: button.getBoundingClientRect().top, height: body.getBoundingClientRect().height })
      const toggle = async () => {
        read()
        button.click()
        for (let frame = 0; frame < 26; frame += 1) {
          await new Promise(requestAnimationFrame)
          read()
        }
      }
      await toggle()
      const opened = body.getBoundingClientRect().height
      await toggle()
      return { transitionDuration, transitionTimingFunction, steps, opened, closed: body.getBoundingClientRect().height }
    })

    expect(motion.transitionDuration).toBe('0.24s')
    expect(motion.transitionTimingFunction).toBe('cubic-bezier(0.22, 1, 0.36, 1)')
    expect(motion.opened).toBeGreaterThan(40)
    expect(motion.closed).toBe(0)
    // It grows through sizes in between rather than appearing whole.
    expect(motion.steps.some(step => step.height > 2 && step.height < motion.opened - 2)).toBe(true)
    const tops = motion.steps.map(step => step.top)
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(1)
  })
}
