import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  platform: 'android' as 'android' | 'ios',
  createChannel: vi.fn(),
  register: vi.fn(),
  addListener: vi.fn(),
  getToken: vi.fn(),
  refreshToken: vi.fn(),
  isConfigured: vi.fn(),
  areNotificationsEnabled: vi.fn(),
  listChannels: vi.fn(),
  deleteChannel: vi.fn(),
  checkPermissions: vi.fn(),
  requestPermissions: vi.fn(),
}))

vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => mocks.platform },
  registerPlugin: () => ({ isConfigured: mocks.isConfigured, areNotificationsEnabled: mocks.areNotificationsEnabled }),
}))
vi.mock('@capacitor/push-notifications', () => ({
  PushNotifications: {
    createChannel: mocks.createChannel,
    register: mocks.register,
    addListener: mocks.addListener,
    listChannels: mocks.listChannels,
    deleteChannel: mocks.deleteChannel,
    checkPermissions: mocks.checkPermissions,
    requestPermissions: mocks.requestPermissions,
  },
}))
vi.mock('@capacitor-community/fcm', () => ({
  FCM: { getToken: mocks.getToken, refreshToken: mocks.refreshToken },
}))

import {
  checkNativePushPermission,
  getNativeFcmToken,
  LEGACY_PUSH_CHANNEL_ID,
  listenForNativePushActions,
  NATIVE_PUSH_CHANNELS,
  readBlockedNativeKinds,
  requestNativePushPermission,
} from './nativeMessaging'

const BILLS = NATIVE_PUSH_CHANNELS.billReminders.id
const SPENDING = NATIVE_PUSH_CHANNELS.categoryAlerts.id

describe('native FCM adapter', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.platform = 'android'
    mocks.createChannel.mockResolvedValue(undefined)
    mocks.register.mockResolvedValue(undefined)
    mocks.getToken.mockResolvedValue({ token: 'fcm-token' })
    mocks.refreshToken.mockResolvedValue({ token: 'rotated-token' })
    mocks.isConfigured.mockResolvedValue({ configured: true })
    mocks.addListener.mockResolvedValue({ remove: vi.fn() })
    mocks.areNotificationsEnabled.mockResolvedValue({ enabled: true })
    mocks.listChannels.mockResolvedValue({ channels: [] })
    mocks.checkPermissions.mockResolvedValue({ receive: 'granted' })
    mocks.requestPermissions.mockResolvedValue({ receive: 'granted' })
  })

  it('creates one Android category per kind and returns the FCM token', async () => {
    await expect(getNativeFcmToken()).resolves.toBe('fcm-token')

    expect(mocks.createChannel.mock.calls.map(([channel]) => channel)).toEqual([
      expect.objectContaining({ id: BILLS, name: 'Bill reminders', importance: 4, visibility: 1 }),
      expect.objectContaining({ id: SPENDING, name: 'Spending alerts', importance: 4, visibility: 1 }),
    ])
    // A named sound is looked up among the app's own files, and there are none: the category would
    // be created silent. Unnamed, Android plays the phone's notification sound.
    for (const [channel] of mocks.createChannel.mock.calls) expect(channel).not.toHaveProperty('sound')
    expect(mocks.register).toHaveBeenCalledOnce()
    expect(mocks.getToken).toHaveBeenCalledOnce()
  })

  it('does not call the crashing Firebase plugin when Android has no Firebase app', async () => {
    mocks.isConfigured.mockResolvedValue({ configured: false })

    await expect(getNativeFcmToken()).rejects.toMatchObject({ reason: 'notConfigured' })
    expect(mocks.register).not.toHaveBeenCalled()
    expect(mocks.getToken).not.toHaveBeenCalled()
  })

  it('uses FCM refresh for token renewal instead of returning the cached registration', async () => {
    await expect(getNativeFcmToken(true)).resolves.toBe('rotated-token')

    expect(mocks.refreshToken).toHaveBeenCalledOnce()
    expect(mocks.getToken).not.toHaveBeenCalled()
  })

  it('forwards native notification tap data to the gated router', async () => {
    const tap = vi.fn()
    mocks.addListener.mockImplementation(async (event: string, callback: (value: unknown) => void) => {
      if (event === 'pushNotificationActionPerformed') callback({ notification: { data: { kind: 'category-limit' } } })
      return { remove: vi.fn() }
    })

    const remove = await listenForNativePushActions(tap)

    expect(tap).toHaveBeenCalledWith({ kind: 'category-limit' })
    remove()
  })

  it('keeps how loud the shared category was, and never recreates what exists', async () => {
    mocks.listChannels.mockResolvedValue({ channels: [
      { id: LEGACY_PUSH_CHANNEL_ID, name: 'FinancialApp alerts', importance: 2 },
      { id: BILLS, name: 'Bill reminders', importance: 4 },
    ] })

    await getNativeFcmToken()

    expect(mocks.createChannel).toHaveBeenCalledTimes(1)
    expect(mocks.createChannel).toHaveBeenCalledWith(expect.objectContaining({ id: SPENDING, importance: 2 }))
  })

  it('still registers on Android 7, which has no categories', async () => {
    mocks.listChannels.mockRejectedValue(new Error('not available'))
    mocks.createChannel.mockRejectedValue(new Error('not available'))

    await expect(getNativeFcmToken()).resolves.toBe('fcm-token')
    await expect(readBlockedNativeKinds()).resolves.toEqual([])
  })

  it('says which kinds are silenced in Android settings', async () => {
    mocks.listChannels.mockResolvedValue({ channels: [
      { id: BILLS, name: 'Bill reminders', importance: 4 },
      { id: SPENDING, name: 'Spending alerts', importance: 0 },
    ] })
    await expect(readBlockedNativeKinds()).resolves.toEqual(['categoryAlerts'])

    mocks.listChannels.mockResolvedValue({ channels: [{ id: LEGACY_PUSH_CHANNEL_ID, name: 'FinancialApp alerts', importance: 0 }] })
    await expect(readBlockedNativeKinds()).resolves.toEqual(['billReminders', 'categoryAlerts'])

    mocks.platform = 'ios'
    await expect(readBlockedNativeKinds()).resolves.toEqual([])
  })

  it('reads the app switch where Android has no permission to report', async () => {
    mocks.areNotificationsEnabled.mockResolvedValue({ enabled: false })
    await expect(checkNativePushPermission()).resolves.toBe('denied')
    await expect(requestNativePushPermission()).resolves.toBe('denied')

    mocks.checkPermissions.mockResolvedValue({ receive: 'prompt' })
    await expect(checkNativePushPermission()).resolves.toBe('prompt')
  })
})
