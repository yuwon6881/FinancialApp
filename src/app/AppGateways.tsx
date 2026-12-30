import React, { Suspense } from 'react'
import { ToastHost } from '../components/ui/ToastHost'
import { AppProvider } from '../contexts/AppProvider'
import type { AppContextValue } from '../contexts/AppContext'
import { LaunchReady } from './LaunchReady'
import { AppLoadingScreen } from './AppLoadingScreen'
import { ViewFallback } from './AppShellComponents'
import type { useAppSession } from './useAppSession'
import type { useAppPreferences } from './useAppPreferences'
import type { useAppDialogs } from './useAppDialogs'
import type { useFinancialData } from './useFinancialData'
import type { useCycleNavigation } from './useCycleNavigation'
import { hasCompleteAccountCoverage } from '../lib/ledgerAccountCoverage'
import { lazyScreen } from '../lib/lazyScreen'
// Only a first-run user with an uncovered bucket ever sees it, so it stays off the startup path.
const AccountCoverageGateway = lazyScreen(() => import('./AccountCoverageGateway').then(m => ({ default: m.AccountCoverageGateway })))

const LoginView = lazyScreen(() => import('../components/LoginView').then(m => ({ default: m.LoginView })))
const LockScreen = lazyScreen(() => import('../components/LockScreen').then(m => ({ default: m.LockScreen })))
const PwaLaunchGate = lazyScreen(() => import('./PwaLaunchGate').then(m => ({ default: m.PwaLaunchGate })))

export interface AppGatewaysProps {
  session: ReturnType<typeof useAppSession>
  prefs: ReturnType<typeof useAppPreferences>
  dialogs: ReturnType<typeof useAppDialogs>
  financial: ReturnType<typeof useFinancialData>
  nav: ReturnType<typeof useCycleNavigation>
  appContextValue: AppContextValue
  children: React.ReactNode
}

export const AppGateways: React.FC<AppGatewaysProps> = ({
  session,
  prefs,
  dialogs,
  financial,
  nav,
  appContextValue,
  children,
}) => {
  if (!session.isSessionResolved) {
    return (
      <LaunchReady>
        <ViewFallback />
      </LaunchReady>
    )
  }

  if (!session.token) {
    return (
      <Suspense fallback={<ViewFallback />}>
        <LaunchReady>
          <LoginView onLoginSuccess={session.handleLoginSuccess} />
        </LaunchReady>
      </Suspense>
    )
  }

  if (session.isPwaLaunchGateLocked) {
    return (
      <Suspense fallback={<ViewFallback />}>
        <PwaLaunchGate
          appContextValue={appContextValue}
          toasts={dialogs.toasts}
          onDismissToast={dialogs.dismissToast}
          username={session.username}
          onTryDeviceUnlock={session.unlockPwaLaunchGateWithDevice}
          onUnlocked={session.handlePwaLaunchGateUnlocked}
          onSignOut={session.handleLogout}
        />
      </Suspense>
    )
  }

  if (session.isNativeAppGateLocked) {
    return (
      <LaunchReady>
        <AppProvider value={appContextValue}>
          <div className="app-shell min-h-screen text-foreground flex flex-col selection:bg-primary/25 selection:text-foreground">
            <ToastHost toasts={dialogs.toasts} onDismiss={dialogs.dismissToast} />
            <LockScreen
              mode="native-app"
              isOpen
              username={session.username}
              onUnlocked={session.unlockNativeAppGate}
              onSignOut={session.handleLogout}
            />
          </div>
        </AppProvider>
      </LaunchReady>
    )
  }

  if (financial.loading && !financial.optimisticDashboardData) {
    return (
      <LaunchReady>
        <AppLoadingScreen tab={prefs.activeTab} draftCount={financial.draftTransactions.length} month={nav.selectedMonth} year={nav.selectedYear} />
      </LaunchReady>
    )
  }

  if (session.isLocked && !!session.token) {
    return (
      <LaunchReady>
        <AppProvider value={appContextValue}>
          <div className="app-shell min-h-screen text-foreground flex flex-col selection:bg-primary/25 selection:text-foreground">
            <ToastHost toasts={dialogs.toasts} onDismiss={dialogs.dismissToast} />
            <LockScreen
              isOpen
              username={session.username}
              onUnlocked={session.handleUnlocked}
              onSignOut={session.handleLogout}
            />
          </div>
        </AppProvider>
      </LaunchReady>
    )
  }

  if (!hasCompleteAccountCoverage(financial.allAccounts)) {
    return (
      <Suspense fallback={<ViewFallback />}>
        <AccountCoverageGateway session={session} prefs={prefs} dialogs={dialogs} financial={financial} nav={nav} />
      </Suspense>
    )
  }

  return <>{children}</>
}
