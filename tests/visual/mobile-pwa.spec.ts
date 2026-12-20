import { expect, test } from '@playwright/test'
import type { TaxReliefCategoryDefinition, VaultDocument } from '../../src/types'
import {
  establishSession,
  mockApi,
  seedDraftTransaction,
  vaultDocuments,
  waitForStableLayout,
  openTransactionForm,
} from './visualTestSupport'

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.clock.setFixedTime(new Date('2026-07-30T10:00:00+08:00'))
})

test('production routes do not create viewport horizontal overflow', async ({ page }) => {
  if (test.info().project.name.startsWith('mobile')) {
    await page.setViewportSize({ width: 320, height: 844 })
  }
  await establishSession(page)
  await seedDraftTransaction(page)
  await mockApi(page)

  for (const route of ['/dashboard', '/reports', '/recurring', '/ledger', '/commitments-rewards', '/settings', '/investments', '/vault', '/drafts']) {
    await page.goto(route, { waitUntil: 'domcontentloaded' })
    await expect(page.locator('main')).toBeVisible()
    await page.waitForFunction(() => document.fonts.status === 'loaded')

    const dimensions = await page.evaluate(() => ({
      route: window.location.pathname,
      viewportWidth: document.documentElement.clientWidth,
      pageWidth: document.documentElement.scrollWidth,
    }))

    expect(
      dimensions.pageWidth,
      `${dimensions.route} is ${dimensions.pageWidth - dimensions.viewportWidth}px wider than its viewport`,
    ).toBeLessThanOrEqual(dimensions.viewportWidth + 1)
  }

  if (test.info().project.name.startsWith('mobile')) {
    await page.goto('/wealth/accounts', { waitUntil: 'domcontentloaded' })
    const panel = page.getByRole('region', { name: 'Accounts', exact: true })
    const searchInput = panel.getByRole('searchbox', { name: 'Filter accounts' })
    const firstAddButton = panel.getByRole('button', { name: 'Add account' }).first()

    await expect(panel).toBeVisible()
    await expect(searchInput).toBeVisible()
    await expect(firstAddButton).toBeVisible()

    const geometry = await panel.evaluate(element => {
      const searchElement = element.querySelector('input[type="search"]')
      if (!searchElement) throw new Error('Accounts search was not rendered')
      const panelBounds = element.getBoundingClientRect()
      const searchBounds = searchElement.getBoundingClientRect()
      return {
        viewportWidth: document.documentElement.clientWidth,
        pageWidth: document.documentElement.scrollWidth,
        searchLeft: searchBounds.left,
        searchRight: searchBounds.right,
        panelLeft: panelBounds.left,
        panelRight: panelBounds.right,
      }
    })
    expect(geometry.pageWidth).toBeLessThanOrEqual(geometry.viewportWidth + 1)
    expect(geometry.searchLeft).toBeGreaterThanOrEqual(geometry.panelLeft)
    expect(geometry.searchRight).toBeLessThanOrEqual(geometry.panelRight)
  }
})

test('saved theme is applied before the PWA application bundle runs', async ({ page }) => {
  test.skip(test.info().project.name !== 'mobile-light', 'One mobile project proves the pre-React launch contract.')

  await page.addInitScript(() => {
    localStorage.setItem('auth_username', 'visual-user')
    localStorage.setItem('dark_mode', 'false')
    localStorage.setItem('dark_mode:visual-user', 'true')
  })
  await page.route('**/assets/index-*.js', route => route.abort())
  await page.goto('/', { waitUntil: 'domcontentloaded' })

  await expect(page.locator('html')).toHaveClass(/\bdark\b/)
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#090b11')

  // An installed WebAPK paints Android's status and navigation bars from the value
  // baked in at install time and ignores the live updates asserted above, so both
  // static sources have to be the dark surface. Shipping the light one leaves those
  // bars white for every installed user whichever theme they picked.
  const documentResponse = await page.request.get('/')
  expect(documentResponse.ok()).toBe(true)
  const documentHtml = await documentResponse.text()
  expect(documentHtml).toContain('<meta name="theme-color" content="#090b11" />')
  expect(documentHtml).not.toContain('#f5f6f8')

  const manifestResponse = await page.request.get('/manifest.webmanifest')
  expect(manifestResponse.ok()).toBe(true)
  const manifest = await manifestResponse.json()
  expect(manifest).toMatchObject({
    display: 'standalone',
    background_color: '#090b11',
    theme_color: '#090b11',
    orientation: 'portrait-primary',
  })
})

test('mobile PWA runs with touch input and an active service worker', async ({ page }) => {
  test.skip(test.info().project.name !== 'mobile-light', 'One mobile project proves the installed-PWA runtime contract.')

  await establishSession(page)
  await mockApi(page)
  await page.goto('/', { waitUntil: 'load' })

  const inputCapabilities = await page.evaluate(() => ({
    maxTouchPoints: navigator.maxTouchPoints,
    coarsePointer: matchMedia('(pointer: coarse)').matches,
  }))
  expect(inputCapabilities.maxTouchPoints).toBeGreaterThan(0)
  expect(inputCapabilities.coarsePointer).toBe(true)
  await expect.poll(
    () => page.evaluate(() => navigator.serviceWorker.getRegistrations().then(registrations => registrations.length)),
    { timeout: 15_000 },
  ).toBeGreaterThan(0)
})

test('mobile quick add moves focus into the sheet and restores it on Escape', async ({ page }) => {
  test.skip(!test.info().project.name.startsWith('mobile'), 'The tab bar and its add button are mobile-only.')

  await establishSession(page)
  await mockApi(page)
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  const trigger = page.getByRole('button', { name: 'Quick add', exact: true })
  await trigger.click()

  const sheet = page.getByRole('dialog', { name: 'Quick add' })
  await expect(sheet).toBeVisible()
  await expect(sheet.getByRole('menuitem', { name: /Expense/ })).toBeVisible()
  await expect.poll(() => sheet.evaluate(element => element.contains(document.activeElement))).toBe(true)
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(trigger).toBeFocused()
})

test('settings tabs support roving keyboard focus on mobile', async ({ page }) => {
  test.skip(!test.info().project.name.startsWith('mobile'), 'The narrow settings tab rail is the focus of this check.')

  await establishSession(page)
  await mockApi(page)
  await page.goto('/settings', { waitUntil: 'domcontentloaded' })
  const preferencesTab = page.getByRole('tab', { name: 'Preferences' })
  await preferencesTab.focus()
  await page.keyboard.press('ArrowRight')

  const investmentTab = page.getByRole('tab', { name: 'Investment plan' })
  await expect(investmentTab).toBeFocused()
  await expect(investmentTab).toHaveAttribute('aria-selected', 'true')
})

test('Investment Plan and Security settings render without a suspended chunk', async ({ page }) => {
  await establishSession(page)
  await mockApi(page)
  await page.goto('/settings', { waitUntil: 'domcontentloaded' })

  await page.getByRole('tab', { name: 'Investment plan' }).click()
  await expect(page.getByRole('heading', { name: /Portfolio targets/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: /Investment classification/ })).toBeVisible()

  await page.getByRole('tab', { name: 'Security & devices' }).click()
  for (const heading of ['Active Devices', 'Change Password', 'Two-Factor Authentication', 'Device Unlock']) {
    await expect(page.getByRole('heading', { name: heading })).toBeVisible()
  }
})

test('mobile transaction sheet remains contained at keyboard height', async ({ page }) => {
  test.skip(!test.info().project.name.startsWith('mobile'), 'The virtual-keyboard viewport is mobile-only.')

  await page.setViewportSize({ width: 390, height: 500 })
  await establishSession(page)
  await mockApi(page)
  await page.goto('/ledger', { waitUntil: 'domcontentloaded' })
  await openTransactionForm(page)
  const dialog = page.getByRole('dialog', { name: 'Add Transaction' })
  await expect(dialog).toBeVisible()
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true)
  await expect.poll(
    () => dialog.evaluate(element => element.getBoundingClientRect().bottom),
    { timeout: 2_000 },
  ).toBeLessThanOrEqual(501)

  const dimensions = await dialog.evaluate(element => {
    const bounds = element.getBoundingClientRect()
    const backdrop = element.closest('.sheet-backdrop')?.getBoundingClientRect()
    const entrance = element.parentElement
    const entranceBounds = entrance?.getBoundingClientRect()
    return {
      top: bounds.top,
      bottom: bounds.bottom,
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      viewportHeight: window.innerHeight,
      visualViewportHeight: window.visualViewport?.height,
      appViewportHeight: getComputedStyle(document.documentElement).getPropertyValue('--app-vvh'),
      panelMaxHeight: getComputedStyle(element).maxHeight,
      panelTransform: getComputedStyle(element).transform,
      backdrop: backdrop ? { top: backdrop.top, bottom: backdrop.bottom, height: backdrop.height } : null,
      entrance: entrance && entranceBounds ? {
        top: entranceBounds.top,
        bottom: entranceBounds.bottom,
        height: entranceBounds.height,
        transform: getComputedStyle(entrance).transform,
      } : null,
    }
  })
  expect(dimensions.top).toBeGreaterThanOrEqual(-1)
  expect(dimensions.bottom, `Sheet geometry: ${JSON.stringify(dimensions)}`)
    .toBeLessThanOrEqual(dimensions.viewportHeight + 1)
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth + 1)
})

test('draft attachments survive a reload before the batch is added', async ({ page }) => {
  test.skip(test.info().project.name !== 'mobile-light', 'One browser project proves IndexedDB draft persistence.')

  await establishSession(page)
  await seedDraftTransaction(page)
  await mockApi(page, {
    reliefCategories: [{ id: 'medical', name: 'Medical', limit: 10_000 }],
  })
  await page.goto('/drafts', { waitUntil: 'domcontentloaded' })
  await waitForStableLayout(page)

  await expect(page.getByText('Weekend market')).toBeVisible({ timeout: 15_000 })
  // Compact rows keep Edit and Delete in the swipe drawer, which stays inert and covered by the
  // card until the row is swiped open — the bottom-right chevron disclosure that used to open it
  // was deliberately removed. The needs-review panel's Review button is the affordance a tap can
  // reach, and it opens the same draft editor.
  const draftRow = page.locator('[id^="draft-row-"]').filter({ hasText: 'Weekend market' })
  const openEditor = draftRow.getByRole('button', { name: 'Review' })
  await expect(openEditor.first()).toBeVisible({ timeout: 5_000 })
  await openEditor.first().click()
  const dialog = page.getByRole('dialog', { name: 'Edit Draft' })
  await expect(dialog).toBeVisible({ timeout: 15_000 })
  await dialog.locator('input[type="file"][multiple]').setInputFiles({
    name: 'weekend-market.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4 draft receipt'),
  })
  await dialog.getByRole('combobox', { name: 'Tax relief category for weekend-market.pdf' }).click()
  await page.getByRole('option', { name: /Medical/ }).click()
  await dialog.getByRole('button', { name: 'Save Draft' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('1 attachment')).toBeVisible()

  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByText('1 attachment')).toBeVisible()
  await expect(page.getByText('Weekend market')).toBeVisible({ timeout: 15_000 })
  await expect(openEditor.first()).toBeVisible({ timeout: 5_000 })
  await openEditor.first().click()
  await expect(page.getByRole('dialog', { name: 'Edit Draft' }).getByText('weekend-market.pdf')).toBeVisible()
})

const responsiveRoutes = [
  { path: '/reports', slug: 'reports', readyText: 'Net this cycle' },
  { path: '/recurring', slug: 'recurring', readyText: 'Bills & subscriptions' },
  { path: '/ledger', slug: 'ledger', readyText: 'Neighbourhood Grocer' },
  { path: '/ledger?all=1', slug: 'ledger-all-cycles', readyText: 'Neighbourhood Grocer' },
  { path: '/commitments-rewards', slug: 'commitments-rewards', readyText: 'Commitments' },
  { path: '/settings', slug: 'settings', readyText: 'App Preferences' },
  { path: '/investments', slug: 'investments', readyText: 'Build your investment view' },
  { path: '/vault', slug: 'vault', readyText: '2026-tax-return.pdf' },
  { path: '/drafts', slug: 'drafts', readyText: 'Weekend market' },
] as const

test('draft recording order control persists at every responsive size', async ({ page }) => {
  await establishSession(page)
  await page.addInitScript(drafts => {
    if (!sessionStorage.getItem('draft-order-seeded')) {
      localStorage.setItem('draft_transactions', JSON.stringify(drafts))
      sessionStorage.setItem('draft-order-seeded', 'true')
    }
  }, [
    {
      id: 'draft-order-1',
      date: '2026-08-02',
      description: 'Weekend market',
      category: 'Food',
      ledgerCategory: 'Essentials',
      amount: -42.5,
      accountId: 'acct-essentials',
    },
    {
      id: 'draft-order-2',
      date: '2026-08-02',
      description: 'Car fuel',
      category: 'Transport',
      ledgerCategory: 'Essentials',
      amount: -30,
      accountId: 'acct-essentials',
    },
  ])
  await mockApi(page)
  await page.goto('/drafts', { waitUntil: 'domcontentloaded' })

  const firstGrip = page.getByRole('button', { name: /Reorder Weekend market\. Position 1 of 2/i })
  const secondGrip = page.getByRole('button', { name: /Reorder Car fuel\. Position 2 of 2/i })
  await expect(firstGrip).toBeVisible()
  await expect(secondGrip).toBeVisible()
  const firstBox = await firstGrip.boundingBox()
  expect(firstBox).not.toBeNull()
  if (!firstBox) return
  if (test.info().project.name.startsWith('mobile')) {
    expect(firstBox.width).toBeGreaterThanOrEqual(44)
    expect(firstBox.height).toBeGreaterThanOrEqual(44)
  }

  await firstGrip.press('ArrowDown')

  await expect(page.getByRole('button', { name: /Reorder Car fuel\. Position 1 of 2/i })).toBeVisible()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('button', { name: /Reorder Car fuel\. Position 1 of 2/i })).toBeVisible()
  await expect(page).toHaveScreenshot('draft-recording-order.png')
})

test('mobile draft review queue clears fixed navigation at keyboard height', async ({ page }) => {
  test.skip(!test.info().project.name.startsWith('mobile'), 'The keyboard-height check is mobile-only.')

  await establishSession(page)
  await page.addInitScript(drafts => {
    localStorage.setItem('draft_transactions', JSON.stringify(drafts))
  }, [{
    id: 'draft-keyboard-height',
    date: '2026-08-02',
    description: 'Weekend market',
    category: 'Food',
    ledgerCategory: 'Essentials',
    amount: -42.5,
    accountId: 'acct-essentials',
  }])
  await mockApi(page)
  await page.setViewportSize({ width: 390, height: 500 })
  await page.goto('/drafts', { waitUntil: 'domcontentloaded' })

  const reorder = page.getByRole('button', { name: /Reorder Weekend market\. Position 1 of 1/i })
  const addDraft = page.getByRole('button', { name: 'Add draft' })
  const batchAction = page.getByRole('button', { name: 'Add 1 draft to Ledger' })
  await expect(reorder).toBeVisible()
  await expect(addDraft).toBeVisible()
  await expect(batchAction).toBeEnabled()

  for (const control of [reorder, addDraft, batchAction]) {
    const box = await control.boundingBox()
    expect(box).not.toBeNull()
    if (!box) continue
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }

  // The batch action rides in a floating bar across the page (status on the left, the action on
  // the right) that has to clear the tab bar even at keyboard height.
  await batchAction.scrollIntoViewIfNeeded()
  const batchBox = await batchAction.boundingBox()
  const barWidth = await batchAction.evaluate(element => element.parentElement!.getBoundingClientRect().width)
  expect(batchBox).not.toBeNull()
  expect(barWidth).toBeGreaterThanOrEqual(300)
  if (batchBox) {
    expect(batchBox.y + batchBox.height).toBeLessThanOrEqual(500 - 76 + 1)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

for (const route of responsiveRoutes) {
  test(`responsive ${route.slug} viewport`, async ({ page }) => {

    await establishSession(page)
    if (route.path === '/drafts') await seedDraftTransaction(page)
    await mockApi(page, { documents: vaultDocuments })
    await page.goto(route.path, { waitUntil: 'domcontentloaded' })
    await expect(page.locator('main')).toBeVisible()
    // Scoped to main: the sidebar carries the same destination labels in the shell.
    await expect(page.locator('main').getByText(route.readyText, { exact: true }).first()).toBeVisible({ timeout: 15_000 })
    // The shell's own actions: the phone top bar below 640px, the sidebar from there up.
    const shell = page.locator('header[aria-label="App bar"], aside[aria-label="Sidebar"]')
    const logo = shell.getByRole('button', { name: 'Go to Today' })
    const searchAction = shell.getByRole('button', { name: 'Search your records' })
    const billsAction = shell.getByRole('button', { name: /bills/i })
    await expect(logo).toBeVisible()
    await expect(searchAction).toBeVisible()
    await expect(billsAction).toBeVisible()
    await page.waitForFunction(() => document.fonts.status === 'loaded')
    await waitForStableLayout(page)

    const width = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      page: document.documentElement.scrollWidth,
    }))
    expect(width.page).toBeLessThanOrEqual(width.viewport + 1)
    for (const action of [logo, searchAction, billsAction]) {
      const bounds = await action.evaluate(element => {
        const rect = element.getBoundingClientRect()
        return { left: rect.left, right: rect.right }
      })
      expect(bounds.left).toBeGreaterThanOrEqual(0)
      expect(bounds.right).toBeLessThanOrEqual(width.viewport)
    }
    if (route.path === '/reports' || route.path === '/recurring' || route.path === '/ledger') {
      const cycleSelect = page.getByRole('combobox', {
        name: route.path === '/reports' ? 'Report cycle' : route.path === '/ledger' ? 'Ledger cycle' : 'Recurring cycle',
        exact: true,
      })
      const cycleLabel = cycleSelect.locator('span.truncate')
      const cycleLabelWidth = await cycleLabel.evaluate(element => ({
        client: element.clientWidth,
        scroll: element.scrollWidth,
      }))
      expect(cycleLabelWidth.scroll, `${route.path} cycle range must remain visible`).toBeLessThanOrEqual(cycleLabelWidth.client + 1)
    }
    if (route.path === '/reports' || route.path === '/ledger') {
      const yearSelect = page.getByRole('combobox', {
        name: route.path === '/reports' ? 'Report cycle year' : 'Ledger cycle year',
      })
      // Content-sized on a phone so the month range beside it shows in full; the check that
      // matters is that its four digits are not truncated.
      const yearLabel = yearSelect.locator('span.truncate')
      const labelWidth = await yearLabel.evaluate(element => ({
        client: element.clientWidth,
        scroll: element.scrollWidth,
      }))
      expect(labelWidth.scroll, `${route.path} year label must not truncate`).toBeLessThanOrEqual(labelWidth.client + 1)
    }
    if (route.path === '/drafts') {
      const title = page.locator('[data-page-title-text="draft-transactions"]')
      await expect(title).toBeVisible()
      const titleWidth = await title.evaluate(element => ({
        client: element.clientWidth,
        scroll: element.scrollWidth,
      }))
      expect(titleWidth.scroll, 'draft page title must remain visible').toBeLessThanOrEqual(titleWidth.client + 1)
    }
    await expect(page).toHaveScreenshot(`responsive-${route.slug}.png`)
  })
}

const manyTransactions = Array.from({ length: 12 }, (_, index) => ({
  id: `tx-visual-page-${index}`,
  accountId: 'account-visual-essentials',
  date: '2026-08-01',
  description: `Neighbourhood Grocer ${index + 1}`,
  category: 'Food',
  ledgerCategory: 'Essentials',
  amount: -10 - index,
}))
const manyDocuments = Array.from({ length: 12 }, (_, index) => ({
  ...vaultDocuments[0],
  id: 100 + index,
  originalFileName: `receipt-${index + 1}.pdf`,
}))

// A single page of rows has no footer (see shouldShowPagination), so the footer's phone alignment is
// measured on lists long enough to span pages.
for (const route of [{ path: '/ledger', slug: 'ledger' }, { path: '/vault', slug: 'vault' }] as const) {
  test(`pagination footer is centred on a phone: ${route.slug}`, async ({ page }) => {
    test.skip(!test.info().project.name.startsWith('mobile'), 'The footer layout contract is a phone one.')
    await establishSession(page)
    await mockApi(page, { documents: manyDocuments, transactions: manyTransactions })
    await page.goto(route.path, { waitUntil: 'domcontentloaded' })
    await expect(page.locator('main')).toBeVisible()
    await waitForStableLayout(page)
    const resultsCount = page.locator('main [aria-live="polite"][aria-atomic="true"]').filter({ hasText: 'Showing' }).first()
    await expect(resultsCount).toContainText('Showing')
    const footer = resultsCount.locator('xpath=../..')
    const alignment = await footer.evaluate(element => {
      const rect = element.getBoundingClientRect()
      const centerOf = (target: Element | null) => {
        if (!target) throw new Error('Expected pagination group was not rendered.')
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
}

test('mobile Vault failure is explicit and never impersonates an empty vault', async ({ page }) => {
  test.skip(test.info().project.name !== 'mobile-dark', 'One mobile theme records the unavailable state.')

  await establishSession(page)
  await mockApi(page, { failDocuments: true })
  await page.goto('/vault', { waitUntil: 'domcontentloaded' })
  const errorHeading = page.getByText('Documents unavailable')
  await expect(errorHeading).toBeVisible()
  await expect(page.getByText('No documents match your filters.')).toHaveCount(0)
  await waitForStableLayout(page)
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await expect(page).toHaveScreenshot('mobile-pwa-vault-unavailable.png')
})

test('vault controls stay beside the results and selection actions do not shift them', async ({ page }) => {
  await establishSession(page)
  await mockApi(page, { documents: vaultDocuments })
  const vaultUrl = process.env.VAULT_VISUAL_BASE_URL
    ? new URL('/vault', process.env.VAULT_VISUAL_BASE_URL).toString()
    : '/vault'
  await page.goto(vaultUrl, { waitUntil: 'domcontentloaded' })

  const documentsRegion = page.getByRole('region', { name: 'Your documents' })
  await expect(documentsRegion).toBeVisible()
  await expect(documentsRegion.getByPlaceholder('Search file names or notes...')).toHaveCount(0)
  await expect(documentsRegion.getByRole('combobox', { name: 'Sort vault documents' })).toBeVisible()
  const year = page.getByRole('combobox', { name: 'Vault tax year' })
  await expect(year).toBeVisible()
  await expect(documentsRegion.getByRole('combobox', { name: 'Vault tax year' })).toHaveCount(0)
  await year.click()
  await expect(page.getByRole('option', { name: 'All years' })).toBeVisible()
  await page.keyboard.press('Escape')

  const filterBar = documentsRegion.getByTestId('document-filter-bar')
  const toolbar = documentsRegion.getByTestId('document-selection-toolbar')
  const results = documentsRegion.getByTestId('document-results')

  await expect(documentsRegion.getByRole('checkbox', { name: 'Select all documents on this page' })).toHaveCount(0)
  await documentsRegion.getByRole('button', { name: 'Select' }).click()
  const selectAll = documentsRegion.getByRole('checkbox', { name: 'Select all documents on this page' })
  await expect(selectAll).toBeVisible()
  const before = await page.evaluate(() => {
    const filter = document.querySelector<HTMLElement>('[data-testid="document-filter-bar"]')!
    const selection = document.querySelector<HTMLElement>('[data-testid="document-selection-toolbar"]')!
    const documentResults = document.querySelector<HTMLElement>('[data-testid="document-results"]')!
    return {
      filterBottom: filter.getBoundingClientRect().bottom,
      toolbarTop: selection.getBoundingClientRect().top,
      toolbarHeight: selection.getBoundingClientRect().height,
      resultsTop: documentResults.getBoundingClientRect().top,
    }
  })
  expect(before.toolbarTop - before.filterBottom).toBeLessThanOrEqual(16)

  await selectAll.check()
  await expect(documentsRegion.getByRole('button', { name: 'Download selected documents' })).toBeVisible()
  await expect(documentsRegion.getByRole('button', { name: 'Delete selected documents' })).toBeVisible()
  await expect(toolbar.getByText('2 selected')).toBeVisible()

  const after = await page.evaluate(() => {
    const filter = document.querySelector<HTMLElement>('[data-testid="document-filter-bar"]')!
    const selection = document.querySelector<HTMLElement>('[data-testid="document-selection-toolbar"]')!
    const documentResults = document.querySelector<HTMLElement>('[data-testid="document-results"]')!
    return {
      filterBottom: filter.getBoundingClientRect().bottom,
      toolbarTop: selection.getBoundingClientRect().top,
      toolbarHeight: selection.getBoundingClientRect().height,
      resultsTop: documentResults.getBoundingClientRect().top,
    }
  })
  expect(after.toolbarTop - after.filterBottom).toBeCloseTo(before.toolbarTop - before.filterBottom, 0)
  expect(after.toolbarHeight).toBeCloseTo(before.toolbarHeight, 0)
  expect(after.resultsTop - after.toolbarTop).toBeCloseTo(before.resultsTop - before.toolbarTop, 0)
  await expect(filterBar).toBeVisible()
  await expect(results).toBeVisible()
})

test('mobile document rows keep amount editing and tax relief controls inside the row', async ({ page }) => {
  test.skip(!test.info().project.name.startsWith('mobile'), 'The row layout is mobile-only.')

  const document: VaultDocument = {
    ...vaultDocuments[0],
    id: 3,
    originalFileName: 'INV-049837.pdf',
    amount: 56,
    reliefCategory: 'sports-lifestyle',
  }
  const reliefCategories: TaxReliefCategoryDefinition[] = [{
    id: 'sports-lifestyle',
    name: 'Sports Lifestyle',
    limit: 1_000,
  }]

  await establishSession(page)
  await mockApi(page, { documents: [document], reliefCategories })
  await page.goto('/vault', { waitUntil: 'domcontentloaded' })

  const card = page.getByTestId('document-card-3')
  await expect(card).toBeVisible()
  // A phone row folds its editors away; opening the row reveals them in place.
  await card.getByRole('button', { name: 'Details for INV-049837.pdf' }).click()
  await card.getByRole('button', { name: /56\.00/ }).click()

  const amountInput = card.getByRole('textbox', { name: 'Amount for INV-049837.pdf' })
  const reliefButton = card.getByRole('button', { name: 'Change tax relief category for INV-049837.pdf' })
  await expect(amountInput).toBeVisible()
  await expect(reliefButton).toBeVisible()

  const cardBounds = await card.evaluate(element => {
    const bounds = element.getBoundingClientRect()
    return { left: bounds.left, right: bounds.right }
  })
  for (const control of [amountInput, reliefButton]) {
    const bounds = await control.evaluate(element => {
      const box = element.getBoundingClientRect()
      return { left: box.left, right: box.right }
    })
    expect(bounds.left).toBeGreaterThanOrEqual(cardBounds.left)
    expect(bounds.right).toBeLessThanOrEqual(cardBounds.right)
  }
  expect(await card.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
})

test('mobile category toolbar keeps the filter and Add action on one row', async ({ page }) => {
  test.skip(!test.info().project.name.startsWith('mobile'), 'The compact toolbar is mobile-only.')

  await page.setViewportSize({ width: 320, height: 844 })
  await establishSession(page)
  await mockApi(page)
  await page.goto('/plan/budget', { waitUntil: 'domcontentloaded' })
  await page.getByRole('tab', { name: 'Categories & limits' }).click()

  const search = page.getByRole('searchbox', { name: 'Search categories' })
  const filter = page.getByRole('combobox', { name: 'Filter transaction categories by flow' })
  const toolbar = search.locator('..').locator('..')
  const add = toolbar.getByRole('button', { name: 'Add', exact: true })
  await expect(search).toBeVisible()
  await expect(filter).toBeVisible()
  await expect(add).toBeVisible()

  const [toolbarBounds, filterBounds, addBounds] = await Promise.all([
    toolbar.evaluate(element => {
      const bounds = element.getBoundingClientRect()
      return { top: bounds.top, bottom: bounds.bottom }
    }),
    filter.evaluate(element => {
      const bounds = element.getBoundingClientRect()
      return { top: bounds.top, bottom: bounds.bottom }
    }),
    add.evaluate(element => {
      const bounds = element.getBoundingClientRect()
      return { top: bounds.top, bottom: bounds.bottom }
    }),
  ])

  expect(filterBounds.top).toBeGreaterThanOrEqual(toolbarBounds.top)
  expect(addBounds.top).toBeGreaterThanOrEqual(toolbarBounds.top)
  expect(filterBounds.bottom).toBeLessThanOrEqual(toolbarBounds.bottom)
  expect(addBounds.bottom).toBeLessThanOrEqual(toolbarBounds.bottom)
})

test('long category and spending-limit lists page independently', async ({ page }) => {
  const categories = Array.from({ length: 24 }, (_, index) => ({
    id: `budget-category-${index + 1}`,
    name: `Budget category ${String(index + 1).padStart(2, '0')}`,
    type: 'outflow',
    cycleLimit: index < 12 ? 100 : null,
  }))
  await establishSession(page)
  await mockApi(page, { categories })
  await page.goto('/plan/budget')
  await page.getByRole('tab', { name: 'Categories & limits' }).click()

  const limits = page.getByRole('region', { name: 'Spending limits' })
  const tracked = limits.getByRole('navigation', { name: 'Tracked limits pagination' })
  await tracked.getByRole('button', { name: 'Next' }).click()
  await expect(limits.getByRole('switch', { name: 'Track Budget category 12 cycle spending' })).toBeVisible()
  await limits.getByRole('button', { name: /Without a limit/ }).click()
  const untracked = limits.getByRole('navigation', { name: 'Categories without limits pagination' })
  await untracked.getByRole('button', { name: 'Next' }).click()
  const lastLimit = limits.getByRole('switch', { name: 'Track Budget category 24 cycle spending' })
  await expect(lastLimit).toBeVisible()
  await expect(limits.getByRole('switch', { name: 'Track Budget category 12 cycle spending' })).toBeVisible()
  await expect.poll(() => limits.evaluate(panel => panel.scrollWidth - panel.clientWidth)).toBeLessThanOrEqual(1)
  await lastLimit.click()
  await limits.evaluate(panel => panel.scrollIntoView({ block: 'start' }))
  const saveLimits = limits.getByRole('button', { name: 'Save limits' })
  await expect.poll(() => saveLimits.evaluate(button => {
    const bounds = button.getBoundingClientRect()
    const hit = document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2)
    return hit !== null && button.contains(hit)
  })).toBe(true)
  await untracked.getByRole('button', { name: /^Prev(ious)?$/ }).click()
  await limits.getByRole('button', { name: 'Save limits' }).click()
  const amount = limits.getByRole('textbox', { name: /^Budget category 24 limit per cycle/i })
  await expect(amount).toBeFocused()
  await amount.fill('120/0')
  await amount.press('=')
  await expect(limits.getByText(/Could not calculate/)).toBeVisible()
  await amount.fill('120/3')
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    await limits.getByRole('button', { name: 'Calculate result' }).click()
  } else {
    await amount.press('=')
  }
  await expect(amount).toHaveValue('40.00')
  await expect(limits.getByText(/Could not calculate/)).toHaveCount(0)
  await limits.getByRole('button', { name: 'Discard' }).click()

  const names = page.getByRole('region', { name: 'Categories', exact: true })
  const categoryPages = names.getByRole('navigation', { name: 'Categories pagination' })
  await categoryPages.getByRole('button', { name: 'Next' }).click()
  await expect(categoryPages.getByText(/Showing 11 to 20 of 24 entries/)).toBeVisible()
  await names.getByRole('searchbox', { name: 'Search categories' }).fill('Budget category 24')
  await expect(names.getByText('Budget category 24', { exact: true })).toBeVisible()
  await expect(categoryPages).toHaveCount(0)
  await expect.poll(() => names.evaluate(panel => panel.scrollWidth - panel.clientWidth)).toBeLessThanOrEqual(1)
})

// The primary action stays in the header across both sections. Only Bills has a cycle picker.
test('recurring summary header keeps its shape and top action across both sections', async ({ page }) => {
  test.skip(!test.info().project.name.startsWith('mobile'), 'The section header is measured on mobile.')

  await establishSession(page)
  await mockApi(page)
  await page.goto('/recurring', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'Bills & subscriptions', level: 1 })).toBeVisible({ timeout: 15_000 })
  await page.waitForFunction(() => document.fonts.status === 'loaded')
  await waitForStableLayout(page)

  const headerBounds = async () => page.getByRole('heading', { level: 1 })
    .evaluate(heading => {
      const header = heading.closest('header') ?? heading.parentElement!.parentElement!
      const rect = header.getBoundingClientRect()
      return { width: Math.round(rect.width), height: Math.round(rect.height), top: Math.round(rect.top) }
    })

  const billsHeader = await headerBounds()
  const newBill = page.getByRole('button', { name: 'New bill' })
  await expect(newBill).toBeVisible()
  const billTop = await newBill.evaluate(element => Math.round(element.getBoundingClientRect().top))

  const planSections = page.getByRole('navigation', { name: 'Plan sections' })
  await expect(planSections.getByRole('button', { name: 'Bills' })).toHaveAttribute('aria-current', 'page')
  await planSections.getByRole('button', { name: 'Loans' }).click()
  await expect(page.getByRole('heading', { name: 'Loans', level: 1 })).toBeVisible()
  // Both sections are the same tab, so the highlight has to follow the address, not the tab.
  await expect(planSections.getByRole('button', { name: 'Loans' })).toHaveAttribute('aria-current', 'page')
  await waitForStableLayout(page)

  const loansHeader = await headerBounds()
  const newLoan = page.getByRole('button', { name: 'New loan' })
  await expect(newLoan).toBeVisible()
  const loanTop = await newLoan.evaluate(element => Math.round(element.getBoundingClientRect().top))

  expect(loansHeader.width).toBe(billsHeader.width)
  expect(Math.abs(loansHeader.height - billsHeader.height)).toBeLessThanOrEqual(24)
  expect(Math.abs((loanTop - loansHeader.top) - (billTop - billsHeader.top))).toBeLessThanOrEqual(24)
  await expect(page.getByRole('combobox', { name: 'Recurring cycle', exact: true })).toHaveCount(0)
  // Adding a loan lives in the page header, not beside the "Tracked loans" sub-heading.
  await expect(page.getByRole('button', { name: 'Add loan' })).toHaveCount(0)

  await expect(page).toHaveScreenshot('mobile-pwa-recurring-loans.png')
})

test('editing a category flow type holds the row still and keeps a 44px target', async ({ page }) => {
  await establishSession(page)
  await mockApi(page, {
    categories: [
      { id: 'groceries', name: 'Groceries', type: 'outflow' },
      { id: 'refunds', name: 'Refunds', type: 'both' },
      { id: 'salary', name: 'Salary', type: 'inflow' },
    ],
  })
  await page.goto('/plan/budget', { waitUntil: 'domcontentloaded' })
  await page.getByRole('tab', { name: 'Categories & limits' }).click()

  const groups = page.getByRole('group', { name: /^Flow restriction for / })
  const order = () => groups.evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')))
  // Grouped by saved type: both, then inflow, then outflow.
  await expect.poll(order).toEqual([
    'Flow restriction for Refunds',
    'Flow restriction for Salary',
    'Flow restriction for Groceries',
  ])

  const target = page.getByRole('button', { name: 'Restrict to money out for Salary' })
  // Measured against the first row rather than the viewport or the document: clicking can scroll
  // an ancestor into view, and any such scroll cancels out of a difference between two rows.
  const offsetFromFirstRow = () => groups.evaluateAll(nodes => {
    const first = nodes[0].getBoundingClientRect().y
    const salary = nodes.find(node => node.getAttribute('aria-label')!.endsWith('Salary'))!
    return Math.round(salary.getBoundingClientRect().y - first)
  })
  const offsetBefore = await offsetFromFirstRow()
  const boxBefore = (await target.boundingBox())!
  if (test.info().project.name.startsWith('mobile')) {
    expect(boxBefore.height).toBeGreaterThanOrEqual(44)
    expect(boxBefore.width).toBeGreaterThanOrEqual(44)
  }

  await target.click()

  // The pointer must still be over the same control: an unsaved type change may not reorder rows.
  await expect(target).toHaveAttribute('aria-pressed', 'true')
  expect(await offsetFromFirstRow()).toBe(offsetBefore)
  expect(await order()).toEqual([
    'Flow restriction for Refunds',
    'Flow restriction for Salary',
    'Flow restriction for Groceries',
  ])
  await expect(page.getByText(/1 category flow type modified/)).toBeVisible()

  // The whole row cluster stays inside the viewport at 390px rather than overflowing sideways.
  const overflows = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  expect(overflows).toBe(false)
})
