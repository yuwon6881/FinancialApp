import { lazy, Suspense, useCallback, type Dispatch, type SetStateAction } from 'react'
import type { DashboardData, Transaction } from '../types'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { PullToRefresh } from '../components/ui/PullToRefresh'
import { PageContainer } from '../components/ui/PageContainer'
import { LaunchReady } from './LaunchReady'
import type { useAiActionRouter } from './useAiActionRouter'
import type { useAppDialogs } from './useAppDialogs'
import type { useAppPreferences } from './useAppPreferences'
import type { useAppSession } from './useAppSession'
import type { useCycleNavigation } from './useCycleNavigation'
import type { useCycleSummary } from './useCycleSummary'
import type { useFinancialData } from './useFinancialData'
import type { useInvestmentRefreshCoordinator } from './useInvestmentRefreshCoordinator'
import type { usePushNotifications } from './usePushNotifications'
import type { useInvestmentScanPolling } from '../lib/useInvestmentScanPolling'
import type { useReceiptScanPolling } from '../lib/useReceiptScanPolling'
import type { useReceiptSplitPolling } from '../lib/useReceiptSplitPolling'
import { MONTH_NAMES } from '../lib/cycle'
import { buildStabilityPlanPoints } from '../lib/stabilityRecovery'
import { projectFinancialSetting } from '../lib/outbox'
import { outsideCycleNotice } from '../lib/transactionCyclePlacement'
import { openLedgerTransaction } from '../lib/openLedgerTransaction'
import { reconcileInvestmentViews } from '../lib/investmentSync'
import { withoutOpenedReviews } from '../lib/scanReviewAction'
import type { AiInvocationContext } from '../lib/api/ai'
import { HighlightNavigationContext } from '../components/ui/highlightNavigationContext'
import { AuthenticatedTabContent } from './AuthenticatedTabContent'
import { ContentViewFallback } from './ContentViewFallback'
import { PAGE_FRAME } from './PageBarPlaceholder'

const UiSpecimen = lazy(() => import('../components/ui/UiSpecimen').then(module => ({ default: module.UiSpecimen })))

interface AuthenticatedViewProps {
  prefs: ReturnType<typeof useAppPreferences>
  financial: ReturnType<typeof useFinancialData>
  nav: ReturnType<typeof useCycleNavigation>
  session: ReturnType<typeof useAppSession>
  dialogs: ReturnType<typeof useAppDialogs>
  push: ReturnType<typeof usePushNotifications>
  aiRouter: ReturnType<typeof useAiActionRouter>
  cycleSummary: ReturnType<typeof useCycleSummary>
  investmentAllocation: ReturnType<typeof useInvestmentRefreshCoordinator>
  receiptScan: ReturnType<typeof useReceiptScanPolling>
  receiptSplit: ReturnType<typeof useReceiptSplitPolling>
  investmentScan: ReturnType<typeof useInvestmentScanPolling>
  apiClient: typeof import('../lib/api')
  todayDashboardData: DashboardData | null
  currentCycleTransactions?: Transaction[]
  wishlistDashboardData: DashboardData | null
  wishlistRewardsBalance: number
  wishlistPendingRewardsDeduction: number
  wishlistPendingEssentialsDeduction: number
  isWishlistCycleStale: boolean
  currentPendingNotificationsCount: number
  currentCycleMonth: string
  currentCycleYear: number
  isCurrentCycle: boolean
  isCurrentCycleLoading: boolean
  autoOpenInvestmentAdd: boolean
  setAutoOpenInvestmentAdd: Dispatch<SetStateAction<boolean>>
  setIsLedgerAddOpen: Dispatch<SetStateAction<boolean>>
  setIsReceiptSplitOpen: Dispatch<SetStateAction<boolean>>
  setIsInvestmentAddOpen: Dispatch<SetStateAction<boolean>>
  handleSetTheme: (value: boolean | null) => void
  handleToggleHideSensitive: () => void
  handleToggleBalanceAmounts: () => void
  alert: (message: string) => void
  onExplainWithAi?: (context: AiInvocationContext, prompt: string) => void
}

export function AuthenticatedView({
  prefs,
  financial,
  nav,
  session,
  dialogs,
  push,
  aiRouter,
  cycleSummary,
  investmentAllocation,
  receiptScan,
  receiptSplit,
  investmentScan,
  apiClient,
  todayDashboardData,
  currentCycleTransactions,
  wishlistDashboardData,
  wishlistRewardsBalance,
  wishlistPendingRewardsDeduction,
  wishlistPendingEssentialsDeduction,
  isWishlistCycleStale,
  currentPendingNotificationsCount,
  currentCycleMonth,
  currentCycleYear,
  isCurrentCycle,
  isCurrentCycleLoading,
  autoOpenInvestmentAdd,
  setAutoOpenInvestmentAdd,
  setIsLedgerAddOpen,
  setIsReceiptSplitOpen,
  setIsInvestmentAddOpen,
  handleSetTheme,
  handleToggleHideSensitive,
  handleToggleBalanceAmounts,
  alert,
  onExplainWithAi,
}: AuthenticatedViewProps) {
  const { setToasts } = dialogs
  const handleLedgerAddOpen = useCallback((open: boolean) => {
    setIsLedgerAddOpen(open)
    if (open) setToasts(withoutOpenedReviews('ledger'))
  }, [setIsLedgerAddOpen, setToasts])
  const handleInvestmentAddOpen = useCallback((open: boolean) => {
    setIsInvestmentAddOpen(open)
    if (open) setToasts(withoutOpenedReviews('investments'))
  }, [setIsInvestmentAddOpen, setToasts])
  const showUiSpecimen = typeof navigator !== 'undefined'
    && navigator.webdriver
    && window.location.pathname === '/ui-specimen'
  // Only for transactions that have reached the Ledger; one waiting in review is not saved anywhere yet.
  const handleOutsideCycleSave = (dates: string[]) => {
    const cycleDay = financial.optimisticDashboardData?.setting?.cycleDay || 28
    const notice = outsideCycleNotice(dates, nav.selectedMonth, nav.selectedYear, cycleDay)
    if (!notice) return
    const { target } = notice
    dialogs.showToast(
      notice.message,
      'Saved in another cycle',
      'info',
      target ? {
        label: 'View cycle',
        onAction: () => nav.handleNavigateToLedger({ targetMonth: target.month, targetYear: target.year }),
      } : undefined,
    )
  }

  const unsyncedChangeCount = financial.pendingOps.length + financial.failedOps.length + (financial.activeSyncId ? 1 : 0)
  const draftCount = financial.draftTransactions.length
  const hasPendingLocalChanges = unsyncedChangeCount > 0 || draftCount > 0

  const currentCycleMonthIndex = MONTH_NAMES.indexOf(currentCycleMonth) + 1
  const currentCycleKey = currentCycleYear && currentCycleMonthIndex > 0
    ? `${currentCycleYear}-${String(currentCycleMonthIndex).padStart(2, '0')}`
    : undefined
  const stabilityPlanPoints = todayDashboardData?.setting
    ? buildStabilityPlanPoints(
        todayDashboardData.stabilityRecovery?.target ?? todayDashboardData.setting.targetStabilityFund,
        todayDashboardData.setting.stabilityAlloc,
        financial.activeOps
          .filter(operation => operation.entity === 'settings' && operation.type === 'update')
          .map(operation => ({ createdAt: operation.createdAt, payload: operation.payload as Record<string, unknown> | undefined })),
        todayDashboardData.stabilityRecovery?.planPoints,
      )
    : undefined

  const todayPlanSetting = todayDashboardData?.setting
    ? projectFinancialSetting(todayDashboardData.setting, financial.activeOps)
    : undefined
  const stabilityTopUpContext = todayDashboardData?.stabilityRecovery && todayPlanSetting && currentCycleMonthIndex > 0
    ? {
        recovery: todayDashboardData.stabilityRecovery,
        cycleYear: currentCycleYear,
        cycleMonthIndex: currentCycleMonthIndex,
        cycleDay: todayPlanSetting.cycleDay,
        essentialsAlloc: todayPlanSetting.essentialsAlloc,
        growthAlloc: todayPlanSetting.growthAlloc,
        stabilityAlloc: todayPlanSetting.stabilityAlloc,
        rewardsAlloc: todayPlanSetting.rewardsAlloc,
        essentialsBalance: todayDashboardData.categories.find(category => category.name === 'Essentials')?.remaining ?? 0,
        growthBalance: todayDashboardData.categories.find(category => category.name === 'Growth')?.remaining ?? 0,
        rewardsBalance: todayDashboardData.categories.find(category => category.name === 'Rewards')?.remaining ?? 0,
        stabilityOverflowRedirect: todayPlanSetting.stabilityOverflowRedirect || '',
        planPoints: stabilityPlanPoints,
        planHistory: todayDashboardData.setting.planHistory,
        currentCycleKey,
        transactions: currentCycleTransactions,
      }
    : undefined

  const openLinkedVaultTransaction = async (
    transactionId: string,
    failureMessage = 'The transaction this document was attached to could not be opened. It may have been deleted.',
  ) => {
    const cannotOpen = (message: string) => dialogs.showToast(message, 'Linked transaction', 'warning')
    const opened = await openLedgerTransaction({
      transactionId,
      transactions: financial.allTransactions,
      cycleDay: financial.optimisticDashboardData?.setting?.cycleDay || 28,
      fetchTransactionById: apiClient.fetchTransactionById,
      navigate: nav.handleNavigateToLedger,
    })
    if (!opened) {
      cannotOpen(failureMessage)
    }
  }

  return (
    <>
      <a href="#main-content" className="sr-only fixed left-4 top-4 z-[100] rounded-full bg-card px-4 py-2 text-body font-semibold text-foreground shadow-(--app-shadow-overlay) focus:not-sr-only">
        Skip to main content
      </a>
      <PullToRefresh
        onRefresh={() => {
          apiClient.forgetInvestmentReads()
          return Promise.all([
            financial.loadAll(nav.selectedMonth || undefined, nav.selectedYear || undefined, true),
            // Investments are read apart from everything else, and say so themselves when they can't be.
            reconcileInvestmentViews().catch(() => undefined),
          ])
        }}
        disabled={financial.loading || session.isLocked}
      >
        <PageContainer
          as="main"
          id="main-content"
          className={PAGE_FRAME}
          aria-busy={prefs.sensitivePreferenceStatus === 'pending' || financial.loading}
        >
          <ErrorBoundary variant="inline" resetKey={prefs.activeTab}>
            <HighlightNavigationContext.Provider value={{
              revision: nav.highlightRevision,
              onMiss: () => dialogs.showToast('The record could not be located in this view.', 'Record unavailable', 'warning'),
            }}>
            <Suspense fallback={<ContentViewFallback tab={prefs.activeTab} draftCount={draftCount} />}>
              <LaunchReady>
                {showUiSpecimen ? <UiSpecimen /> : <AuthenticatedTabContent
                  prefs={prefs}
                  financial={financial}
                  nav={nav}
                  session={session}
                  dialogs={dialogs}
                  push={push}
                  aiRouter={aiRouter}
                  cycleSummary={cycleSummary}
                  investmentAllocation={investmentAllocation}
                  receiptScan={receiptScan}
                  receiptSplit={receiptSplit}
                  investmentScan={investmentScan}
                  apiClient={apiClient}
                  todayDashboardData={todayDashboardData}
                  wishlistDashboardData={wishlistDashboardData}
                  wishlistRewardsBalance={wishlistRewardsBalance}
                  wishlistPendingRewardsDeduction={wishlistPendingRewardsDeduction}
                  wishlistPendingEssentialsDeduction={wishlistPendingEssentialsDeduction}
                  isWishlistCycleStale={isWishlistCycleStale}
                  currentPendingNotificationsCount={currentPendingNotificationsCount}
                  currentCycleMonth={currentCycleMonth}
                  currentCycleYear={currentCycleYear}
                  isCurrentCycle={isCurrentCycle}
                  isCurrentCycleLoading={isCurrentCycleLoading}
                  autoOpenInvestmentAdd={autoOpenInvestmentAdd}
                  setAutoOpenInvestmentAdd={setAutoOpenInvestmentAdd}
                  setIsLedgerAddOpen={handleLedgerAddOpen}
                  setIsReceiptSplitOpen={setIsReceiptSplitOpen}
                  setIsInvestmentAddOpen={handleInvestmentAddOpen}
                  handleSetTheme={handleSetTheme}
                  handleToggleHideSensitive={handleToggleHideSensitive}
                  handleToggleBalanceAmounts={handleToggleBalanceAmounts}
                  alert={alert}
                  onExplainWithAi={onExplainWithAi}
                  stabilityTopUpContext={stabilityTopUpContext}
                  hasPendingLocalChanges={hasPendingLocalChanges}
                  unsyncedChangeCount={unsyncedChangeCount}
                  draftCount={draftCount}
                  handleOutsideCycleSave={handleOutsideCycleSave}
                  openLinkedVaultTransaction={openLinkedVaultTransaction}
                />}
              </LaunchReady>
            </Suspense>
            </HighlightNavigationContext.Provider>
          </ErrorBoundary>
        </PageContainer>
      </PullToRefresh>
    </>
  )
}
