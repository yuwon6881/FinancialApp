import { expect, test } from '@playwright/test'
import { establishSession, mockApi, seedDraftTransaction, vaultDocuments, waitForStableLayout, openTransactionForm } from './visualTestSupport'
import { behindRecovery, coveredRecovery } from './recoveryFixtures'
import { DENSE_CONTENT_BREAKPOINT } from '../../src/lib/breakpoints'

test('behind recovery says why the ask is bigger than one installment', async ({ page }) => {
  await mockApi(page, { stabilityRecovery: behindRecovery })
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Behind schedule')).toBeVisible()
  await expect(page.getByText(/of it is from an earlier installment/)).toBeVisible()
  await page.getByRole('button', { name: 'See recovery details' }).click()
  const dialog = page.getByRole('dialog', { name: 'Emergency fund recovery details' })
  await expect(dialog.getByText(/installment .*150\.00 plus.*60\.00 carried over/)).toBeVisible()
  await expect(dialog.getByText(/Due this cycle .*160\.00/)).toBeVisible()
  await expect(dialog.getByText(/Due this cycle .*50\.00/)).toBeVisible()
  await waitForStableLayout(page)
  const bounds = await dialog.evaluate(element => {
    const rect = element.getBoundingClientRect()
    return { left: rect.left, right: rect.right, width: window.innerWidth,
      overflow: element.scrollWidth > element.clientWidth + 1 }
  })
  expect(bounds.left).toBeGreaterThanOrEqual(0)
  expect(bounds.right).toBeLessThanOrEqual(bounds.width)
  expect(bounds.overflow).toBe(false)
  const close = dialog.getByRole('button', { name: 'Close', exact: true })
  await close.scrollIntoViewIfNeeded()
  await expect(close).toBeVisible()
  await close.click()
  await expect(dialog).toHaveCount(0)
})

test('covered recovery separates this cycle from the remaining balance', async ({ page }) => {
  await mockApi(page, { stabilityRecovery: coveredRecovery })
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'See recovery details' }).click()
  const dialog = page.getByRole('dialog', { name: 'Emergency fund recovery details' })
  await expect(dialog.getByRole('heading', { name: 'This cycle' })).toBeVisible()
  await expect(dialog.getByText('Covered for this cycle. Plan runs through the Nov 2026 cycle.')).toBeVisible()
  await expect(dialog.getByText(/416\.23 of.*416\.23/)).toBeVisible()
  await expect(dialog.getByText('Jul 2026 cycle')).toHaveCount(0)
  await expect(dialog.getByText('Fully put back')).toHaveCount(0)
  await expect(dialog.getByText('Aug 2026 withdrawal · Plan ends Nov 2026')).toBeVisible()
  await expect(dialog.locator('time')).toHaveCount(0)
  await dialog.getByText('Calculation').click()
  await expect(dialog.getByText('Original withdrawals')).toBeVisible()
  await waitForStableLayout(page)
  const bounds = await dialog.evaluate(element => {
    const rect = element.getBoundingClientRect()
    return { left: rect.left, right: rect.right, width: window.innerWidth,
      overflow: element.scrollWidth > element.clientWidth + 1 }
  })
  expect(bounds.left).toBeGreaterThanOrEqual(0)
  expect(bounds.right).toBeLessThanOrEqual(bounds.width)
  expect(bounds.overflow).toBe(false)
  const close = dialog.getByRole('button', { name: 'Close', exact: true })
  await close.scrollIntoViewIfNeeded()
  await expect(close).toBeVisible()
  const hit = await close.evaluate(element => {
    const rect = element.getBoundingClientRect()
    return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
  })
  expect(hit).toBe(true)
  await close.click()
  await expect(dialog).toHaveCount(0)
})

const routes = [
  '/dashboard', '/reports', '/recurring', '/ledger', '/commitments-rewards',
  '/settings', '/investments', '/vault', '/drafts',
] as const

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.clock.setFixedTime(new Date('2026-07-30T10:00:00+08:00'))
  await establishSession(page)
  await seedDraftTransaction(page)
  await mockApi(page, { documents: vaultDocuments })
})

test('every route obeys the window-tier containment and navigation contract', async ({ page }) => {
  const uncaughtErrors: string[] = []
  page.on('pageerror', error => uncaughtErrors.push(error.message))

  for (const route of routes) {
    await page.goto(route, { waitUntil: 'domcontentloaded' })
    // Each navigation starts a fresh document; allow the same cold-start window as the route snapshots.
    await expect(page.locator('main'), `${route} did not finish loading the app shell`).toBeVisible({ timeout: 15_000 })
    await waitForStableLayout(page)

    const contract = await page.evaluate(() => {
      const width = document.documentElement.clientWidth
      const visible = (selector: string) => Array.from(document.querySelectorAll<HTMLElement>(selector))
        .filter(element => {
          const rect = element.getBoundingClientRect()
          const style = getComputedStyle(element)
          return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none'
        }).length
      return {
        width,
        pageWidth: document.documentElement.scrollWidth,
        bottomNavs: visible('nav[aria-label="Primary"]') - visible('aside nav[aria-label="Primary"]'),
        navRails: visible('aside nav[aria-label="Primary"]'),
      }
    })

    expect(contract.pageWidth, `${route} horizontally overflows`).toBeLessThanOrEqual(contract.width + 1)
    if (contract.width < 640) {
      expect(contract.bottomNavs, `${route} must show one compact bottom navigation`).toBe(1)
      expect(contract.navRails).toBe(0)
    } else {
      expect(contract.bottomNavs).toBe(0)
      expect(contract.navRails, `${route} must show one navigation rail`).toBe(1)
    }
  }

  expect(uncaughtErrors, 'responsive route audit raised an uncaught application error').toEqual([])
})

test('ledger mutation status keeps row copy and geometry fixed', async ({ page }) => {
  test.skip(test.info().project.name.endsWith('-dark'), 'Geometry is theme-independent; light projects cover every layout tier.')

  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'onLine', {
      configurable: true,
      get: () => localStorage.getItem('visual_force_offline') !== '1',
    })
  })
  // Keep amount masking identical across the online and deliberately offline
  // renders so this test isolates mutation-status geometry.
  await mockApi(page, { documents: vaultDocuments, setting: { hideSensitive: true } })
  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Neighbourhood Grocer', { exact: true }).filter({ visible: true }).first()).toBeVisible()
  await waitForStableLayout(page)

  const measure = async () => page.evaluate(() => {
    const layout = document.documentElement.clientWidth < 1280 ? 'mobile' : 'desktop'
    const row = document.getElementById(`tx-row-${layout}-tx-visual-1`)
    const title = row && Array.from(row.querySelectorAll<HTMLElement>('*'))
      .find(element => element.textContent === 'Neighbourhood Grocer' && element.children.length === 0)
    const line = title?.parentElement
    const slot = row?.querySelector<HTMLElement>('[data-mutation-status-slot]')
    if (!row || !title || !line || !slot) return null
    // A queued op legitimately shows the Sync pending banner above the page; the row itself
    // must not move relative to it, so measure with the banner's footprint removed.
    const banner = document.querySelector<HTMLElement>('[role="region"][aria-label="Sync pending"]')
    const bannerStyle = banner && getComputedStyle(banner)
    const bannerShift = banner && bannerStyle
      ? banner.getBoundingClientRect().height + parseFloat(bannerStyle.marginTop) + parseFloat(bannerStyle.marginBottom)
      : 0
    const rect = (element: Element) => {
      const value = element.getBoundingClientRect()
      return { x: value.x, y: value.y - bannerShift, width: value.width, height: value.height }
    }
    return { row: rect(row), title: rect(title), line: rect(line), state: slot.dataset.mutationState }
  })

  const idle = await measure()
  expect(idle, 'idle ledger row did not expose the stable mutation slot').not.toBeNull()
  expect(idle?.state).toBe('idle')

  await page.evaluate(() => {
    localStorage.setItem('visual_force_offline', '1')
    localStorage.setItem('pending_operations', JSON.stringify([{
      id: 'visual-pending-transaction',
      entity: 'transaction',
      type: 'update',
      targetId: 'tx-visual-1',
      payload: {
        id: 'tx-visual-1',
        accountId: 'account-visual-essentials',
        date: '2026-08-01',
        description: 'Neighbourhood Grocer',
        category: 'Food',
        ledgerCategory: 'Essentials',
        amount: -86.4,
      },
      createdAt: Date.now(),
      retryCount: 0,
    }]))
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('[data-mutation-status-slot][data-mutation-state="pending"]').first()).toBeVisible()
  await waitForStableLayout(page)

  const pending = await measure()
  expect(pending?.state).toBe('pending')
  for (const region of ['row', 'title', 'line'] as const) {
    for (const edge of ['x', 'y', 'width', 'height'] as const) {
      expect(Math.abs((pending?.[region][edge] ?? 0) - (idle?.[region][edge] ?? 0)), `${region}.${edge} moved while pending`).toBeLessThanOrEqual(1)
    }
  }
  await expect(page.getByText('Pending', { exact: true })).toHaveCount(0)
})

test('compact route controls retain the 44px target floor', async ({ page }) => {
  test.skip(test.info().project.use.viewport?.width >= 1024, 'Touch-target floor applies to compact and medium projects.')

  for (const route of routes) {
    await page.goto(route, { waitUntil: 'domcontentloaded' })
    await expect(page.locator('main')).toBeVisible()
    await waitForStableLayout(page)

    const undersized = await page.locator('main button, main input, main textarea, main [role="button"], main [role="combobox"]').evaluateAll(elements =>
      elements.flatMap(element => {
        const target = element as HTMLElement
        const rect = target.getBoundingClientRect()
        const style = getComputedStyle(target)
        if (rect.width === 0 || rect.height === 0 || style.visibility === 'hidden' || style.display === 'none') return []
        if (target.closest('[aria-hidden="true"], [inert]')) return []
        return rect.width + 0.5 < 44 || rect.height + 0.5 < 44
          ? [{ label: target.getAttribute('aria-label') || target.textContent?.trim().slice(0, 40) || target.tagName, width: rect.width, height: rect.height }]
          : []
      }),
    )
    expect(undersized, `${route} has compact controls below 44px`).toEqual([])
  }
})

test('medium ledger rows keep their actions inside the card', async ({ page }) => {
  const width = test.info().project.use.viewport?.width ?? 0
  test.skip(width < 640 || width >= 1024, 'The inline row actions only render on the medium tier.')

  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main')).toBeVisible()
  await waitForStableLayout(page)

  const rows = page.locator('[id^="tx-row-mobile-"]')
  await expect(rows.first(), 'no ledger rows rendered to measure').toBeVisible()

  // The medium tier mounts the card list but SwipeableRow has no drawer, so the row falls back to
  // its inline actions. With none supplied it reused the drawer's full-colour captioned blocks,
  // which clipped their own labels and hung off the card. Compact icon buttons belong here.
  const drawerBlocks = await rows.evaluateAll(elements =>
    elements.flatMap(row => Array.from(row.querySelectorAll('button'))
      .filter(button => /^(Edit|Move to|Delete)$/.test((button.textContent || '').trim()))
      .map(button => ({ id: row.id, caption: (button.textContent || '').trim() }))),
  )
  expect(drawerBlocks, 'medium ledger rows still render the drawer action blocks inline').toEqual([])

  const spilling = await rows.evaluateAll(elements =>
    elements.filter(row => row.scrollWidth - row.clientWidth > 1).map(row => row.id),
  )
  expect(spilling, 'ledger row content escapes the card at the medium tier').toEqual([])

  // Lumen rows are flush rows inside one grouped panel, so there is no per-row accent to measure;
  // what matters is that the trailing action keeps its padding from the panel edge.
  const geometry = await rows.evaluateAll(elements => elements.map(row => {
    const card = row.getBoundingClientRect()
    const remove = row.querySelector<HTMLElement>('button[aria-label^="Delete "]')?.getBoundingClientRect()
    return { deleteInset: remove ? card.right - remove.right : null }
  }))
  expect(geometry.every(item => item.deleteInset != null && item.deleteInset >= 11), 'ledger delete action has no trailing padding').toBe(true)
})

test('compact ledger swipe actions form one contiguous trailing group', async ({ page }) => {
  const width = test.info().project.use.viewport?.width ?? 0
  test.skip(width >= 640, 'The trailing swipe-action group only renders on compact screens.')

  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  const row = page.locator('[id^="tx-row-mobile-"]').first()
  await expect(row).toBeVisible()
  await waitForStableLayout(page)

  const group = row.locator('[role="group"][aria-label="Row actions"]')
  await expect(group).toHaveCount(1)
  const geometry = await group.evaluate(element => {
    const groupBounds = element.getBoundingClientRect()
    const actions = Array.from(element.children).map(action => {
      const bounds = action.getBoundingClientRect()
      return { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom, label: action.textContent?.trim() }
    })
    return {
      className: element.className,
      group: { left: groupBounds.left, right: groupBounds.right, top: groupBounds.top, bottom: groupBounds.bottom },
      actions,
    }
  })

  expect(geometry.className).toContain('divide-x')
  expect(geometry.className).not.toContain('gap-1.5')
  expect(geometry.className).not.toContain('p-1.5')
  expect(geometry.actions.map(action => action.label)).toEqual(['Edit', 'Move', 'Delete'])
  expect(geometry.actions.every(action => Math.abs(action.top - geometry.group.top) <= 1 && Math.abs(action.bottom - geometry.group.bottom) <= 1)).toBe(true)
  expect(geometry.actions.slice(1).every((action, index) => Math.abs(action.left - geometry.actions[index].right) <= 1)).toBe(true)
})

test('compact compound controls keep their buttons inside their own boundaries', async ({ page }) => {
  test.skip((test.info().project.use.viewport?.width ?? 0) >= 640, 'Compound-control containment is compact-only.')

  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  await openTransactionForm(page)
  const dialog = page.getByRole('dialog', { name: 'Add Transaction' })
  await expect(dialog).toBeVisible()

  const amount = dialog.getByRole('textbox', { name: /Amount/ })
  await expect.poll(() => amount.evaluate(input => input.getBoundingClientRect().width)).toBeGreaterThanOrEqual(260)
  await amount.focus()
  // The transaction form gives the calculator a tray of its own under the amount: every key must
  // stay inside the tray, and the tray inside the form's width.
  const tray = dialog.locator('[data-smart-amount-calculator]')
  await expect(tray).toBeVisible()
  const trayGeometry = await tray.evaluate(element => {
    const bounds = element.getBoundingClientRect()
    const form = element.closest('form')!.getBoundingClientRect()
    const escaped = Array.from(element.querySelectorAll('button')).some(button => {
      const key = button.getBoundingClientRect()
      return key.left < bounds.left - 1 || key.right > bounds.right + 1 || key.top < bounds.top - 1 || key.bottom > bounds.bottom + 1
    })
    return { escaped, insideForm: bounds.left >= form.left - 1 && bounds.right <= form.right + 1, keyHeight: element.querySelector('button')!.getBoundingClientRect().height }
  })
  expect(trayGeometry.escaped, 'a calculator key escaped its tray').toBe(false)
  expect(trayGeometry.insideForm, 'the calculator tray overflows the form').toBe(true)
  expect(trayGeometry.keyHeight, 'calculator keys keep the 44px touch floor').toBeGreaterThanOrEqual(44)
  const date = dialog.getByRole('button', { name: /Posting date/i })
  await date.click()
  const calendar = page.getByRole('dialog', { name: 'Choose date' })
  await expect(calendar).toBeVisible()
  const calendarGeometry = await calendar.evaluate(element => {
    const grid = element.querySelector<HTMLElement>('[role="grid"]')
    return {
      panelClientWidth: element.clientWidth,
      panelScrollWidth: element.scrollWidth,
      gridClientWidth: grid?.clientWidth,
      gridScrollWidth: grid?.scrollWidth,
    }
  })
  expect(calendarGeometry.panelScrollWidth).toBeLessThanOrEqual(calendarGeometry.panelClientWidth + 1)
  expect(calendarGeometry.gridScrollWidth).toBeLessThanOrEqual((calendarGeometry.gridClientWidth ?? 0) + 1)
})

test('laptop-width Ledger and bucket views avoid horizontal data scrolling', async ({ page }) => {
  const width = test.info().project.use.viewport?.width ?? 0
  test.skip(width < 1024 || width >= 1280, 'The rail-constrained laptop contract is measured from 1024 through 1279px.')

  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  await waitForStableLayout(page)
  await expect(page.locator('[id^="tx-row-mobile-"]').first()).toBeVisible()
  await expect(page.locator('main table')).toHaveCount(0)

  await mockApi(page, {
    dashboard: {
      categories: [
        { id: 'essentials', name: 'Essentials', allocation: 0.5, target: 1_401.98, budget: 160.36, netChange: 655.55, spent: 746.43, remaining: 815.91 },
        { id: 'growth', name: 'Growth', allocation: 0.25, target: 700.99, budget: 2_943.5, netChange: 500, spent: 200.99, remaining: 3_443.5 },
        { id: 'stability', name: 'Stability', allocation: 0.15, target: 1_016.64, budget: 3_693.68, netChange: 1_016.64, spent: 0, remaining: 4_710.32 },
        { id: 'rewards', name: 'Rewards', allocation: 0.1, target: 280.39, budget: 32.21, netChange: 280.39, spent: 0, remaining: 312.6 },
      ],
      activeRecurringPayments: [{
        id: 'visual-pending', recurringPaymentId: 'visual-bill', name: 'Annual insurance', amount: 172.8,
        category: 'Insurance', ledgerCategory: 'Essentials', dueDate: '2026-08-15', dueDay: 15,
        isPaid: false, isDiscarded: false, status: 'Pending',
      }],
    },
  })
  await page.goto('/reports', { waitUntil: 'domcontentloaded' })
  await waitForStableLayout(page)
  const carryover = page.locator('#report-section-buckets')
  await expect(carryover.getByRole('heading', { name: 'Buckets' })).toBeVisible()
  await expect(carryover.locator('table')).toHaveCount(0)
  const clippedAmounts = await carryover.locator('span').evaluateAll(elements =>
    elements.filter(element => element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).textOverflow === 'ellipsis')
      .map(element => element.textContent),
  )
  expect(clippedAmounts).toEqual([])
})

test('Rewards bucket keeps committed and free amounts readable across widths', async ({ page }) => {
  const width = test.info().project.use.viewport?.width ?? 0

  await mockApi(page, {
    dashboard: {
      categories: [
        { id: 'rewards', name: 'Rewards', allocation: 0.1, target: 100,
          incomeAllocated: 1655.16, budget: 37.06, netChange: 716.95,
          spent: 0, remaining: 754.01 },
      ],
      activeRecurringPayments: [{
        id: 'rewards-pending', recurringPaymentId: 'rewards-bill', name: 'Annual membership',
        amount: 172.8, category: 'Membership', ledgerCategory: 'Rewards',
        dueDate: '2026-07-31', dueDay: 31, isPaid: false, isDiscarded: false, status: 'Pending',
      }],
    },
    savingsGoals: [{
      id: 8, name: 'New bike', targetAmount: 500, earmarkedAmount: 200,
      fundingBucket: 'Rewards', targetDate: '2026-12-01', priority: 'Medium',
      status: 'active', isRecurring: false, recurrenceMonths: 12,
      cycleFundedAmount: 0, createdAt: '2026-01-01T00:00:00.000Z',
    }],
  })
  await page.goto('/reports', { waitUntil: 'domcontentloaded' })
  await waitForStableLayout(page)
  const card = page.getByTestId('bucket-rewards')
  await expect(card).toBeVisible()
  // Phones fold a bucket's detail behind its row; wider containers always show it.
  const toggle = card.getByRole('button', { name: 'Rewards details' })
  if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click()
  await expect(card.getByText('Reserved for bills and goals', { exact: true })).toBeVisible()
  await expect(card.getByText('Free to spend', { exact: true })).toBeVisible()
  await expect(card.getByText('Pending')).toHaveCount(0)
  await expect(card.getByText('Projected')).toHaveCount(0)

  const geometry = await card.evaluate(element => ({
    ownWidth: element.clientWidth,
    contentWidth: element.scrollWidth,
    clippedValues: Array.from(element.querySelectorAll('span'))
      .filter(span => getComputedStyle(span).textOverflow === 'ellipsis' && span.scrollWidth > span.clientWidth + 1)
      .map(span => span.textContent),
  }))
  expect(geometry.contentWidth).toBeLessThanOrEqual(geometry.ownWidth + 1)
  expect(geometry.clippedValues).toEqual([])
  await expect(card.getByText('Balance now')).toBeVisible()
  if (test.info().project.name === 'compact-320-light' ||
      (width === 390 && (test.info().project.name === 'mobile-light' || test.info().project.name === 'mobile-dark'))) {
    // Centre the card so the floating tab bar cannot sit over its actions in the capture.
    await card.evaluate(element => element.scrollIntoView({ block: 'center' }))
    await waitForStableLayout(page)
    await expect(card).toHaveScreenshot('rewards-bucket.png')
  }
})

test('dense report charts and limit cards keep every value inside its own control', async ({ page }) => {
  const width = test.info().project.use.viewport?.width ?? 0
  test.skip(width < 1024 || width >= 1400, 'The report density regression targets common laptop widths.')

  await mockApi(page, {
    dashboard: {
      monthlyCategoryBreakdown: [
        { category: 'Household', amount: 1_000 },
        { category: 'Loan', amount: 94.29 },
        { category: 'Health', amount: 80 },
        { category: 'Haircut', amount: 22 },
        { category: 'Hobbies', amount: 18 },
        { category: 'Entertainment', amount: 12.5 },
      ],
      categoryLimitProgress: [
        { category: 'Hobbies', spent: 18, limit: 400, remaining: 382, percentUsed: 0.045, projectedSpend: 227.2, status: 'OnTrack' },
        { category: 'Food', spent: 0, limit: 400, remaining: 400, percentUsed: 0, projectedSpend: 0, status: 'OnTrack' },
      ],
    },
  })
  await page.goto('/reports', { waitUntil: 'domcontentloaded' })
  await waitForStableLayout(page)

  const outflowPanel = page.getByRole('heading', { name: 'Outflow Categories' })
    .locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " app-panel ")]')
  const legendButtons = outflowPanel.locator('button[aria-label*="%"]')
  await expect(legendButtons.first()).toBeVisible()
  const legendOverflow = await legendButtons.evaluateAll(buttons => buttons.flatMap(button => {
    const bounds = button.getBoundingClientRect()
    const children = Array.from(button.children).map(child => child.getBoundingClientRect())
    return children.some(child => child.left < bounds.left - 1 || child.right > bounds.right + 1)
      ? [button.getAttribute('aria-label')]
      : []
  }))
  expect(legendOverflow).toEqual([])

  const limitCards = page.locator('#report-section-category-limits button[id^="report-category-limit-"]')
  await expect(limitCards.first()).toBeVisible()
  const cardWidths = await limitCards.evaluateAll(cards => cards.map(card => card.getBoundingClientRect().width))
  expect(Math.min(...cardWidths)).toBeGreaterThanOrEqual(208)
})

test('the sidebar packs its destinations under its actions and pins the account to its foot', async ({ page }) => {
  test.skip((test.info().project.use.viewport?.width ?? 0) < 640, 'The compact tier uses the tab bar.')
  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  await waitForStableLayout(page)

  // The sidebar is viewport-tall and the destinations are not. Centring them would detach the list
  // from the search and New transaction actions it belongs under, so the destinations pack beneath
  // them while the utilities and the account hold the foot.
  const geometry = await page.locator('aside[aria-label="Sidebar"]').evaluate(aside => {
    const nav = aside.querySelector<HTMLElement>('nav[aria-label="Primary"]')!
    const destinations = Array.from(nav.querySelectorAll<HTMLElement>('button'))
    const above = nav.previousElementSibling!.getBoundingClientRect()
    const account = aside.querySelector<HTMLElement>('[aria-label="Account menu"]')!
    const settings = Array.from(aside.querySelectorAll<HTMLElement>('button')).find(button => button.getAttribute('aria-label') === 'Settings')!
    return {
      count: destinations.length,
      gapAbove: nav.getBoundingClientRect().top - above.bottom,
      settingsBelowDestinations: settings.getBoundingClientRect().top - destinations.at(-1)!.getBoundingClientRect().bottom,
      accountToFoot: aside.getBoundingClientRect().bottom - account.getBoundingClientRect().bottom,
    }
  })
  expect(geometry.count, 'five destinations').toBe(5)
  expect(geometry.gapAbove, 'destinations are packed under the sidebar actions').toBeLessThanOrEqual(24)
  expect(geometry.settingsBelowDestinations, 'utilities sit apart from the destinations').toBeGreaterThan(24)
  expect(geometry.accountToFoot, 'the account holds the foot of the sidebar').toBeLessThanOrEqual(24)
})

test('AI page actions stay beside their page titles', async ({ page }) => {
  for (const route of ['/reports', '/commitments-rewards', '/investments']) {
    await page.goto(route, { waitUntil: 'domcontentloaded' })
    await waitForStableLayout(page)
    const button = page.getByRole('button', { name: /Explain .*Ask AI|Explain my portfolio/i }).first()
    await expect(button).toBeVisible()
    const aligned = await button.evaluate(element => {
      const heading = element.closest('header')?.querySelector('h1, h2')
      if (!heading) return false
      return element.parentElement === heading.parentElement
        || element.closest('[data-page-title-actions]')?.parentElement === heading.parentElement
    })
    expect(aligned, `${route} Ask AI action left the title row`).toBe(true)
  }
})

test('compact Ask AI text overlay keeps the textarea typography used by its caret', async ({ page }) => {
  test.skip((test.info().project.use.viewport?.width ?? 0) >= 640, 'The reported caret drift is on compact screens.')
  test.skip(test.info().project.name.endsWith('-dark'), 'Typography geometry is theme-independent.')

  await page.goto('/reports', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Explain this cycle with Ask AI' }).click()

  const textarea = page.locator('textarea[aria-label="Ask AI"]')
  const overlay = page.getByTestId('ai-composer-highlight')
  await expect(textarea).toBeVisible()
  await textarea.fill('Check whether these words stay aligned while typing.')
  await expect(overlay).toContainText('Check whether these words stay aligned while typing.')

  const typography = await page.evaluate(() => {
    const input = document.querySelector('textarea[aria-label="Ask AI"]')
    const highlight = document.querySelector('[data-testid="ai-composer-highlight"]')
    if (!input || !highlight) throw new Error('Ask AI composer layers were not rendered.')
    const properties = ['fontFamily', 'fontSize', 'fontWeight', 'letterSpacing', 'lineHeight', 'wordSpacing'] as const
    const measure = (element: Element) => {
      const style = getComputedStyle(element)
      return Object.fromEntries(properties.map(property => [property, style[property]]))
    }
    return { input: measure(input), highlight: measure(highlight) }
  })
  expect(typography.highlight).toEqual(typography.input)
})

test('Ask AI shows a pending reply inside the chat log and replaces it with the final answer', async ({ page }) => {
  let release: () => void = () => {}
  const released = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/ai/chat/stream', async route => {
    await released
    const events = [
      ['status', { label: 'Searching your transactions for “haircut”' }],
      ['delta', { text: 'Your latest haircut was ' }],
      ['done', { reply: 'Your latest haircut was on **14 Feb 2026**.', actions: [], closeChat: false, conversationId: null, conversationVersion: 1 }],
    ] as const
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join(''),
    })
  })

  await page.goto('/reports', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Explain this cycle with Ask AI' }).click()

  const pending = page.getByTestId('ai-pending-reply')
  await expect(pending).toBeVisible()
  await expect(pending).toHaveText('Thinking…')
  const fits = await pending.evaluate(element => {
    const bubble = element.firstElementChild!.getBoundingClientRect()
    const log = element.closest('[role="log"]')!.getBoundingClientRect()
    return bubble.left >= log.left && bubble.right <= log.right && bubble.right <= window.innerWidth
  })
  expect(fits, 'the pending bubble stays inside the chat log').toBe(true)

  release()
  await expect(pending).toBeHidden()
  await expect(page.getByText('Your latest haircut was on')).toBeVisible()
})

test('compact Ledger centers its count, page-size control, and pager together', async ({ page }) => {
  test.skip((test.info().project.use.viewport?.width ?? 0) >= 640, 'Only the compact footer has stacked pagination groups.')
  test.skip(test.info().project.name.endsWith('-dark'), 'Footer alignment is theme-independent.')

  const transactions = Array.from({ length: 54 }, (_, index) => ({
    id: `tx-pagination-${index + 1}`,
    accountId: 'account-visual-essentials',
    date: '2026-08-01',
    description: `Neighbourhood Grocer ${index + 1}`,
    category: 'Food',
    ledgerCategory: 'Essentials',
    amount: -86.4,
  }))
  await mockApi(page, { documents: vaultDocuments, transactions })
  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  const resultsCount = page.locator('main [aria-live="polite"][aria-atomic="true"]')
    .filter({ hasText: 'Showing' })
    .first()
  await expect(resultsCount).toContainText('of 54 entries')
  await waitForStableLayout(page)

  const alignment = await resultsCount.locator('xpath=../..').evaluate(element => {
    const rect = element.getBoundingClientRect()
    const centerOf = (target: Element | null) => {
      if (!target) throw new Error('Expected Ledger pagination group was not rendered.')
      const bounds = target.getBoundingClientRect()
      return (bounds.left + bounds.right) / 2
    }
    const controlRow = element.children.item(1)
    return {
      footerCenter: (rect.left + rect.right) / 2,
      countCenter: centerOf(element.children.item(0)),
      pageSizeCenter: centerOf(controlRow?.children.item(0) ?? null),
      pagerCenter: centerOf(controlRow?.children.item(1) ?? null),
    }
  })

  expect(Math.abs(alignment.countCenter - alignment.footerCenter)).toBeLessThanOrEqual(1)
  expect(Math.abs(alignment.pageSizeCenter - alignment.footerCenter)).toBeLessThanOrEqual(1)
  expect(Math.abs(alignment.pagerCenter - alignment.footerCenter)).toBeLessThanOrEqual(1)
})

/**
 * The reported defect: inside a phone-width card the pool's claim tiles and the cards' figure grids
 * were still two columns, so "Free to spend" and "Committed" clipped to "Free to..." and
 * "Commitm..." — the figures were legible and the thing they measured was not. Wrapping is fine
 * here; clipping is not, so this measures overflow rather than pixels.
 */
test('commitments and rewards detail labels are never clipped', async ({ page }) => {
  test.skip(test.info().project.name.endsWith('-dark'), 'Geometry is theme-independent; light projects cover every layout tier.')

  await mockApi(page, {
    // A five-figure balance and a five-figure earmark: the labels only ran out of room next to
    // amounts of a realistic length, which is why the shared zero-balance fixture never showed it.
    dashboard: {
      categories: [
        { id: 'rewards', name: 'Rewards', allocation: 0.2, target: 20_000, incomeAllocated: 14_820.5, budget: 0, netChange: 14_820.5, spent: 0, remaining: 14_820.5 },
        { id: 'salary', name: 'Salary', allocation: 0, target: 0, incomeAllocated: 0, budget: 0, netChange: 5_500, spent: 0, remaining: 5_500 },
      ],
    },
    savingsGoals: [{
      id: 41,
      name: 'Car Maintenance',
      targetAmount: 12_350,
      earmarkedAmount: 11_240.75,
      fundingBucket: 'Rewards',
      targetDate: '2026-10-15',
      priority: 'Medium',
      status: 'active',
      isRecurring: true,
      recurrenceMonths: 3,
      cycleFundedAmount: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
    }],
    wishlist: [{
      id: 42,
      name: 'Headphones',
      price: 480,
      priority: 'High',
      isPurchased: false,
      isActive: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    }],
  })

  for (const tab of ['commitments', 'rewards'] as const) {
    await page.goto('/commitments-rewards', { waitUntil: 'domcontentloaded' })
    await page.locator(`#commitments-rewards-panel-commitments > div`).first().waitFor()
    if (tab === 'rewards') {
      await page.getByRole('navigation', { name: 'Plan sections' }).getByRole('button', { name: 'Rewards' }).click()
      await page.locator(`#commitments-rewards-panel-rewards > div`).first().waitFor()
    }
    await waitForStableLayout(page)

    // Pools and commitments fold their detail behind disclosure buttons on narrow screens. Open
    // every one that is closed; wide screens already show the detail.
    for (const toggle of await page.locator('main button[aria-controls][aria-expanded="false"]').all()) {
      if (await toggle.isVisible()) await toggle.click()
    }
    await waitForStableLayout(page)

    const measured = await page.evaluate(() => {
      // Every detail body: opened by its toggle on narrow screens, always shown on wide ones.
      const bodies = Array.from(document.querySelectorAll<HTMLElement>('main [data-detail-body]'))
        .filter(body => body.offsetParent !== null)
      return {
        rows: bodies.reduce((total, body) => total + body.querySelectorAll('*').length, 0),
        clipped: bodies.flatMap(body => Array.from(body.querySelectorAll<HTMLElement>('*'))
          .filter(element => element.scrollWidth > element.clientWidth + 1 && element.clientWidth > 0)
          .map(element => `${element.className} :: ${element.textContent?.slice(0, 40)}`)),
      }
    })

    // Without this the assertion below passes on a page that rendered no detail rows at all.
    expect(measured.rows, `no ${tab} detail rows were measured`).toBeGreaterThan(4)
    expect(measured.clipped, `${tab} detail text is clipped rather than wrapped`).toEqual([])
  }
})

test.describe('commitment funding in the financial calendar', () => {
  test.use({ timezoneId: 'UTC' })

  test('commitment rows show this cycle funding and update after a top-up', async ({ page }) => {
    // July 28 in Kuala Lumpur, still July 27 in the browser.
    await page.clock.setFixedTime(new Date('2026-07-27T16:10:00Z'))
    const savingsGoals = [{
      id: 41, name: 'Car Maintenance', targetAmount: 500, earmarkedAmount: 120,
      fundingBucket: 'Rewards' as const, targetDate: '2026-09-15', priority: 'Medium' as const,
      status: 'active' as const, cycleFundedKey: '2026-07', cycleFundedAmount: 20,
      createdAt: '2026-01-01T00:00:00.000Z',
    }, {
      id: 42, name: 'Car Insurance', targetAmount: 1000, earmarkedAmount: 175,
      fundingBucket: 'Rewards' as const, targetDate: '2026-10-15', priority: 'Medium' as const,
      status: 'active' as const, cycleFundedKey: '2026-06', cycleFundedAmount: 75,
      createdAt: '2026-01-01T00:00:00.000Z',
    }]
    await mockApi(page, {
      savingsGoals,
      dashboard: {
        categories: [{
          id: 'rewards', name: 'Rewards', allocation: 0.1, target: 500,
          incomeAllocated: 500, budget: 1000, netChange: 500, spent: 0, remaining: 1500,
        }],
      },
    })
    await page.route('**/api/savings-goals/41/contribute', async route => {
      expect(route.request().method()).toBe('POST')
      savingsGoals[0] = { ...savingsGoals[0], earmarkedAmount: 175, cycleFundedAmount: 75 }
      await route.fulfill({ json: { ...savingsGoals[0], appliedAmount: 55 } })
    })

    await page.goto('/plan/commitments')
    const maintenance = page.locator('#commitment-card-41')
    const insurance = page.locator('#commitment-card-42')
    // Each row's strip names what went in this cycle as its own figure.
    const funded = (row: typeof maintenance) => row.locator('[data-figure="funded"]')
    await expect(funded(maintenance)).toHaveText(/RM\s*20\.00/)
    await expect(funded(insurance)).toHaveText(/RM\s*0\.00/)

    await maintenance.getByRole('button', { name: 'Add money to Car Maintenance' }).click()
    const sheet = page.getByRole('dialog', { name: 'Top Up This Commitment' })
    await sheet.getByRole('textbox', { name: /Amount/ }).fill('55.00')
    await sheet.getByRole('button', { name: 'Set Aside', exact: true }).click()
    await expect(sheet).toBeHidden()
    const cycleFunding = funded(maintenance)
    await expect(cycleFunding).toHaveText(/RM\s*75\.00/)
    await expect(funded(insurance)).toHaveText(/RM\s*0\.00/)
    await expect.poll(() => cycleFunding.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
    await maintenance.screenshot({ path: test.info().outputPath('commitment-cycle-funding.png') })
  })
})

test('bill review never auto-opens and exposes no automatic-open preference', async ({ page }) => {
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  await waitForStableLayout(page)
  // The sidebar labels its entry point "Bills to review"; what must not appear is the sheet itself.
  await expect(page.getByRole('dialog', { name: 'Bills to review' })).toHaveCount(0)

  await page.goto('/settings', { waitUntil: 'domcontentloaded' })
  await waitForStableLayout(page)
  await expect(page.getByText(/Bill alerts when you open the app|Notify Bills/i)).toHaveCount(0)
})

test('bill review centers text-only actions and defaults to full payment', async ({ page }) => {
  test.skip(
    !['mobile-light', 'desktop-light'].includes(test.info().project.name),
    'One compact and one desktop project cover this shared modal contract.',
  )

  await mockApi(page, {
    pendingNotifications: [{
      id: 'gym-2026-09',
      recurringPaymentId: 'gym',
      name: 'Gym',
      amount: 172.8,
      category: 'Hobbies',
      ledgerCategory: 'Rewards',
      billingDate: '2026-09-01',
      year: 2026,
      month: 9,
      cycleLabel: 'Aug 28th ~ Sep 27th, 2026',
    }],
  })
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: /^(Review 1 pending bills|Bills to review, 1)$/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Bills to review' })
  await expect(dialog).toBeVisible()

  for (const name of ['Discard', 'Confirm Paid']) {
    const button = dialog.getByRole('button', { name })
    const content = button.locator('[data-mutation-visible-content]')
    await expect(content.locator('[data-mutation-visible-icon]')).toHaveCount(0)
    const centers = await Promise.all([button.boundingBox(), content.boundingBox()])
    expect(centers[0]).not.toBeNull()
    expect(centers[1]).not.toBeNull()
    expect(Math.abs((centers[0]!.x + centers[0]!.width / 2) - (centers[1]!.x + centers[1]!.width / 2))).toBeLessThanOrEqual(1)
  }

  // Discard is sized by its idle label and padding, not by the longer "Discarding…" busy label.
  const discardFit = await dialog.getByRole('button', { name: 'Discard' }).evaluate(button => {
    const content = button.querySelector<HTMLElement>('[data-mutation-visible-content]')!
    const style = getComputedStyle(button)
    const chrome = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight)
      + Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.borderRightWidth)
    return button.getBoundingClientRect().width - (content.getBoundingClientRect().width + chrome)
  })
  const compact = (page.viewportSize()?.width ?? 0) < 640
  // On a phone Discard shares a two-column row with Remove, so it fills its cell instead.
  if (!compact) {
    expect(discardFit, 'Discard should use its natural idle width rather than reserving the longer busy label').toBeLessThanOrEqual(2)
  }

  const dateTrigger = dialog.getByRole('button', { name: /^Choose date/ })
  await dateTrigger.click()
  const calendar = page.getByRole('dialog', { name: 'Choose date' })
  await calendar.getByRole('button', { name: 'Previous month' }).click()
  await calendar.getByRole('gridcell').filter({ hasText: /^12$/ }).click()
  await expect(calendar).toHaveCount(0)
  await expect(dateTrigger).toHaveAccessibleName(/^Choose date: [A-Z][a-z]{2} 12, \d{4}$/)

  await expect(dialog.getByRole('status')).toHaveCount(0)
  // Outflow is ink and unsigned on the bill itself; the sheet's summary line repeats the total.
  await expect(dialog.getByRole('article', { name: 'Gym' }).getByText(/172\.80/)).toBeVisible()
  await dialog.getByRole('switch', { name: 'Pay partial amount for Gym' }).click()
  const amount = dialog.getByLabel('Amount paid')
  await amount.fill('100')
  await expect(dialog.getByRole('status')).toContainText('72.80 remains due')
  await amount.fill('0')
  await expect(dialog.getByRole('button', { name: 'Confirm Paid' })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Discard' })).toBeEnabled()
  await expect(dialog.getByRole('button', { name: 'Remove' })).toBeEnabled()
})

test('investment plan Configure opens its settings tab', async ({ page }) => {
  test.skip(
    !['mobile-dark', 'desktop-dark'].includes(test.info().project.name),
    'The plan link is checked at phone and desktop widths.',
  )

  await mockApi(page, {
    investmentPortfolio: {
      accounts: [{ id: 'broker', name: 'Broker', baseCurrency: 'MYR', isArchived: false }],
    },
  })
  await page.goto('/investments', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Configure' }).click()

  await expect(page).toHaveURL(/\/settings\?.*section=investment-plan/)
  await expect(page.getByRole('tab', { name: 'Investment plan' })).toHaveAttribute('aria-selected', 'true')
})

test('bill calendar stays anchored while changing months and jumping to another year', async ({ page }) => {
  const viewport = page.viewportSize()
  if (viewport && test.info().project.name.startsWith('desktop-')) {
    // Put the trigger where a five-week panel used to fit below it and a six-week panel did not.
    await page.setViewportSize({ ...viewport, height: 975 })
  }
  await page.clock.setFixedTime(new Date('2026-11-22T10:00:00+08:00'))
  await mockApi(page, {
    recurringPayments: [{
      id: 'calendar-bill', name: 'Installment', amount: 85.56, frequency: 'Monthly',
      category: 'Loan', ledgerCategory: 'Essentials', accountId: 'account-visual-essentials',
      nextDueDate: '2026-12-28', dueDate: 28, startDate: '2026-10-28', active: true,
      paymentMode: 'Manual',
    }],
  })
  await page.goto('/recurring', { waitUntil: 'domcontentloaded' })
  if ((viewport?.width ?? 0) < DENSE_CONTENT_BREAKPOINT) {
    await page.locator('#recur-card-calendar-bill').getByRole('button', { name: 'Show details for Installment' }).click()
  }
  await page.getByRole('button', { name: 'Edit Installment' }).click()
  const trigger = page.getByRole('dialog', { name: 'Edit bill' }).getByRole('button', { name: /End billing date/ })
  await trigger.click()

  const calendar = page.getByRole('dialog', { name: 'Choose date' })
  const grid = calendar.getByRole('grid')
  const next = calendar.getByRole('button', { name: 'Next month' })
  const previous = calendar.getByRole('button', { name: 'Previous month' })
  await expect(grid).toHaveAccessibleName('November 2026')
  await waitForStableLayout(page)
  const position = await calendar.boundingBox()
  const side = await calendar.getAttribute('data-side') ?? ''
  expect(position).not.toBeNull()
  expect(side).toMatch(/^(top|bottom)$/)

  for (const [arrow, month] of [
    [next, 'December 2026'], [next, 'January 2027'], [previous, 'December 2026'], [next, 'January 2027'], [next, 'February 2027'],
  ] as const) {
    await arrow.click()
    await expect(grid).toHaveAccessibleName(month)
    await waitForStableLayout(page)
    expect(await calendar.boundingBox()).toEqual(position)
    await expect(calendar).toHaveAttribute('data-side', side)
  }

  const year = calendar.getByRole('combobox', { name: 'Calendar year' })
  const month = calendar.getByText('February', { exact: true })
  const yearLabel = year.getByText('2027', { exact: true })
  await expect(month).toHaveCSS('font-size', await yearLabel.evaluate(label => getComputedStyle(label).fontSize))
  const monthBox = await month.boundingBox()
  const chevronBox = await year.locator('svg').boundingBox()
  expect(Math.abs((monthBox!.x + chevronBox!.x + chevronBox!.width) / 2 - (position!.x + position!.width / 2))).toBeLessThan(1)
  await year.click()
  const yearOptions = page.getByRole('listbox', { name: 'Calendar year' })
  await expect(yearOptions.getByRole('option', { name: '2027' })).toBeInViewport()
  await yearOptions.getByRole('option', { name: '2026' }).click()
  await expect(grid).toHaveAccessibleName('February 2026')
  await waitForStableLayout(page)
  expect(await calendar.boundingBox()).toEqual(position)

  await page.keyboard.type('2040')
  const targetYear = yearOptions.getByRole('option', { name: '2040' })
  await expect(targetYear).toBeInViewport()
  await expect(year).toHaveAttribute('aria-activedescendant', await targetYear.getAttribute('id') ?? '')
  await year.press('Enter')
  await expect(grid).toHaveAccessibleName('February 2040')
  await expect(year).toBeFocused()
  await waitForStableLayout(page)
  expect(await calendar.boundingBox()).toEqual(position)
  await grid.getByRole('gridcell', { name: /February 22, 2040|22 February 2040/ }).click()
  await expect(calendar).toHaveCount(0)
  await expect(trigger).toHaveText('Feb 22, 2040')
})

test('yearly bills show only payments through the billing end date', async ({ page }) => {
  test.skip(!['mobile-dark', 'desktop-dark'].includes(test.info().project.name), 'The breakdown opens as a phone sheet or desktop popover.')
  await page.clock.setFixedTime(new Date('2026-11-22T10:00:00+08:00'))
  await mockApi(page, {
    recurringPayments: [{
      id: 'ending-bill', name: 'Installment', amount: 85.56, frequency: 'Monthly',
      category: 'Loan', ledgerCategory: 'Essentials', accountId: 'account-visual-essentials',
      nextDueDate: '2026-12-28', dueDate: 28, startDate: '2026-12-28', endDate: '2027-01-28',
      active: true, paymentMode: 'Manual',
    }],
  })
  await page.goto('/recurring', { waitUntil: 'domcontentloaded' })

  const yearly = page.getByRole('button', { name: /yearly total.*breakdown/i })
  await expect(yearly).toContainText('171.12')
  await yearly.click()
  const breakdown = page.getByRole('dialog', { name: 'Yearly Bills Distribution' })
  await expect(breakdown).toBeVisible()
  await expect(breakdown.getByText('next 12 months')).toBeVisible()
  await expect(breakdown.getByText('2 payments')).toBeVisible()
  await expect(breakdown.getByText('100.0%', { exact: true })).toBeVisible()
})

test('recurring bill detail actions and linked loan badge keep compact heights', async ({ page }) => {
  test.skip(
    !['mobile-dark', 'desktop-dark'].includes(test.info().project.name),
    'The bill detail is checked at phone and desktop widths.',
  )

  await mockApi(page, {
    recurringPayments: [{
      id: 'linked-bill', name: 'PTPTN', amount: 94.29, frequency: 'Monthly',
      category: 'Loan', ledgerCategory: 'Essentials', accountId: 'account-visual-essentials',
      nextDueDate: '2026-08-28', dueDate: 28, startDate: '2026-07-28', active: true,
      paymentMode: 'Manual', linkedLoanId: 'ptptn-loan', linkedLoanName: 'PTPTN',
      reminderEnabled: true, reminderMode: 'Once', reminderLeadDays: 3,
    }],
    loans: [{
      id: 'ptptn-loan', name: 'PTPTN', recurringPaymentId: 'linked-bill',
      openingPrincipal: 1_000, trackingStartDate: '2026-07-28', annualRatePercent: 0,
      termPeriods: 12, interestMethod: 'ReducingBalance',
      snapshot: {
        outstandingBalance: 1_000, scheduledPayment: 94.29, totalScheduledInterest: 0,
        totalInterestPaid: 0, payments: [], futureSchedule: [],
      },
    }],
  })
  await page.goto('/recurring', { waitUntil: 'domcontentloaded' })
  const row = page.locator('#recur-card-linked-bill')
  await expect(row).toBeVisible()

  // Phones keep the 44px touch floor on every control; the expanded tier steps down to its compact
  // pointer sizes. Wide screens show the bill's detail beside the list; phones open it as a sheet.
  const isPhone = test.info().project.name === 'mobile-dark'
  if (isPhone) await row.getByRole('button', { name: 'Show details for PTPTN' }).click()
  const card = isPhone
    ? page.getByRole('dialog', { name: 'PTPTN' })
    : page.getByRole('complementary', { name: 'PTPTN details' })
  await expect(card).toBeVisible()
  const linkHeight = await card.getByRole('link', { name: 'View linked loan: PTPTN' }).evaluate(element => element.getBoundingClientRect().height)
  expect(linkHeight).toBe(isPhone ? 44 : 36)
  for (const name of ['Edit PTPTN', 'Delete PTPTN']) {
    const height = await card.getByRole('button', { name }).evaluate(element => element.getBoundingClientRect().height)
    expect(height).toBe(isPhone ? 44 : 36)
  }
  const onceHeight = await card.getByRole('radio', { name: 'Once' }).evaluate(element => element.getBoundingClientRect().height)
  expect(onceHeight).toBe(isPhone ? 44 : 36)
  if (isPhone) await page.keyboard.press('Escape')
  const newBillHeight = await page.getByRole('button', { name: 'New bill' }).evaluate(element => element.getBoundingClientRect().height)
  expect(newBillHeight).toBe(isPhone ? 44 : 40)
  if (!isPhone) {
    const askAiHeight = await page.getByRole('button', { name: 'Ask AI', exact: true }).evaluate(element => element.getBoundingClientRect().height)
    expect(askAiHeight).toBe(40)
  }
})

test('vault tags a linked document under its name and keeps the ledger action in the row actions', async ({ page }) => {
  test.skip(
    test.info().project.name !== 'desktop-light',
    'The linked Ledger action is part of the expanded Vault table.',
  )

  await mockApi(page, {
    documents: [
      { ...vaultDocuments[0], transactionId: 'tx-visual-1' },
      ...vaultDocuments.slice(1),
    ],
  })
  await page.goto('/vault', { waitUntil: 'domcontentloaded' })
  await waitForStableLayout(page)

  const linked = page.getByRole('button', { name: 'Open linked transaction for 2026-tax-return.pdf' })
  await expect(linked).toBeVisible()
  const geometry = await linked.evaluate(button => {
    const row = button.closest('tr')
    const preview = row?.querySelector<HTMLElement>('button[aria-label="Preview 2026-tax-return.pdf"]')
    const tag = [...(row?.querySelectorAll<HTMLElement>('span') ?? [])].find(span => span.textContent?.trim() === 'In ledger')
    const unlinkedRow = [...document.querySelectorAll('tr')].find(candidate => candidate.textContent?.includes('medical-receipt.png'))
    const unlinkedPreview = unlinkedRow?.querySelector<HTMLElement>('button[aria-label="Preview medical-receipt.png"]')
    if (!preview || !tag || !unlinkedPreview) return null
    const buttonRect = button.getBoundingClientRect()
    const previewRect = preview.getBoundingClientRect()
    return {
      // One group: the ledger action sits immediately before Preview, on the same line.
      gap: previewRect.left - buttonRect.right,
      sameLine: Math.abs(buttonRect.top + buttonRect.height / 2 - (previewRect.top + previewRect.height / 2)),
      // An unlinked row keeps the ledger slot open, so its Preview lines up with this one.
      previewColumnDrift: Math.abs(unlinkedPreview.getBoundingClientRect().left - previewRect.left),
      tagVisible: tag.getBoundingClientRect().width > 0,
    }
  })

  expect(geometry).not.toBeNull()
  expect(geometry?.gap).toBeLessThanOrEqual(4)
  expect(geometry?.sameLine).toBeLessThanOrEqual(1)
  expect(geometry?.previewColumnDrift).toBeLessThanOrEqual(1)
  expect(geometry?.tagVisible).toBe(true)
})

test('the header action cluster stays pinned to the trailing edge', async ({ page }) => {
  test.skip((test.info().project.use.viewport?.width ?? 0) >= 640, 'Only phones have a top bar; wider tiers use the sidebar.')
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main')).toBeVisible()
  await waitForStableLayout(page)

  // Between md and xl both clusters lost their growth (`md:flex-initial` / `md:ml-0`, restored only
  // at `xl`), so every header control bunched against the leading edge instead of splitting.
  const gap = await page.evaluate(() => {
    const header = document.querySelector('header[aria-label="App bar"]')
    const account = header?.querySelector<HTMLElement>('button[aria-label="Account menu"]')
    if (!header || !account) return null
    // Walk out to the cluster that sits directly inside the header's own flex container.
    let cluster: HTMLElement = account
    while (cluster.parentElement && cluster.parentElement.parentElement !== header) {
      cluster = cluster.parentElement
    }
    const bar = cluster.parentElement
    if (!bar) return null
    const paddingRight = parseFloat(getComputedStyle(bar).paddingRight) || 0
    return bar.getBoundingClientRect().right - paddingRight - cluster.getBoundingClientRect().right
  })
  expect(gap, 'header did not expose its account control').not.toBeNull()
  expect(gap!, 'header actions are not pinned to the trailing edge').toBeLessThanOrEqual(4)
})

// The legend is a scrolling box (max-h-40). Highlighting a row the user cannot see is no feedback
// at all, so hovering an arc brings its row into the legend's own view. jsdom reports every box as
// zero-sized, so this behaviour can only be proven with real layout.
test('hovering an outflow arc scrolls its legend row into the legend view', async ({ page }) => {
  await mockApi(page, {
    dashboard: {
      monthlyCategoryBreakdown: [
        { category: 'Household', amount: 1_400 },
        { category: 'Groceries', amount: 900 },
        { category: 'Transport', amount: 620 },
        { category: 'Loan', amount: 480 },
        { category: 'Health', amount: 300 },
        { category: 'Insurance', amount: 260 },
        { category: 'Utilities', amount: 210 },
        { category: 'Haircut', amount: 160 },
        { category: 'Hobbies', amount: 120 },
        { category: 'Entertainment', amount: 90 },
        { category: 'Subscriptions', amount: 60 },
        { category: 'Stationery', amount: 40 },
      ],
    },
  })
  await page.goto('/reports', { waitUntil: 'domcontentloaded' })
  await waitForStableLayout(page)

  const outflowPanel = page.getByRole('heading', { name: 'Outflow Categories' })
    .locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " app-panel ")]')
  const legendButtons = outflowPanel.locator('button[aria-label*="%"]')
  await expect(legendButtons.first()).toBeVisible()

  const lastRow = legendButtons.last()
  const arcs = outflowPanel.locator('svg path[tabindex="0"]')
  await expect(arcs).toHaveCount(await legendButtons.count())

  // Read the row's position relative to its own scroll box rather than the viewport: the panel
  // itself may sit anywhere on the page, and only the legend's clipping is under test.
  const containment = () => lastRow.evaluate(row => {
    const box = row.parentElement!
    const rowRect = row.getBoundingClientRect()
    const boxRect = box.getBoundingClientRect()
    return {
      scrollTop: box.scrollTop,
      scrolls: box.scrollHeight > box.clientHeight + 1,
      visible: rowRect.top >= boxRect.top - 1 && rowRect.bottom <= boxRect.bottom + 1,
    }
  })

  const before = await containment()
  expect(before.scrolls, 'the seeded categories overflow the legend box').toBe(true)
  expect(before.scrollTop).toBe(0)
  expect(before.visible, 'the last row starts out of view').toBe(false)

  // dispatchEvent rather than hover(): the smallest slice is a sliver whose bounding-box centre is
  // not on the path, so a real pointer move would land on a neighbour. It must be `mouseover` —
  // React synthesises onMouseEnter from delegated mouseover/mouseout at the root, so a native
  // non-bubbling `mouseenter` reaches no React handler at all.
  await arcs.last().dispatchEvent('mouseover')
  await expect.poll(async () => (await containment()).visible).toBe(true)
  expect((await containment()).scrollTop).toBeGreaterThan(0)

  // The highlight is what the scroll exists to show, so the row must actually be marked active.
  await expect(lastRow).toHaveClass(/bg-muted\/60/)
})

// The allocation legend used to be `overflow-hidden`, so in "Individual fund" mode every holding
// past the panel height was unreachable and the shared arc-hover reveal had nowhere to scroll. It is
// now a bounded scroll box, which only real layout can confirm.
test('hovering an allocation arc scrolls its legend row into the legend view', async ({ page }) => {
  const holding = (symbol: string, value: number) => ({
    accountId: 'acct-1',
    accountName: 'Broker',
    instrumentId: `inst-${symbol}`,
    symbol,
    name: `${symbol} Fund`,
    type: 'Etf',
    currency: 'MYR',
    units: 10,
    averageCostNative: value / 10,
    valueApp: value,
    fxIncomplete: false,
  })
  const holdings = [
    'AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF',
    'GGG', 'HHH', 'III', 'JJJ', 'KKK', 'LLL',
  ].map((symbol, index) => holding(symbol, 5_000 - index * 300))

  await mockApi(page, {
    investmentPortfolio: {
      holdings,
      accounts: [{ id: 'acct-1', name: 'Broker', currency: 'MYR' }],
      marketDataConfigured: true,
      summary: { growthLedgerBalance: 40_000, marketValue: 40_000, totalValue: 40_000 },
    },
  })
  await page.goto('/investments', { waitUntil: 'domcontentloaded' })
  await waitForStableLayout(page)

  const panel = page.getByRole('heading', { name: 'Where your money sits' })
    .locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " app-panel ")]')

  // The default "basket" grouping folds unclassified holdings into a single slice. Individual-fund
  // mode is the case this change exists for: one legend row per holding, more than the box can show.
  await panel.getByRole('combobox', { name: 'Group by' }).click()
  await page.getByRole('option', { name: 'Individual fund' }).click()

  const legendButtons = panel.locator('button[aria-label*="%"]')
  await expect.poll(() => legendButtons.count()).toBeGreaterThan(6)

  const lastRow = legendButtons.last()
  const containment = () => lastRow.evaluate(row => {
    const box = row.parentElement!
    const rowRect = row.getBoundingClientRect()
    const boxRect = box.getBoundingClientRect()
    return {
      scrollTop: box.scrollTop,
      scrolls: box.scrollHeight > box.clientHeight + 1,
      visible: rowRect.top >= boxRect.top - 1 && rowRect.bottom <= boxRect.bottom + 1,
    }
  })

  const before = await containment()
  expect(before.scrolls, 'the legend is a bounded scroll box, not a clipped one').toBe(true)
  expect(before.visible, 'the last holding starts out of view').toBe(false)

  await panel.locator('svg path[tabindex="0"]').last().dispatchEvent('mouseover')
  await expect.poll(async () => (await containment()).visible).toBe(true)
  expect((await containment()).scrollTop).toBeGreaterThan(0)
})

/**
 * Typography is the one contract a screenshot cannot police. `maxDiffPixelRatio` is 0.02, and 2% of
 * a full-page capture is tens of thousands of pixels, so a heading changing size alters far too few
 * to register: an inert `sm:text-page-title` shrank every page heading from 24px to 20px above the
 * medium tier and passed all 324 snapshots, the type check and the unit suite. A computed-style
 * assertion is immune to that, because it reads the number rather than counting pixels.
 */
test('the page heading keeps its type role at every tier', async ({ page }) => {
  const width = page.viewportSize()?.width ?? 0
  // The role steps up once, at the medium tier boundary the shared breakpoints define: Lumen's
  // `title` (22px) on phones, `display` (28px) from there up.
  const expected = width >= 640 ? 28 : 22

  let checked = 0
  for (const route of routes) {
    await page.goto(route, { waitUntil: 'domcontentloaded' })
    await expect(page.locator('main')).toBeVisible()
    // The route content is lazy, so `main` becomes visible before its heading exists. Without this
    // wait the loop found no h1 on any route, skipped all nine, and reported a pass having asserted
    // nothing at all -- it stayed green with the regression above reintroduced.
    await waitForStableLayout(page)
    const heading = page.locator('main h1').first()
    await expect(heading, `${route} renders a page heading`).toBeVisible()
    await expect(heading, `${route} page heading at ${width}px`).toHaveCSS('font-size', `${expected}px`)
    checked++
  }
  // A loop that can skip its way to green is worse than no test.
  expect(checked, 'routes with a page heading').toBe(routes.length)
})

test('portfolio archive restrictions stay readable and actions remain contained', async ({ page }) => {
  await mockApi(page, { investmentPortfolio: {
    accounts: [
      { id: 'blocked', name: 'MooMoo international investment account with a long name', baseCurrency: 'USD', isArchived: false, canDelete: false, canArchive: false, archiveUnavailableReason: 'Close all positions and bring every cash balance to zero before archiving.' },
      { id: 'closed', name: 'Closed broker', baseCurrency: 'USD', isArchived: true, canDelete: false, canArchive: true },
      { id: 'ready', name: 'Settled broker', baseCurrency: 'USD', isArchived: false, canDelete: false, canArchive: true },
    ],
    instruments: [
      { id: 'fund', symbol: 'FUND', name: 'A very long investment name that must remain readable', type: 'MutualFund', currency: 'USD', isCustom: true, isArchived: false, canDelete: false, canArchive: false, archiveUnavailableReason: 'Close all units before archiving this investment.' },
    ],
  } })
  await page.goto('/investments', { waitUntil: 'domcontentloaded' })
  await waitForStableLayout(page)
  await page.getByRole('button', { name: /Manage portfolio/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Manage portfolio' })
  const blocked = dialog.getByRole('button', { name: /^Archive MooMoo/ })
  await expect(blocked).toBeDisabled()
  await expect(blocked).toHaveAccessibleDescription(/Before archiving: Close all positions/)
  await expect(dialog.getByText(/Close all positions and bring every cash balance/)).toBeVisible()
  const reopen = dialog.getByRole('button', { name: 'Unarchive Closed broker' })
  await expect(reopen).toBeEnabled()
  await reopen.scrollIntoViewIfNeeded()
  const box = await reopen.boundingBox()
  // 44px wherever the layout is touch-first; the expanded tier steps down to its 36px compact size.
  expect(box!.height).toBeGreaterThanOrEqual((page.viewportSize()?.width ?? 0) >= 1024 ? 36 : 44)
  expect(await reopen.evaluate(element => {
    const rect = element.getBoundingClientRect()
    return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
  })).toBe(true)
  await blocked.scrollIntoViewIfNeeded()
  await expect(dialog).toHaveScreenshot('portfolio-archive-accounts.png')
  await dialog.getByRole('tab', { name: 'Investments (1)' }).click()
  await expect(dialog.getByText('Mutual fund · USD · Manual')).toBeVisible()
  await expect(dialog.getByRole('button', { name: /^Archive FUND/ })).toHaveAccessibleDescription(/Close all units/)
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expect(dialog).toHaveScreenshot('portfolio-archive-investments.png')
})

test('Insights glance strip keeps every cell one line tall beside the biggest expense', async ({ page }) => {
  await mockApi(page, {
    dashboard: {
      cycleSummaryInsights: {
        transactionCount: 17, noSpendDays: 1, avgDailySpend: 274.22, largestExpenseAmount: 1_000,
        largestExpenseDescription: 'HouseHold monthly contribution', cycleLengthDays: 30,
        committedSpend: 0, discretionarySpend: 2_467.95,
      },
    },
  })
  await page.goto('/reports', { waitUntil: 'domcontentloaded' })
  await waitForStableLayout(page)
  const strip = page.locator('dl[aria-label="This cycle at a glance"]')
  await expect(strip.getByText('HouseHold monthly contribution')).toBeVisible()
  const cells = await strip.evaluate(element =>
    [...element.children].map(cell => {
      const rect = cell.getBoundingClientRect()
      return { top: Math.round(rect.top), height: Math.round(rect.height) }
    }))
  expect(cells).toHaveLength(4)
  // Cells sharing a row must share a height: the description may not add a line beneath one of them.
  const heights = new Set(cells.map(cell => cell.height))
  expect([...heights]).toHaveLength(1)
  const overflowing = await strip.evaluate(element =>
    [...element.querySelectorAll('dd')].some(dd => dd.scrollWidth > dd.clientWidth + 1))
  expect(overflowing).toBe(false)
})
