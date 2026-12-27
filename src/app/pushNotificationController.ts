import type { Dispatch, SetStateAction } from 'react'
import * as api from '../lib/api'
import { getErrorMessage } from '../lib/errors'
import * as push from '../lib/push'
import { buildPushNotificationData, type PushNotificationData } from '../lib/push/notificationTag'
import type { PushChannel, PushStatus } from '../types'

export interface PushReconcileCallbacks {
  isCancelled: () => boolean
  setSupported: (supported: boolean) => void
  setGuidance: Dispatch<SetStateAction<string | null>>
  setStatus: (status: PushStatus) => void
  enrolmentChanged: () => void
}

export interface PushChannelResult {
  success: boolean
  status: PushStatus
  guidance: string | null
  enrolmentChanged: boolean
}

export function getPushDevice(): { supported: boolean; deviceId: string | null; guidance: string | null } {
  const failure = push.pushSupportFailure()
  return {
    supported: failure === null,
    deviceId: failure === null ? push.getOrCreateDeviceId() : null,
    guidance: failure === null ? null : push.pushFailureGuidance(failure),
  }
}

export function fetchPushStatus(deviceId: string): Promise<PushStatus> {
  return api.fetchPushStatus(deviceId)
}

async function notificationPermission(platform: ReturnType<typeof push.getPushPlatform>) {
  return platform === 'web'
    ? Notification.permission
    : push.checkNativePushPermission()
}

async function requestNotificationPermission(platform: ReturnType<typeof push.getPushPlatform>) {
  return platform === 'web'
    ? Notification.requestPermission()
    : push.requestNativePushPermission()
}

async function getRegistrationToken(
  platform: ReturnType<typeof push.getPushPlatform>,
  renew: boolean,
): Promise<string | null> {
  if (platform !== 'web') return push.getNativeFcmToken(renew)
  const registration = await navigator.serviceWorker.ready
  return renew ? push.renewFcmToken(registration) : push.getFcmToken(registration)
}

export async function reconcilePush(
  account: string | null | undefined,
  callbacks: PushReconcileCallbacks,
): Promise<string | null> {
  const device = getPushDevice()
  callbacks.setSupported(device.supported)
  if (!device.supported || !device.deviceId) {
    callbacks.setGuidance(device.guidance)
    return null
  }

  const deviceId = device.deviceId
  const platform = push.getPushPlatform()
  const next = await fetchPushStatus(deviceId)
  if (callbacks.isCancelled()) return deviceId
  callbacks.setStatus(next)
  const granted = await notificationPermission(platform) === 'granted'
  if (callbacks.isCancelled()) return deviceId
  // The person has been to Android settings and turned notifications back on.
  if (granted) callbacks.setGuidance(current => push.isAndroidSettingsGuidance(current) ? null : current)
  const intent = push.readPushChannelIntent(account)
  if (next.deviceRegistered) {
    push.writePushChannelIntent(account, {
      billReminders: next.billRemindersEnabled,
      categoryAlerts: next.categoryAlertsEnabled,
    })
  } else if (!push.hasPushChannelIntent(intent)) {
    return deviceId
  }

  if (!granted) {
    if (!next.deviceRegistered) {
      push.writePushChannelIntent(account, { billReminders: false, categoryAlerts: false })
      if (!callbacks.isCancelled()) callbacks.setGuidance(push.pushRevokedGuidance(platform))
      return deviceId
    }
    try {
      await api.deletePushSubscription(deviceId)
      push.writePushChannelIntent(account, { billReminders: false, categoryAlerts: false })
      if (callbacks.isCancelled()) return deviceId
      callbacks.setStatus(await fetchPushStatus(deviceId))
      callbacks.enrolmentChanged()
    } catch (error) {
      console.warn('Could not release this device after notification permission was revoked.', error)
    }
    if (!callbacks.isCancelled()) callbacks.setGuidance(push.pushRevokedGuidance(platform))
    return deviceId
  }

  try {
    const token = await getRegistrationToken(platform, next.tokenRenewalRequired)
    if (!token) return deviceId
    const channels = next.deviceRegistered
      ? undefined
      : { billReminders: intent.billReminders, categoryAlerts: intent.categoryAlerts }
    await api.upsertPushSubscription(deviceId, token, channels, platform)
    let current = next
    if (!next.deviceRegistered && !callbacks.isCancelled()) {
      current = await fetchPushStatus(deviceId)
      callbacks.setStatus(current)
      callbacks.enrolmentChanged()
    }
    if (platform === 'android') {
      await push.retireLegacyNativeChannel()
      const silenced = (await push.readBlockedNativeKinds()).filter(kind =>
        kind === 'billReminders' ? current.billRemindersEnabled : current.categoryAlertsEnabled)
      if (silenced.length > 0 && !callbacks.isCancelled()) callbacks.setGuidance(push.androidKindsBlockedGuidance(silenced))
    }
  } catch (error) {
    console.warn('Could not refresh this device push token.', error)
    // A silent failure here leaves an enrolled device whose switch says "on" while its
    // registration is dead. Standing blocks are reported so the state on screen is honest;
    // a dropped connection or a one-off is not, because it is neither actionable nor durable.
    if (next.deviceRegistered && !callbacks.isCancelled() && isStandingPushBlock(error)) {
      callbacks.setGuidance(push.pushErrorGuidance(error))
    }
  }
  return deviceId
}

const STANDING_PUSH_BLOCKS: ReadonlySet<push.PushFailureReason> = new Set([
  'pushServiceBlocked',
  'storageBlocked',
  'permissionBlocked',
  'unsupported',
])

function isStandingPushBlock(error: unknown): boolean {
  return STANDING_PUSH_BLOCKS.has(push.classifyPushTokenError(error))
}

export type ForegroundPushHandler = (message: string, title: string, target: PushNotificationData | null) => void

/**
 * What a push does while the app is on screen. A browser shows nothing for the page being looked
 * at, so the app says it itself. A phone puts it in the notification shade like any other, where
 * it stays until dealt with, and a second copy inside the app would only repeat it.
 */
export async function startForegroundPush(onNotification: ForegroundPushHandler): Promise<() => void> {
  if (push.getPushPlatform() !== 'web') return () => undefined
  const unsubscribe = await push.onForegroundMessage(payload => {
    const title = payload.data?.title || payload.notification?.title || 'FinancialApp notification'
    const message = payload.data?.body || payload.notification?.body || 'Open the app to review this update.'
    onNotification(message, title, buildPushNotificationData(payload.data))
  })
  const release = push.claimForegroundPushes()
  return () => { release(); unsubscribe() }
}

export async function setPushChannel(
  account: string | null | undefined,
  deviceId: string,
  currentStatus: PushStatus,
  channel: PushChannel,
  enabled: boolean,
  setOptimisticStatus: (status: PushStatus) => void,
): Promise<PushChannelResult> {
  const rememberIntent = (value: boolean) => {
    push.writePushChannelIntent(account, push.withChannel(push.readPushChannelIntent(account), channel, value))
  }

  try {
    if (!enabled) {
      const billRemindersEnabled = channel !== 'billReminders' && currentStatus.billRemindersEnabled
      const categoryAlertsEnabled = channel !== 'categoryAlerts' && currentStatus.categoryAlertsEnabled
      const nextStatus = {
        ...currentStatus,
        enabled: billRemindersEnabled || categoryAlertsEnabled,
        billRemindersEnabled,
        categoryAlertsEnabled,
      }
      setOptimisticStatus(nextStatus)
      await api.disablePushChannel(deviceId, channel)
      rememberIntent(false)
      const status = await fetchPushStatus(deviceId).catch(() => nextStatus)
      return { success: true, status, guidance: null, enrolmentChanged: true }
    }

    const platform = push.getPushPlatform()
    if (platform === 'android') await push.assertNativePushConfigured()
    const permission = await requestNotificationPermission(platform)
    if (permission !== 'granted') {
      return {
        success: false,
        status: currentStatus,
        guidance: push.pushDeniedGuidance(platform, permission !== 'denied'),
        enrolmentChanged: false,
      }
    }
    if ((await push.readBlockedNativeKinds()).includes(channel)) {
      return {
        success: false,
        status: currentStatus,
        guidance: push.androidKindsBlockedGuidance([channel]),
        enrolmentChanged: false,
      }
    }
    const token = await getRegistrationToken(platform, currentStatus.tokenRenewalRequired)
    // Null here means only one thing: this deployment ships no push configuration.
    if (!token) {
      return {
        success: false,
        status: currentStatus,
        guidance: push.PUSH_NOT_CONFIGURED_GUIDANCE,
        enrolmentChanged: false,
      }
    }

    const nextStatus = {
      ...currentStatus,
      enabled: true,
      deviceRegistered: true,
      billRemindersEnabled: channel === 'billReminders' ? true : currentStatus.billRemindersEnabled,
      categoryAlertsEnabled: channel === 'categoryAlerts' ? true : currentStatus.categoryAlertsEnabled,
    }
    setOptimisticStatus(nextStatus)
    await api.upsertPushSubscription(deviceId, token, { [channel]: true }, platform)
    rememberIntent(true)
    const status = await fetchPushStatus(deviceId).catch(() => nextStatus)
    return { success: true, status, guidance: null, enrolmentChanged: true }
  } catch (error) {
    rememberIntent(channel === 'billReminders'
      ? currentStatus.billRemindersEnabled
      : currentStatus.categoryAlertsEnabled)
    // Anything the classifier can name has a remedy attached, and that beats the raw DOMException
    // text ("Registration failed - push service error") getErrorMessage would otherwise put in
    // front of the user. Everything it cannot name is a server refusal, which speaks for itself.
    const reason = push.classifyPushTokenError(error)
    const guidance = reason === 'unknown'
      ? getErrorMessage(error, enabled
        ? push.pushErrorGuidance(error)
        : 'These notifications could not be turned off. Please try again.')
      : push.pushErrorGuidance(error)
    return { success: false, status: currentStatus, guidance, enrolmentChanged: false }
  }
}
