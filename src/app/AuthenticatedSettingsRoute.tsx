import React from 'react'
import { Capacitor } from '@capacitor/core'
import { clearLocalFinancialData } from '../lib/cache'
import { buildMutationSuccessToast, buildUndoSuccessToast } from '../lib/mutationToast'
import type { useAppPreferences } from './useAppPreferences'
import type { useFinancialData } from './useFinancialData'
import type { useCycleNavigation } from './useCycleNavigation'
import type { useAppSession } from './useAppSession'
import type { useAppDialogs } from './useAppDialogs'
import type { usePushNotifications } from './usePushNotifications'
import type { DashboardData, InvestmentAllocationOverview, SavingsGoalFundingBucket } from '../types'
import type { SettingsScope } from '../components/settings/settingsScopes'
import { lazyScreen } from '../lib/lazyScreen'

const SettingsView = lazyScreen(() => import('../components/SettingsView').then(module => ({ default: module.SettingsView })))

export interface AuthenticatedSettingsRouteProps {
  /** Settings, Plan › Budget or Wealth › Accounts. */
  scope?: SettingsScope
  prefs: ReturnType<typeof useAppPreferences>
  financial: ReturnType<typeof useFinancialData>
  nav: ReturnType<typeof useCycleNavigation>
  session: ReturnType<typeof useAppSession>
  dialogs: ReturnType<typeof useAppDialogs>
  push: ReturnType<typeof usePushNotifications>
  /** The cycle today falls in, whichever cycle is selected; null while it loads. */
  todayDashboardData: DashboardData | null
  /** Each bucket's unsettled bills, or undefined while they are not known for the current cycle. */
  bucketPending?: Record<SavingsGoalFundingBucket, number>
  handleSetTheme: (value: boolean | null) => void
  handleToggleHideSensitive: () => void
  hasPendingLocalChanges: boolean
  unsyncedChangeCount: number
  draftCount: number
  investmentAllocation: InvestmentAllocationOverview | null
}

export const AuthenticatedSettingsRoute: React.FC<AuthenticatedSettingsRouteProps> = ({
  scope = 'settings',
  prefs,
  financial,
  nav,
  session,
  dialogs,
  push,
  todayDashboardData,
  bucketPending,
  handleSetTheme,
  handleToggleHideSensitive,
  hasPendingLocalChanges,
  unsyncedChangeCount,
  draftCount,
  investmentAllocation,
}) => {
  // The switches belong to what the reader is holding: a phone app, or one browser among several.
  const here = Capacitor.isNativePlatform()
    ? { subject: 'This phone', on: 'on this phone' }
    : { subject: 'This browser', on: 'in this browser' }
  return (
    <SettingsView 
      scope={scope}
      investmentAllocation={investmentAllocation}
      dashboardData={financial.optimisticDashboardData}
      currentCycleDashboard={todayDashboardData}
      categoriesList={financial.allCategories}
      themePreference={prefs.themePreference}
      onSetTheme={handleSetTheme}
      onToggleHideSensitive={handleToggleHideSensitive}
      sensitivePreferenceStatus={prefs.sensitivePreferenceStatus}
      onUpdateSettings={financial.handleUpdateSettings}
      onAddCategory={financial.handleAddCategory}
      onUpdateCategoryCycleLimit={financial.handleUpdateCategoryCycleLimit}
      onUpdateCategoryType={financial.handleUpdateCategoryType}
      onDeleteCategory={financial.requestDeleteCategory}
      onApplyCategoryCleanupSuggestion={financial.handleApplyCategoryCleanupSuggestion}
      accounts={financial.allAccounts}
      savingsGoals={financial.allSavingsGoals}
      recurringPayments={financial.allRecurringPayments}
      highlightedAccountId={nav.highlightedAccountId}
      onClearHighlightedAccount={nav.clearHighlightedAccount}
      onAddAccount={financial.handleAddAccount}
      onUpdateAccount={financial.handleUpdateAccount}
      onRequestDeleteAccount={financial.requestDeleteAccount}
      onReconcileAccounts={financial.handleReconcileAccounts}
      onSettleCard={financial.handleSettleCard}
      bucketPending={bucketPending}
      pushSupported={push.supported}
      pushLoading={push.loading}
      pushBusyAction={push.busyAction}
      pushGuidance={push.guidance}
      pushStatusUnavailable={push.statusUnavailable}
      onRetryPushStatus={() => { void push.refresh() }}
      billRemindersEnabled={push.billRemindersEnabled}
      categoryAlertsEnabled={push.categoryAlertsEnabled}
      otherDevicesBillReminders={push.otherDevicesBillReminders}
      otherDevicesCategoryAlerts={push.otherDevicesCategoryAlerts}
      pushEnrolmentRevision={push.enrolmentRevision}
      onPushDevicesChanged={() => { void push.refresh() }}
      onToggleChannel={(channel, checked) => {
        void (async () => {
          const succeeded = await push.setChannelEnabled(channel, checked)
          if (!succeeded) {
            const isBills = channel === 'billReminders'
            dialogs.showToast(
              checked
                ? `${isBills ? 'Bill reminders' : 'Spending alerts'} could not be turned on ${here.on}. The reason is under the switches.`
                : `${isBills ? 'Bill reminders' : 'Spending alerts'} could not be turned off ${here.on}. Please try again.`,
              'Notification setting not saved',
              'error',
            )
            return
          }
          const isBills = channel === 'billReminders'
          const copy = buildMutationSuccessToast({
            entity: isBills ? 'Bill reminders' : 'Spending alerts',
            action: checked ? 'Turned on' : 'Turned off',
            message: checked
              ? isBills
                ? `${here.subject} will now show a reminder before each bill is due.`
                : `${here.subject} will now show when a category gets close to its planned amount.`
              : `${here.subject} will no longer show these. Your other devices are unchanged.`,
          })
          dialogs.showToast(copy.message, copy.title, copy.tone, {
            label: 'Undo',
            onAction: () => {
              void (async () => {
                const undone = await push.setChannelEnabled(channel, !checked)
                if (!undone) {
                  dialogs.showToast(
                    'The notification setting could not be restored. Check notification permission and connection, then try again.',
                    'Undo failed',
                    'error',
                  )
                  return
                }
                const undoCopy = buildUndoSuccessToast(isBills ? 'Bill reminders' : 'Spending alerts', 'notification setting')
                dialogs.showToast(undoCopy.message, undoCopy.title, undoCopy.tone)
              })()
            },
          })
        })()
      }}
      onNavigateToLedger={nav.handleNavigateToLedger}
      onClearLocalFinancialData={() => {
        const month = nav.selectedMonth
        const year = nav.selectedYear
        void Promise.all([
          import('./localDataWipe'),
          import('../lib/scanUploadStore')
            .then(({ countStoredScanUploads }) => countStoredScanUploads())
            .catch(() => null),
          import('../lib/native/purchaseCapture'),
        ]).then(([{ describeLocalDataWipe }, scanUploadCount, { supportsPurchaseCapture }]) => {
          const message = describeLocalDataWipe({
            unsyncedChangeCount,
            draftCount,
            scanUploadCount,
            hasPendingLocalChanges,
            hasTransactionDetection: supportsPurchaseCapture(),
          })
          dialogs.setConfirmModalData({
            title: 'Clear local data?',
            message,
            confirmText: 'Clear local data',
            onConfirm: () => {
              void (async () => {
                try {
                  await financial.handleLogoutCleanup(session.username, false)
                } finally {
                  await clearLocalFinancialData()
                }
                await financial.loadAll(month, year, true)
                const copy = buildMutationSuccessToast({
                  entity: 'Local Data',
                  action: 'Cleared',
                  message: 'Cached financial data, offline drafts, scan images and unsynced changes were removed from this device.',
                })
                dialogs.showToast(copy.message, copy.title, copy.tone)
              })().catch(error => {
                console.warn('Local data removal did not complete.', error)
                dialogs.showToast('Some local data could not be cleared. Try again.', 'Local data', 'error')
              })
            },
          })
        })
      }}
    />
  )
}
