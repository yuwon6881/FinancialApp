import React from 'react'
import type { DashboardData, PushChannel } from '../../types'
import { AppPreferencesCard } from './AppPreferencesCard'
import { NotificationsCard } from './NotificationsCard'
import { PermissionsCard } from './PermissionsCard'
import { PurchaseCapturePanelSlot } from '../../app/PurchaseCaptureBoundary'
import type { PushBusyAction } from '../../app/usePushNotifications'
import type { SensitivePreferenceStatus } from '../../app/useAppPreferences'
import { cn } from '../../lib/utils'
import type { useSettingsView } from './view/useSettingsView'
import { AllocationPlan } from './budget/AllocationPlan'

export interface FinancialModelTabProps {
  view: ReturnType<typeof useSettingsView>
  hideSensitive: boolean
  settingsSyncing: boolean
  settingsPending: boolean
  darkMode: boolean
  themePreference?: boolean | null
  onSetTheme?: (value: boolean | null) => void
  darkModeSyncing: boolean
  darkModePending: boolean
  hideSensitiveSyncing: boolean
  hideSensitivePending: boolean
  sensitivePreferenceStatus?: SensitivePreferenceStatus
  onToggleHideSensitive?: () => void
  onClearLocalFinancialData?: () => void
  pushSupported?: boolean
  pushLoading?: boolean
  pushBusyAction?: PushBusyAction
  pushGuidance?: string | null
  pushStatusUnavailable?: boolean
  onRetryPushStatus?: () => void
  billRemindersEnabled?: boolean
  categoryAlertsEnabled?: boolean
  otherDevicesBillReminders?: boolean
  otherDevicesCategoryAlerts?: boolean
  onToggleChannel?: (channel: PushChannel, checked: boolean) => void
  pushEnrolmentRevision?: number
  onPushDevicesChanged?: () => void
  hasSpendingGuides: boolean
  onNavigateToCategoryLimits: () => void
  /**
   * `plan` is the money model -- allocations, the Stability target, cycle day and currency -- and
   * lives under Plan › Budget. `preferences` is app behaviour -- theme, privacy, local data and
   * notifications -- and lives in Settings.
   */
  part?: 'plan' | 'preferences'
  /** This cycle's figures, so the split can be read as money per pay. Only the plan part uses it. */
  dashboardData?: DashboardData | null
}

export const FinancialModelTab: React.FC<FinancialModelTabProps> = ({
  view,
  hideSensitive,
  settingsSyncing,
  settingsPending,
  darkMode,
  themePreference,
  onSetTheme,
  darkModeSyncing,
  darkModePending,
  hideSensitiveSyncing,
  hideSensitivePending,
  sensitivePreferenceStatus,
  onToggleHideSensitive,
  onClearLocalFinancialData,
  pushSupported,
  pushLoading,
  pushBusyAction,
  pushGuidance,
  pushStatusUnavailable,
  onRetryPushStatus,
  billRemindersEnabled,
  categoryAlertsEnabled,
  otherDevicesBillReminders,
  otherDevicesCategoryAlerts,
  onToggleChannel,
  pushEnrolmentRevision,
  onPushDevicesChanged,
  hasSpendingGuides,
  onNavigateToCategoryLimits,
  part = 'plan',
  dashboardData,
}) => {
  const showPlan = part === 'plan'
  const showPreferences = part === 'preferences'
  return (
    <div id="settings-panel-financial-model" role="tabpanel" aria-labelledby="settings-tab-financial-model" className={cn('grid w-full grid-cols-1 gap-6', showPreferences && 'min-[1280px]:grid-cols-2 min-[1280px]:items-start')}>
      {showPlan && (
        <AllocationPlan
          view={view}
          hideSensitive={hideSensitive}
          settingsSyncing={settingsSyncing}
          settingsPending={settingsPending}
          dashboardData={dashboardData}
        />
      )}

      {showPreferences && (
      <>
        <AppPreferencesCard
          darkMode={darkMode}
          themePreference={themePreference}
          onSetTheme={onSetTheme}
          darkModeSyncing={darkModeSyncing}
          darkModePending={darkModePending}
          hideSensitive={hideSensitive}
          hideSensitiveSyncing={hideSensitiveSyncing}
          hideSensitivePending={hideSensitivePending}
          sensitivePreferenceStatus={sensitivePreferenceStatus}
          onToggleHideSensitive={onToggleHideSensitive}
          onClearLocalFinancialData={onClearLocalFinancialData}
        />
        <div>
          <PermissionsCard />
          <PurchaseCapturePanelSlot />
          <NotificationsCard
            pushSupported={pushSupported !== false}
            pushLoading={pushLoading || false}
            pushBusyChannel={pushBusyAction ?? null}
            pushGuidance={pushGuidance}
            statusUnavailable={pushStatusUnavailable}
            onRetryStatus={onRetryPushStatus}
            billRemindersEnabled={billRemindersEnabled || false}
            categoryAlertsEnabled={categoryAlertsEnabled || false}
            otherDevicesBillReminders={otherDevicesBillReminders || false}
            otherDevicesCategoryAlerts={otherDevicesCategoryAlerts || false}
            onToggleChannel={(channel, checked) => onToggleChannel?.(channel, checked)}
            enrolmentRevision={pushEnrolmentRevision ?? 0}
            onPushDevicesChanged={onPushDevicesChanged}
            hasSpendingGuides={hasSpendingGuides}
            onNavigateToCategoryLimits={onNavigateToCategoryLimits}
          />
        </div>
      </>
      )}
    </div>
  )
}
