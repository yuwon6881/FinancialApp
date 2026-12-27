import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PushStatus } from '../types'
import * as api from '../lib/api'
import { PUSH_DENIED_ANDROID_GUIDANCE, androidKindsBlockedGuidance, isAndroidSettingsGuidance } from '../lib/push/messages'

const native = vi.hoisted(() => ({
  permission: 'granted',
  blocked: [] as string[],
  retire: vi.fn(async () => undefined),
  foreground: vi.fn(),
}))
vi.mock('../lib/push/support', () => ({
  isPushSupported: () => true,
  pushSupportFailure: () => null,
  getPushPlatform: () => 'android',
}))
vi.mock('../lib/push/firebaseMessaging', () => ({ onForegroundMessage: native.foreground }))
vi.mock('../lib/push/nativeMessaging', () => ({
  assertNativePushConfigured: async () => undefined,
  checkNativePushPermission: async () => native.permission,
  requestNativePushPermission: async () => native.permission,
  getNativeFcmToken: async () => 'token',
  readBlockedNativeKinds: async () => native.blocked,
  retireLegacyNativeChannel: native.retire,
}))

import { reconcilePush, setPushChannel, startForegroundPush } from './pushNotificationController'

const registered: PushStatus = {
  enabled: true, deviceRegistered: true, tokenRenewalRequired: false,
  billRemindersEnabled: true, categoryAlertsEnabled: true,
  otherDevicesBillReminders: false, otherDevicesCategoryAlerts: false,
}

/** Runs a reconcile and returns the guidance left on screen, starting from `shown`. */
const reconcile = async (shown: string | null = null) => {
  let guidance = shown
  await reconcilePush('someone', {
    isCancelled: () => false, setSupported: vi.fn(), setStatus: vi.fn(), enrolmentChanged: vi.fn(),
    setGuidance: next => { guidance = typeof next === 'function' ? next(guidance) : next },
  })
  return guidance
}

describe('notifications in the Android app', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    native.permission = 'granted'
    native.blocked = []
    vi.spyOn(api, 'fetchPushStatus').mockResolvedValue(registered)
    vi.spyOn(api, 'upsertPushSubscription').mockResolvedValue(undefined)
    vi.spyOn(api, 'deletePushSubscription').mockResolvedValue(undefined)
  })

  it('leaves a push that arrives on screen to the notification shade, with no second copy in the app', async () => {
    const onNotification = vi.fn()
    ;(await startForegroundPush(onNotification))()
    expect(native.foreground).not.toHaveBeenCalled()
  })

  it('points at Android settings, not a browser, when notifications are off', async () => {
    native.permission = 'denied'
    const result = await setPushChannel('someone', 'device', registered, 'billReminders', true, vi.fn())
    expect(result).toMatchObject({ success: false, guidance: PUSH_DENIED_ANDROID_GUIDANCE })
    expect(isAndroidSettingsGuidance(result.guidance)).toBe(true)

    const revoked = await reconcile()
    expect(revoked).toContain('Android settings')
    expect(revoked).not.toContain('browser')
    expect(api.deletePushSubscription).toHaveBeenCalledWith(expect.any(String))
  })

  it('does not claim a kind is on while Android silences it', async () => {
    native.blocked = ['categoryAlerts']
    const result = await setPushChannel('someone', 'device', registered, 'categoryAlerts', true, vi.fn())
    expect(result).toMatchObject({ success: false, guidance: androidKindsBlockedGuidance(['categoryAlerts']) })
    expect(api.upsertPushSubscription).not.toHaveBeenCalled()

    // Already on here and silenced later: the switch is the person's, so it stays, with a reason.
    await expect(reconcile()).resolves.toBe(androidKindsBlockedGuidance(['categoryAlerts']))
    expect(api.deletePushSubscription).not.toHaveBeenCalled()
  })

  it('drops the shared category only once the server knows about the new ones, and clears settled advice', async () => {
    await expect(reconcile(PUSH_DENIED_ANDROID_GUIDANCE)).resolves.toBeNull()
    expect(native.retire).toHaveBeenCalledTimes(1)

    vi.mocked(api.upsertPushSubscription).mockRejectedValue(new Error('offline'))
    await reconcile()
    expect(native.retire).toHaveBeenCalledTimes(1)
  })
})
