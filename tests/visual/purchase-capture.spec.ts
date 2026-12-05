import { expect, test, type Page } from '@playwright/test'
import { establishSession, mockApi } from './visualTestSupport'

/** Native bridge simulation exercises the actual shipped React UI; it is not handset proof. */
async function nativeCapture(page: Page, tapped: boolean, access = true, transactionType: 'outflow' | 'transfer' = 'outflow', recovery = false) {
  await page.addInitScript(({ tapped, access, transactionType, recovery }) => {
    // These cases start past the first-run permissions offer, which has its own spec.
    localStorage.setItem('financialapp.permissionSetup.v1', 'completed')
    const candidate: Record<string, unknown> = { id: 'capture-one', transactionId: '11111111-1111-4111-8111-111111111111', sourcePackage: 'bank.example', sourceLabel: 'Example bank', capturedAt: Date.now(), excerpt: 'Payment successful at COFFEE HOUSE', description: 'COFFEE HOUSE', transactionType, possibleDuplicate: false }
    let tapId: string | undefined = tapped ? 'capture-one' : undefined
    let completed = false
    let enabled = true
    let packages = ['bank.example']
    let active = true
    let listenerConnected = !recovery
    let listenerRecovery: 'stalled' | 'connecting' = 'stalled'
    const captureListeners = new Map<string, (event: { isActive: boolean }) => void>()
    const listeners = new Map<string, (event: { isActive: boolean }) => void>()
    let listenerId = 0
    const simulation = window as unknown as { emitNativeState: (active: boolean) => void; authRequests: number }
    simulation.authRequests = 0
    const recoverySimulation = window as unknown as { connectCapture: () => void; waitCapture: () => void; reconnectOwner?: string }
    recoverySimulation.connectCapture = () => { listenerConnected = true; captureListeners.forEach(callback => callback({ isActive: true })) }
    recoverySimulation.waitCapture = () => { listenerConnected = false; listenerRecovery = 'stalled'; captureListeners.forEach(callback => callback({ isActive: true })) }
    simulation.emitNativeState = value => { active = value; listeners.forEach(callback => callback({ isActive: value })) }
    const methods: Record<string, string[]> = {
      PurchaseCapture: ['activate', 'state', 'reconnect', 'configure', 'applications', 'consumeTap', 'update', 'openAccessSettings', 'requestNotifications', 'openNotificationSettings', 'openBatterySettings', 'wipe'],
      SecureStorage: ['internalGetItem', 'internalSetItem', 'internalRemoveItem', 'getPrefixedKeys', 'setSynchronizeKeychain'],
      PrivacyScreen: ['setHidden'], App: ['getState'], SplashScreen: ['hide'], StatusBar: ['setStyle', 'setBackgroundColor'], Keyboard: ['setResizeMode'], BiometricAuthNative: ['checkBiometry', 'internalAuthenticate'],
    }
    const win = window as unknown as { CapacitorCustomPlatform: unknown; Capacitor: unknown }
    win.CapacitorCustomPlatform = { name: 'android' }
    win.Capacitor = {
      PluginHeaders: Object.entries(methods).map(([name, names]) => ({ name, methods: [...names.map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'promise' }] })),
      nativeCallback: (plugin: string, method: string, options: Record<string, unknown>, callback: (event: { isActive: boolean }) => void) => {
        const id = String(++listenerId)
        if (plugin === 'App' && method === 'addListener' && options.eventName === 'appStateChange') listeners.set(id, callback)
        if (plugin === 'PurchaseCapture' && method === 'addListener' && options.eventName === 'changed') captureListeners.set(id, callback)
        return id
      },
      nativePromise: async (plugin: string, method: string, options: Record<string, unknown> = {}) => {
        if (plugin === 'SecureStorage' && method === 'internalGetItem') return { data: String(options.prefixedKey).endsWith('auth_token') ? JSON.stringify('visual-token') : null }
        if (method === 'removeListener') { listeners.delete(String(options.callbackId)); captureListeners.delete(String(options.callbackId)) }
        if (plugin === 'App' && method === 'getState') return { isActive: active }
        if (plugin === 'BiometricAuthNative' && method === 'checkBiometry') return { isAvailable: true, deviceIsSecure: true, biometryType: 1, biometryTypes: [1] }
        if (plugin === 'BiometricAuthNative') { simulation.authRequests++; return new Promise(resolve => { (window as unknown as { unlockDevice: () => void }).unlockDevice = () => resolve({}) }) }
        if (plugin !== 'PurchaseCapture') return {}
        if (method === 'state') return { enabled, packages, candidates: completed ? [] : [candidate], access, notifications: true, batteryUnrestricted: recovery, tapId, ...(recovery ? { listenerConnected, listenerRecovery, listenerDiagnostics: { reconnectAttempts: 5, lastEvent: 'disconnected', lastFailure: '', recoveryScheduled: true } } : {}) }
        if (method === 'reconnect') { recoverySimulation.reconnectOwner = String(options.owner); listenerRecovery = 'connecting'; captureListeners.forEach(callback => callback({ isActive: true })) }
        if (method === 'openAccessSettings' || method === 'openNotificationSettings' || method === 'openBatterySettings') simulation.emitNativeState(false)
        if (method === 'configure') { enabled = Boolean(options.enabled); packages = options.packages as string[] }
        if (method === 'consumeTap') tapId = undefined
        if (method === 'applications') return { applications: [{ packageName: 'bank.example', label: 'Example bank' }, { packageName: 'wallet.example', label: 'Example wallet' }] }
        if (method === 'update') {
          if (options.action === 'edit') candidate.edits = options.data
          if (options.action === 'prepare') candidate.prepared = options.data
          if (options.action === 'complete' || options.action === 'discard') completed = true
          return candidate
        }
        return {}
      },
    }
  }, { tapped, access, transactionType, recovery })
}

async function openNative(page: Page, tapped = false, tab = 'ledger', access = true, transactionType: 'outflow' | 'transfer' = 'outflow', recovery = false) {
  await establishSession(page)
  await nativeCapture(page, tapped, access, transactionType, recovery)
  await mockApi(page)
  await page.goto(`/${tab}`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'Unlock FinancialApp' })).toBeVisible()
  await expect(page.getByText('Detected from Example bank')).not.toBeVisible()
  await page.waitForFunction(() => typeof (window as unknown as { unlockDevice?: unknown }).unlockDevice === 'function')
  await page.evaluate(() => (window as unknown as { unlockDevice: () => void }).unlockDevice())
}

test('detected transaction discards with one click', async ({ page }) => {
  await openNative(page)
  await page.getByRole('button', { name: 'Review 1 detected transaction', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'Detected transactions' })
  await expect(sheet.getByText('COFFEE HOUSE', { exact: true })).toBeVisible()
  const discard = sheet.getByRole('button', { name: 'Discard', exact: true })
  await discard.click({ trial: true })
  const hit = await discard.evaluate(element => {
    const box = element.getBoundingClientRect()
    return { height: box.height, receivesPointer: element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)) }
  })
  expect(hit.receivesPointer).toBe(true)
  expect(hit.height).toBeGreaterThanOrEqual((page.viewportSize()?.width ?? 0) < 1024 ? 44 : 36)
  await sheet.screenshot({ path: test.info().outputPath('detected-transaction-discard.png') })
  await discard.click()
  await expect(sheet.getByText('You’re all caught up')).toBeVisible()
  await expect(sheet.getByText('Discard this detected transaction?')).toHaveCount(0)
})

test('completed setup distinguishes a stalled listener and retries live detection', async ({ page }) => {
  await openNative(page, false, 'settings', true, 'outflow', true)
  const card = page.getByRole('region', { name: 'Transaction detection', exact: true })
  await expect(card.getByText('Not listening', { exact: true })).toBeVisible()
  await card.getByRole('button', { name: 'Finish setup' }).click()
  const sheet = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Transaction detection setup' }) })
  const health = sheet.getByRole('region', { name: 'Live detection connection' })
  await expect(health.getByText(/retry automatically/)).toBeVisible()
  await expect(sheet.getByText(/Android may still disconnect detection/)).toBeVisible()
  await expect(sheet.locator('li').filter({ hasText: '— Done' })).toHaveCount(4)
  await expect(health.getByRole('button', { name: 'Reset notification access' })).toBeVisible()
  expect(await sheet.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(false)
  for (const name of ['Reset notification access', 'Retry connection']) {
    const button = health.getByRole('button', { name })
    const targetHeight = (page.viewportSize()?.width ?? 0) < 1024 ? 44 : 36
    // Trial actionability waits for the sheet to settle without opening Android settings.
    await button.click({ trial: true })
    const hit = await button.evaluate(element => {
      const box = element.getBoundingClientRect()
      return { height: box.height, receivesPointer: element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)) }
    })
    expect(hit.receivesPointer).toBe(true)
    expect(hit.height).toBeGreaterThanOrEqual(targetHeight)
  }
  await sheet.screenshot({ path: test.info().outputPath('detection-not-listening.png') })
  await health.getByRole('button', { name: 'Retry connection' }).click()
  await expect(health.getByText('Connecting', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { reconnectOwner?: string }).reconnectOwner)).toBeTruthy()
  await sheet.screenshot({ path: test.info().outputPath('detection-reconnecting.png') })
  await page.evaluate(() => (window as unknown as { connectCapture: () => void }).connectCapture())
  await expect(health.getByText('Listening', { exact: true })).toBeVisible()
  await expect(health.getByRole('button', { name: 'Retry connection' })).toHaveCount(0)
  await page.evaluate(() => (window as unknown as { waitCapture: () => void }).waitCapture())
  await expect(health.getByText('Not listening', { exact: true })).toBeVisible()
  await expect(health.getByText(/retry automatically/)).toBeVisible()
  await page.evaluate(() => (window as unknown as { connectCapture: () => void }).connectCapture())
  await expect(health.getByText('Listening', { exact: true })).toBeVisible()
  expect(await sheet.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(false)
  const viewport = page.viewportSize()
  if (viewport && viewport.width < 640) {
    await page.setViewportSize({ width: viewport.width, height: 500 })
    await page.evaluate(() => (window as unknown as { waitCapture: () => void }).waitCapture())
    await expect(health.getByText(/retry automatically/)).toBeVisible()
    for (const name of ['Reset notification access', 'Retry connection']) {
      const button = health.getByRole('button', { name })
      await button.click({ trial: true })
      const hit = await button.evaluate(element => {
        const box = element.getBoundingClientRect()
        return { height: box.height, receivesPointer: element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)) }
      })
      expect(hit.height).toBeGreaterThanOrEqual(44)
      expect(hit.receivesPointer).toBe(true)
    }
    expect(await sheet.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(false)
    await sheet.screenshot({ path: test.info().outputPath('detection-recovery-short-window.png') })
  }
})

test('native purchase tap opens the real Ledger form with unknown fields empty', async ({ page }) => {
  await openNative(page, true)
  const form = page.getByRole('dialog').filter({ has: page.getByText('Detected from Example bank') })
  await expect(form).toBeVisible()
  // The textbox, not the "Clear description" button that sits inside it once it holds text.
  await expect(form.getByRole('textbox', { name: /description/i })).toHaveValue('COFFEE HOUSE')
  await expect(form.getByRole('button', { name: 'Clear description' })).toBeVisible()
  await expect(form.getByLabel('Amount', { exact: false }).first()).toHaveValue('')
  const postingDate = form.getByRole('button', { name: /^Posting date \(required\)/ })
  await expect(postingDate).toBeVisible()
  await expect(postingDate).not.toHaveText('Select date')
  await expect(form.getByText('Date is taken from when the alert arrived. Change it if the payment happened on another day.')).toBeVisible()
  // No bucket is guessed for a detected purchase: none of the bucket pills starts selected.
  await expect(form.getByRole('radiogroup', { name: 'From bucket' }).getByRole('radio', { checked: true })).toHaveCount(0)
  await expect(form.getByText('The alert did not show a currency. Enter the amount in MYR.')).toBeVisible()
  const overflow = await form.evaluate(element => element.scrollWidth > element.clientWidth)
  expect(overflow).toBe(false)
  await page.screenshot({ path: test.info().outputPath('purchase-review.png'), fullPage: true })
  await form.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('button', { name: 'Review 1 detected transaction', exact: true }).click()
  await expect(page.getByText('COFFEE HOUSE', { exact: true })).toBeVisible()
})

test('permission setup is required and does not launch biometrics over Android settings', async ({ page }) => {
  await openNative(page, false, 'settings', false)
  const card = page.getByRole('region', { name: 'Transaction detection' })
  await expect(card.getByText('Not listening yet — allow notification access in Android settings.')).toBeVisible()
  await expect(card.getByRole('switch')).toBeChecked()
  await card.screenshot({ path: test.info().outputPath('purchase-detection-settings.png') })
  await card.getByRole('button', { name: 'Finish setup' }).click()
  await page.getByRole('button', { name: 'Grant notification access', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { authRequests: number }).authRequests)).toBe(1)
  await expect(page.getByRole('heading', { name: 'Unlock FinancialApp' })).not.toBeVisible()
  await page.evaluate(() => (window as unknown as { emitNativeState: (active: boolean) => void }).emitNativeState(true))
  await expect(page.getByRole('heading', { name: 'Unlock FinancialApp' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => (window as unknown as { authRequests: number }).authRequests)).toBe(2)
})

test('detected Stability spending offers next-cycle and extended repayment', async ({ page }) => {
  await openNative(page, true)
  const form = page.getByRole('dialog', { name: 'Review Detected Transaction' })
  const notice = form.getByRole('region', { name: 'Detected transaction details' })
  await expect(notice.getByRole('heading', { name: 'Detected from Example bank' })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('detected-notification-review.png') })
  const original = notice.getByText('Payment successful at COFFEE HOUSE')
  await expect(original).toBeHidden()
  await notice.getByText('Original notification', { exact: true }).click()
  await expect(original).toBeVisible()
  await notice.getByText('Original notification', { exact: true }).click()
  await form.getByRole('radiogroup', { name: 'From bucket' }).getByRole('radio', { name: 'Stability' }).click()
  await form.getByLabel('Amount', { exact: false }).first().fill('240.00')
  await form.getByRole('radio', { name: "I'll put this back" }).click()
  const term = form.getByRole('combobox', { name: 'Repayment term', exact: true })
  await expect(term).toContainText('3 cycles')
  const summary = form.getByTestId('stability-repayment-summary')
  await expect(summary).toContainText('80.00 per cycle')
  await expect(summary).toContainText('3 payments')
  await page.screenshot({ path: test.info().outputPath('stability-repayment-three-months.png') })
  await term.click()
  await page.getByRole('option', { name: '1 cycle', exact: true }).click()
  await expect(summary).toContainText('240.00 in one payment')
  await expect(summary).toContainText(/[A-Z][a-z]{2} \d{4} cycle/)
  await term.click()
  await expect(page.getByRole('option')).toHaveText(['1 cycle', '3 cycles', '6 cycles', '12 cycles', '24 cycles', 'Other'])
  await page.getByRole('option', { name: 'Other', exact: true }).click()
  const customTerm = form.getByRole('combobox', { name: 'Custom repayment term' })
  await expect(customTerm).toBeVisible()
  await customTerm.click()
  await page.getByRole('option', { name: '2 cycles', exact: true }).click()
  await expect(summary).toContainText('120.00 per cycle')
  await expect(summary).toContainText('2 payments')
  await form.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('button', { name: 'Review 1 detected transaction', exact: true }).click()
  await page.getByRole('dialog', { name: 'Detected transactions' }).getByRole('button', { name: 'Review COFFEE HOUSE', exact: true }).click()
  await expect(term).toContainText('Other')
  await expect(customTerm).toContainText('2 cycles')
  await term.click()
  await page.screenshot({ path: test.info().outputPath('stability-repayment-terms.png') })
  await page.getByRole('option', { name: '24 cycles' }).click()
  await expect(summary).toContainText('10.00 per cycle')
  await expect(summary).toContainText('24 payments')
  expect(await form.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(false)
  await page.screenshot({ path: test.info().outputPath('stability-repayment-review.png') })
  await form.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('button', { name: 'Review 1 detected transaction', exact: true }).click()
  await page.getByRole('dialog', { name: 'Detected transactions' }).getByRole('button', { name: 'Review COFFEE HOUSE', exact: true }).click()
  await expect(term).toContainText('24 cycles')
})

test('transfer notification opens as an outflow purchase draft', async ({ page }) => {
  await openNative(page, true, 'ledger', true, 'transfer')
  const form = page.getByRole('dialog').filter({ has: page.getByText('Detected from Example bank') })
  await expect(form).toBeVisible()
  await expect(form.getByRole('radio', { name: /Outflow/ })).toBeChecked()
  // No bucket is guessed for a detected purchase: none of the bucket pills starts selected.
  await expect(form.getByRole('radiogroup', { name: 'From bucket' }).getByRole('radio', { checked: true })).toHaveCount(0)
})

test('switching a detected notification to Transfer completes it and removes it from review', async ({ page }) => {
  await openNative(page, true, 'ledger', true, 'transfer')
  const form = page.getByRole('dialog').filter({ has: page.getByText('Detected from Example bank') })
  await expect(form).toBeVisible()

  await form.getByRole('radio', { name: /Transfer/ }).click()
  await expect(form.getByText('Detected from Example bank')).toBeVisible()
  await expect(form.getByRole('combobox', { name: 'Transfer source category' })).toHaveText('Choose a source category')
  await expect(form.getByRole('combobox', { name: 'Transfer target category' })).toHaveText('Choose a target category')

  await form.getByPlaceholder('0.00', { exact: true }).fill('48.00')
  await form.getByRole('combobox', { name: 'Transfer source category' }).click()
  await page.getByRole('option', { name: 'Essentials', exact: true }).click()
  await form.getByRole('combobox', { name: 'Transfer target category' }).click()
  await page.getByRole('option', { name: 'Rewards', exact: true }).click()
  await form.getByRole('combobox', { name: 'Source account' }).click()
  await page.getByRole('option', { name: 'Everyday bank', exact: true }).click()
  await form.getByRole('combobox', { name: 'Destination account' }).click()
  await page.getByRole('option', { name: 'Fun money', exact: true }).click()
  await form.getByRole('button', { name: 'Add Transaction', exact: true }).click()

  await expect(form).toBeHidden()
  await expect(page.getByText('All caught up')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Review 0 detected transactions', exact: true })).toBeVisible()
})

test('detected transaction can be discarded directly from the review form', async ({ page }) => {
  await openNative(page, true, 'ledger', true, 'outflow')
  const form = page.getByRole('dialog').filter({ has: page.getByText('Detected from Example bank') })
  await expect(form).toBeVisible()

  const discard = form.getByRole('button', { name: 'Discard', exact: true })
  await discard.click({ trial: true })
  await page.screenshot({ path: test.info().outputPath('review-detected-transaction-actions.png') })
  await discard.click()

  await expect(form).toBeHidden()
  await expect(page.getByText('All caught up')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Review 0 detected transactions', exact: true })).toBeVisible()
})

test('Android settings select notification source apps with usable controls', async ({ page }) => {
  await openNative(page, false, 'settings')
  await expect(page.getByRole('switch', { name: 'Detect transactions on this device' })).toBeChecked()
  await page.getByRole('button', { name: 'Manage detection' }).click()
  await expect(page.getByRole('button', { name: 'Battery settings', exact: true })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('detection-setup.png'), fullPage: true })
  await page.getByRole('button', { name: 'Change apps', exact: true }).click()
  const selection = page.getByRole('dialog', { name: 'Choose notification sources' })
  await expect(selection).toBeVisible()
  await expect(selection.getByRole('switch', { name: 'Example bank' })).toBeChecked()
  await page.screenshot({ path: test.info().outputPath('source-selection.png'), fullPage: true })
  await selection.getByRole('switch', { name: 'Example wallet' }).click()
  await selection.getByRole('button', { name: 'Save selection' }).click()
  await expect(selection).toBeHidden()
  await expect(page.getByText('2 apps selected')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false)
})
