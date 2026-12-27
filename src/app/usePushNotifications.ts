import { useCallback, useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import type { PushChannel, PushStatus } from '../types'
import type { ForegroundPushHandler } from './pushNotificationController'

export type PushBusyAction = PushChannel | null

export interface UsePushNotificationsResult {
  supported: boolean
  loading: boolean
  busy: boolean
  busyAction: PushBusyAction
  billRemindersEnabled: boolean
  categoryAlertsEnabled: boolean
  otherDevicesBillReminders: boolean
  otherDevicesCategoryAlerts: boolean
  enrolmentRevision: number
  guidance: string | null
  /** This device's own choices could not be read, so the switches have nothing true to show. */
  statusUnavailable: boolean
  setChannelEnabled: (channel: PushChannel, enabled: boolean) => Promise<boolean>
  refresh: () => Promise<PushStatus | null>
}

const EMPTY_STATUS: PushStatus = {
  enabled: false,
  deviceRegistered: false,
  tokenRenewalRequired: false,
  billRemindersEnabled: false,
  categoryAlertsEnabled: false,
  otherDevicesBillReminders: false,
  otherDevicesCategoryAlerts: false,
}

let controllerPromise: Promise<typeof import('./pushNotificationController')> | null = null
function loadController() {
  controllerPromise ??= import('./pushNotificationController')
  return controllerPromise
}

export function usePushNotifications(
  active = true,
  onForegroundNotification?: ForegroundPushHandler,
  account?: string | null,
  urgent = false,
): UsePushNotificationsResult {
  const [supported, setSupported] = useState(true)
  const [deviceId, setDeviceId] = useState<string | null>(null)
  const [status, setStatusState] = useState<PushStatus | null>(null)
  const [statusUnavailable, setStatusUnavailable] = useState(false)
  // Two switches flipped one after the other have to build on each other, and a render may not
  // have happened in between.
  const statusRef = useRef<PushStatus | null>(null)
  const setStatus = useCallback((next: PushStatus | null) => {
    statusRef.current = next
    setStatusState(next)
    setStatusUnavailable(false)
  }, [])
  const [loading, setLoading] = useState(true)
  const [busyAction, setBusyAction] = useState<PushBusyAction>(null)
  const [guidance, setGuidance] = useState<string | null>(null)
  const [enrolmentRevision, setEnrolmentRevision] = useState(0)
  const markEnrolmentChanged = useCallback(() => setEnrolmentRevision(current => current + 1), [])

  const refresh = useCallback(async () => {
    if (!active) {
      setLoading(false)
      return null
    }
    if (statusRef.current === null) setLoading(true)
    const controller = await loadController()
    const device = controller.getPushDevice()
    setSupported(device.supported)
    setGuidance(device.guidance)
    if (!device.deviceId) {
      setLoading(false)
      return null
    }
    setDeviceId(device.deviceId)
    try {
      const next = await controller.fetchPushStatus(device.deviceId)
      setStatus(next)
      return next
    } catch (error) {
      console.warn('Could not fetch push notification status.', error)
      setStatusUnavailable(statusRef.current === null)
      return null
    } finally {
      setLoading(false)
    }
  }, [active, setStatus])

  useEffect(() => {
    if (!active) {
      setStatus(null)
      setLoading(false)
      return
    }
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let removeNativeResume: (() => void) | undefined
    setLoading(true)
    const run = () => void loadController()
      .then(controller => controller.reconcilePush(account, {
        isCancelled: () => cancelled,
        setSupported,
        setGuidance,
        setStatus: next => {
          setStatus(next)
          setLoading(false)
        },
        enrolmentChanged: markEnrolmentChanged,
      }))
      .then(id => { if (!cancelled) setDeviceId(id) })
      .catch(error => {
        console.warn('Could not reconcile push notification status.', error)
        if (!cancelled) setStatusUnavailable(statusRef.current === null)
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    if (urgent) run()
    else timer = setTimeout(run, 0)
    if (Capacitor.isNativePlatform()) {
      void import('@capacitor/app').then(({ App }) => App.addListener('appStateChange', ({ isActive }) => {
        if (isActive && !cancelled) run()
      })).then(handle => {
        if (cancelled) void handle.remove()
        else removeNativeResume = () => { void handle.remove() }
      }).catch(error => console.warn('Could not refresh native push registration on resume.', error))
    }
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      removeNativeResume?.()
    }
  }, [active, account, markEnrolmentChanged, setStatus, urgent])

  const foregroundHandler = useRef(onForegroundNotification)
  useEffect(() => { foregroundHandler.current = onForegroundNotification }, [onForegroundNotification])
  const showsForeground = onForegroundNotification !== undefined
  useEffect(() => {
    if (!active || !showsForeground || !status?.deviceRegistered
      || (!Capacitor.isNativePlatform() && Notification.permission !== 'granted')) return
    let disposed = false
    let unsubscribe: (() => void) | undefined
    void loadController().then(controller => controller.startForegroundPush(
      (message, title, target) => foregroundHandler.current?.(message, title, target)))
      .then(cleanup => {
        if (disposed) cleanup()
        else unsubscribe = cleanup
      })
      .catch(error => console.warn('Could not start foreground push handling.', error))
    return () => {
      disposed = true
      unsubscribe?.()
    }
  }, [active, showsForeground, status?.deviceRegistered])

  const setChannelEnabled = useCallback(async (channel: PushChannel, enabled: boolean) => {
    const controller = await loadController()
    const device = deviceId ? { supported: true, deviceId, guidance: null } : controller.getPushDevice()
    if (!device.supported || !device.deviceId) {
      setGuidance(device.guidance)
      return false
    }
    if (!deviceId) setDeviceId(device.deviceId)
    const previous = statusRef.current ?? EMPTY_STATUS
    setBusyAction(channel)
    setGuidance(null)
    try {
      const result = await controller.setPushChannel(
        account,
        device.deviceId,
        previous,
        channel,
        enabled,
        setStatus,
      )
      setStatus(result.status)
      setGuidance(result.guidance)
      if (result.enrolmentChanged) markEnrolmentChanged()
      return result.success
    } finally {
      setBusyAction(null)
    }
  }, [account, deviceId, markEnrolmentChanged, setStatus])

  return {
    supported,
    loading,
    busy: busyAction !== null,
    busyAction,
    billRemindersEnabled: !!status?.billRemindersEnabled,
    categoryAlertsEnabled: !!status?.categoryAlertsEnabled,
    otherDevicesBillReminders: !!status?.otherDevicesBillReminders,
    otherDevicesCategoryAlerts: !!status?.otherDevicesCategoryAlerts,
    enrolmentRevision,
    guidance,
    statusUnavailable,
    setChannelEnabled,
    refresh,
  }
}
