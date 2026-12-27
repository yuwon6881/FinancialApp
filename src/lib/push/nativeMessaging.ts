import { Capacitor, registerPlugin, type PermissionState } from '@capacitor/core'
import type { Channel } from '@capacitor/push-notifications'
import type { PushChannel } from '../../types'
import { PushTokenError } from './failure'

/**
 * Android's own notification categories, one per kind, so sound, pop-ups and the lock screen can
 * be set separately for bills and for spending. The ids are shared with the API's sender.
 *
 * Android cannot change an existing channel's lock-screen visibility, so the ids are versioned.
 */
export const NATIVE_PUSH_CHANNELS: Record<PushChannel, { id: string; name: string; description: string }> = {
  billReminders: {
    id: 'financialapp-bills-v1',
    name: 'Bill reminders',
    description: 'Before each bill is due',
  },
  categoryAlerts: {
    id: 'financialapp-spending-v1',
    name: 'Spending alerts',
    description: 'When a category nears or reaches its planned amount',
  },
}
/** The single category both kinds shared before. */
export const LEGACY_PUSH_CHANNEL_ID = 'financialapp-alerts-v2'
const KINDS = Object.keys(NATIVE_PUSH_CHANNELS) as PushChannel[]
const IMPORTANCE_HIGH = 4

let nativeRegistrationRequested = false

const NativePushConfiguration = registerPlugin<{
  isConfigured(): Promise<{ configured: boolean }>
  areNotificationsEnabled(): Promise<{ enabled: boolean }>
}>('NativePushConfiguration')

/** Null on Android 7, which has no notification categories and refuses every call about them. */
async function listNativeChannels(): Promise<Map<string, Channel> | null> {
  const { PushNotifications } = await import('@capacitor/push-notifications')
  const listed = await PushNotifications.listChannels().catch(() => null)
  return listed && new Map(listed.channels.map(channel => [channel.id, channel]))
}

/** Kinds silenced in Android settings. Before the categories were split, the shared one decides. */
export async function readBlockedNativeKinds(): Promise<PushChannel[]> {
  if (Capacitor.getPlatform() !== 'android') return []
  const channels = await listNativeChannels()
  return KINDS.filter(kind => {
    const channel = channels?.get(NATIVE_PUSH_CHANNELS[kind].id) ?? channels?.get(LEGACY_PUSH_CHANNEL_ID)
    // 0 is Android's "none". The plugin's type leaves it out because an app can't usefully ask for it.
    return (channel?.importance as number | undefined) === 0
  })
}

async function createNativeChannels(): Promise<void> {
  const { PushNotifications } = await import('@capacitor/push-notifications')
  const existing = await listNativeChannels()
  if (!existing) return
  // How loud the shared category was made is a choice worth keeping, silenced included.
  const importance = existing.get(LEGACY_PUSH_CHANNEL_ID)?.importance ?? IMPORTANCE_HIGH
  for (const kind of KINDS) {
    if (existing.has(NATIVE_PUSH_CHANNELS[kind].id)) continue
    await PushNotifications.createChannel({
      ...NATIVE_PUSH_CHANNELS[kind],
      importance,
      visibility: 1,
      // No `sound`: naming one means a file bundled with the app, and "default" is not a file, which
      // left the shared category silent. Leaving it out plays the phone's own notification sound.
      vibration: true,
    })
  }
}

/** Once the server sends to the two categories, the shared one would only be a dead entry. */
export async function retireLegacyNativeChannel(): Promise<void> {
  if (Capacitor.getPlatform() !== 'android') return
  const { PushNotifications } = await import('@capacitor/push-notifications')
  await PushNotifications.deleteChannel({ id: LEGACY_PUSH_CHANNEL_ID }).catch(() => undefined)
}

export async function assertNativePushConfigured(): Promise<void> {
  if (Capacitor.getPlatform() !== 'android') return
  const { configured } = await NativePushConfiguration.isConfigured()
  if (!configured) {
    throw new PushTokenError('notConfigured', 'Firebase Android configuration is missing from this app build.')
  }
}

/**
 * Android 12 and older have no permission to ask for, so the plugin always answers `granted`
 * there, even with the app's notifications switched off in system settings.
 */
async function withAndroidSwitch(receive: PermissionState): Promise<PermissionState> {
  if (receive !== 'granted' || Capacitor.getPlatform() !== 'android') return receive
  return (await NativePushConfiguration.areNotificationsEnabled()).enabled ? 'granted' : 'denied'
}

export async function checkNativePushPermission(): Promise<PermissionState> {
  const { PushNotifications } = await import('@capacitor/push-notifications')
  return withAndroidSwitch((await PushNotifications.checkPermissions()).receive)
}

export async function requestNativePushPermission(): Promise<PermissionState> {
  const { PushNotifications } = await import('@capacitor/push-notifications')
  return withAndroidSwitch((await PushNotifications.requestPermissions()).receive)
}

export async function getNativeFcmToken(renew = false): Promise<string> {
  await assertNativePushConfigured()
  const [{ PushNotifications }, { FCM }] = await Promise.all([
    import('@capacitor/push-notifications'),
    import('@capacitor-community/fcm'),
  ])

  if (Capacitor.getPlatform() === 'android') await createNativeChannels()

  if (!nativeRegistrationRequested) {
    await PushNotifications.register()
    nativeRegistrationRequested = true
  }
  const result = renew ? await FCM.refreshToken() : await FCM.getToken()
  if (!result.token) throw new Error('Firebase did not return a registration token.')
  return result.token
}

export async function listenForNativePushActions(
  onAction: (data: unknown) => void,
): Promise<() => void> {
  const { PushNotifications } = await import('@capacitor/push-notifications')
  const listener = await PushNotifications.addListener('pushNotificationActionPerformed', action => {
    onAction(action.notification.data)
  })
  return () => { void listener.remove() }
}
