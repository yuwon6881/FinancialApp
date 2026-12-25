import { lazy, Suspense } from 'react'
import { ToastHost } from '../components/ui/ToastHost'
import { LaunchReady } from './LaunchReady'
import { ViewFallback } from './AppShellComponents'
import { SyncPendingBanner } from './AppStatusBanner'
import { FailedSyncOverlays } from './FailedSyncOverlays'
import { getSyncBannerState } from './syncBannerState'
import type { useAppSession } from './useAppSession'
import type { useAppPreferences } from './useAppPreferences'
import type { useAppDialogs } from './useAppDialogs'
import type { useFinancialData } from './useFinancialData'
import type { useCycleNavigation } from './useCycleNavigation'

const AccountCoverageGate = lazy(() => import('../components/AccountCoverageGate').then(m => ({ default: m.AccountCoverageGate })))

export interface AccountCoverageGatewayProps {
  session: Pick<ReturnType<typeof useAppSession>, 'handleLogout'>
  prefs: Pick<ReturnType<typeof useAppPreferences>, 'hideSensitive'>
  dialogs: ReturnType<typeof useAppDialogs>
  financial: ReturnType<typeof useFinancialData>
  nav: Pick<ReturnType<typeof useCycleNavigation>, 'selectedMonth' | 'selectedYear'>
}

/**
 * The first-run screen shown until every bucket has an open account. It replaces the whole app
 * shell, so it mounts its own copies of what account writes report through: the toast host, the
 * sync-pending banner, and the failed-changes dialog a toast's action opens. Account writes are
 * queued, so their verdict always arrives after the sheet has closed.
 */
export function AccountCoverageGateway({ session, prefs, dialogs, financial, nav }: AccountCoverageGatewayProps) {
  const { syncIssue, retryCountdown } = getSyncBannerState(financial)
  return (
    <LaunchReady>
      <ToastHost toasts={dialogs.toasts} onDismiss={dialogs.dismissToast} />
      {syncIssue && (
        <SyncPendingBanner
          issue={syncIssue}
          countdown={retryCountdown}
          offline={financial.isOffline}
          syncing={financial.isBackgroundSyncing}
          editing={Boolean(financial.editingPendingId)}
          hasPendingChanges={financial.pendingOps.length > 0}
          pendingCount={financial.pendingOps.length}
          onRetry={financial.retrySync}
        />
      )}
      <Suspense fallback={<ViewFallback />}>
        <AccountCoverageGate
          accounts={financial.allAccounts}
          currency={financial.optimisticDashboardData?.setting?.currency || 'USD'}
          loading={financial.loading}
          error={financial.error}
          hideSensitive={prefs.hideSensitive}
          formatSensitive={financial.formatSensitive}
          onAddAccount={financial.handleAddAccount}
          onUpdateAccount={financial.handleUpdateAccount}
          onRetry={() => financial.loadAll(nav.selectedMonth || undefined, nav.selectedYear || undefined, true)}
          onSignOut={() => void session.handleLogout()}
        />
      </Suspense>
      <Suspense fallback={null}>
        <FailedSyncOverlays hideSensitive={prefs.hideSensitive} dialogs={dialogs} financial={financial} />
      </Suspense>
    </LaunchReady>
  )
}
