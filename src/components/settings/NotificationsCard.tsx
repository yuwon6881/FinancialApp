import React from 'react'
import { Capacitor } from '@capacitor/core'
import { AlertCircle, BellRing, ChevronRight, Gauge } from 'lucide-react'
import { canOpenSystemSettings, openNotificationSystemSettings } from '../../lib/native/devicePermissions'
import {
  BILL_REMINDER_PUSH_DESCRIPTION,
  BILL_REMINDER_PUSH_TITLE,
  CATEGORY_LIMIT_PUSH_DESCRIPTION,
  CATEGORY_LIMIT_PUSH_TITLE,
  isAndroidSettingsGuidance,
  otherDevicesHaveItOn,
  PUSH_STATUS_UNAVAILABLE,
} from '../../lib/push/messages'
import type { PushChannel } from '../../types'
import { Button } from '../ui/Button'
import { InfoHint } from '../ui/InfoHint'
import { ToggleButton } from '../ui/ToggleButton'
import { PushDevicesList } from './PushDevicesList'
import { SettingsCard, SettingsRow } from './SettingsRow'

export interface NotificationsCardProps {
  pushSupported: boolean
  pushLoading: boolean
  /** Which of the two switches is mid-flight, or null. They must not share one busy flag. */
  pushBusyChannel: PushChannel | null
  pushGuidance?: string | null
  /** This installation's own state could not be read, so neither switch has an answer to show. */
  statusUnavailable?: boolean
  onRetryStatus?: () => void
  /** This installation's own state, per kind. Never an account-wide flag. */
  billRemindersEnabled: boolean
  categoryAlertsEnabled: boolean
  /** Whether some other device has that kind on. Rendered as a sentence, never as a switch. */
  otherDevicesBillReminders: boolean
  otherDevicesCategoryAlerts: boolean
  onToggleChannel: (channel: PushChannel, checked: boolean) => void
  /**
   * Rises once per **server-confirmed** enrolment change, and is the only thing the roster re-reads
   * on. Deriving it from the switch booleans read the roster while the write was still in flight.
   */
  enrolmentRevision: number
  /** Revoking a device in the roster changes the account-wide "on another device" flags. */
  onPushDevicesChanged?: () => void
  /** False when no category has a spending guide to alert on yet. */
  hasSpendingGuides: boolean
  onNavigateToCategoryLimits?: () => void
}

export const NotificationsCard: React.FC<NotificationsCardProps> = (props) => {
  const anyBusy = props.pushBusyChannel !== null || props.pushLoading
  const deviceUnavailable = !props.pushSupported || props.statusUnavailable
  const isPhoneApp = Capacitor.isNativePlatform()
  const attention = props.statusUnavailable && props.pushSupported ? PUSH_STATUS_UNAVAILABLE : props.pushGuidance

  return (
    <SettingsCard headingId="settings-notifications-heading" title="Notifications">
      <div className="space-y-2">
        {/* The two kinds are independent settings on equal footing. Turning either on is what asks
            the browser or native app for notification permission. */}
        <SettingsRow
          icon={<BellRing className="size-4" />}
          title={BILL_REMINDER_PUSH_TITLE}
          description={BILL_REMINDER_PUSH_DESCRIPTION}
          hint={
            <InfoHint
              label="How notifications are turned on"
              text={isPhoneApp
                ? 'Each phone and browser is set up separately, even on the same account. Your phone asks for permission the first time, and shows notifications whether or not the app is open.'
                : 'Each browser and phone is set up separately, even on the same account. Your browser asks for permission the first time. On a computer, it has to be running to receive them.'}
            />
          }
          control={
            <ToggleButton
              active={props.billRemindersEnabled}
              onClick={() => props.onToggleChannel('billReminders', !props.billRemindersEnabled)}
              label={BILL_REMINDER_PUSH_TITLE}
              disabled={anyBusy || deviceUnavailable}
              mutationStatus={{ isSyncing: props.pushBusyChannel === 'billReminders' }}
              mutationEntityLabel="bill reminders"
            />
          }
        />

        <OtherDevicesNote
          show={!props.billRemindersEnabled && props.otherDevicesBillReminders}
          kind="Bill reminders"
        />

        <SettingsRow
          icon={<Gauge className="size-4" />}
          title={CATEGORY_LIMIT_PUSH_TITLE}
          description={CATEGORY_LIMIT_PUSH_DESCRIPTION}
          control={
            <ToggleButton
              active={props.categoryAlertsEnabled}
              onClick={() => props.onToggleChannel('categoryAlerts', !props.categoryAlertsEnabled)}
              label={CATEGORY_LIMIT_PUSH_TITLE}
              disabled={anyBusy || deviceUnavailable}
              mutationStatus={{ isSyncing: props.pushBusyChannel === 'categoryAlerts' }}
              mutationEntityLabel="spending alerts"
            />
          }
        />

        <OtherDevicesNote
          show={!props.categoryAlertsEnabled && props.otherDevicesCategoryAlerts}
          kind="Spending alerts"
        />

        {/* Offered only when there is nothing to watch, which is the one state where it is the fix
            rather than a permanent extra link under a working switch. */}
        {!props.hasSpendingGuides && (
          <div className="space-y-1 pl-6.5">
            <p className="text-caption text-muted-foreground">
              You have not set a planned amount for any category yet, so there is nothing to alert on.
            </p>
            {props.onNavigateToCategoryLimits && (
              <div className="flex justify-end">
                <Button variant="tertiary" size="sm" type="button" onClick={props.onNavigateToCategoryLimits} className="-mr-3 text-accent-ink">
                  Set planned amounts per category <ChevronRight className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
            )}
          </div>
        )}

        {/* amber-500 is aliased to --ledger-pending-500 in index.css, so this is the theme's own
            "needs attention" gold rather than a raw Tailwind palette colour. */}
        {attention && (
          <div
            role="status"
            className="rounded-xl border border-amber-500/20 bg-amber-500/10 p-2.5 text-amber-500"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <p className="flex-1 text-xs font-medium leading-snug sm:text-xs">{attention}</p>
            </div>
            {props.statusUnavailable ? props.onRetryStatus && (
              <div className="mt-2 flex justify-end">
                <Button variant="secondary" size="sm" type="button" onClick={props.onRetryStatus} disabled={props.pushLoading}>Try again</Button>
              </div>
            ) : canOpenSystemSettings() && isAndroidSettingsGuidance(attention) && (
              <div className="mt-2 flex justify-end">
                <Button variant="secondary" size="sm" type="button" onClick={() => { void openNotificationSystemSettings() }}>Open settings</Button>
              </div>
            )}
          </div>
        )}

        {/* Android keeps sound, pop-ups and the lock screen per kind, outside the app. A browser has
            no such page to open. */}
        {canOpenSystemSettings() && !isAndroidSettingsGuidance(attention) && (props.billRemindersEnabled || props.categoryAlertsEnabled) && (
          <div className="flex justify-end">
            <Button variant="tertiary" size="sm" type="button" onClick={() => { void openNotificationSystemSettings() }} className="-mr-3 text-accent-ink">
              Sound and pop-ups <ChevronRight className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        )}

        {/* The device roster is reference material, not a control: it answers "which browsers did
            I ever turn this on in", which is a question people ask occasionally and never on the
            way to changing a setting. Left open it was the tallest thing in the panel. */}
        <details className="group border-t border-border pt-3">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-label font-medium text-muted-foreground transition hover:text-foreground lg:min-h-9">
            <ChevronRight className="size-3 transition-transform group-open:rotate-90" aria-hidden="true" />
            Devices set up
          </summary>
          <div className="pt-2">
            {/* Re-reads once each enrolment change is acknowledged by the server, so the roster
                never shows a browser that was just switched on or off — and never reads back the
                state from before the write it is reacting to. */}
            <PushDevicesList refreshKey={props.enrolmentRevision} onRevoked={props.onPushDevicesChanged} />
          </div>
        </details>
      </div>
    </SettingsCard>
  )
}

/**
 * "Another device has this on" — a statement about the other device, deliberately separate from
 * the switch, which stays off. The account-wide reading of this used to *be* the switch state, so
 * a desktop that had never asked for spending alerts showed them as on.
 */
const OtherDevicesNote: React.FC<{ show: boolean; kind: string }> = ({ show, kind }) => {
  if (!show) return null
  return (
    <p className="pl-6.5 text-caption text-muted-foreground">
      {otherDevicesHaveItOn(kind)}
    </p>
  )
}
