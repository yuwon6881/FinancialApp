import { Suspense, useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import type { AppTab, DashboardData, SavingsGoalFundingBucket } from '../types'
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
import type { AiInvocationContext } from '../lib/api/ai'
import type { InsightsSection } from '../lib/appLocation'
import { rememberSection } from '../components/nav/navModel'
import { useAppLocationKey } from '../lib/useAppLocationKey'
import { deferTabChange } from '../lib/sheetMotion'
import { ContentViewFallback } from './ContentViewFallback'
import { pageBarState } from './pageBar'
import { cyclePlaceholder, PAGE_BAR, sectionsPlaceholder } from './PageBarPlaceholder'
import { pendingBucketBills } from '../lib/freeRewards'
import { financialDate } from '../lib/financialDate'
import { lazyScreen } from '../lib/lazyScreen'
import { preloadWhenIdle } from '../lib/preloadWhenIdle'
import { loadDashboardProjector } from './useOptimisticDashboard'
import { MissingPart } from '../components/MissingScreen'
// Lazy like the views it sits above: the picker's select control is not part of the eager
// critical path, and the pages that need it are lazily loaded anyway.
// The section row only exists on hub destinations, so it travels with their lazy views rather than
// with the shell; the placeholders keep their height so the page does not shift when they land.
const HubNav = lazyScreen(() => import('../components/nav/HubNav').then(module => ({ default: module.HubNav })), MissingPart)
const CycleSwitcher = lazyScreen(() => import('../components/ui/CycleSwitcher').then(module => ({ default: module.CycleSwitcher })), MissingPart)

const DashboardView = lazyScreen(() => import('../components/DashboardView').then(module => ({ default: module.DashboardView })))
const ReportsView = lazyScreen(() => import('../components/ReportsView').then(module => ({ default: module.ReportsView })))
const RecurringPaymentsView = lazyScreen(() => import('../components/RecurringPaymentsView').then(module => ({ default: module.RecurringPaymentsView })))
const importLedgerView = () => import('../components/LedgerView')
const importDraftStagingView = () => import('../components/DraftStagingView')
const LedgerView = lazyScreen(() => importLedgerView().then(module => ({ default: module.LedgerView })))
const CommitmentsRewardsView = lazyScreen(() => import('../components/CommitmentsRewardsView').then(module => ({ default: module.CommitmentsRewardsView })))
const DraftStagingView = lazyScreen(() => importDraftStagingView().then(module => ({ default: module.DraftStagingView })))
const InvestmentsView = lazyScreen(() => import('../components/InvestmentsView').then(module => ({ default: module.InvestmentsView })))
const DocumentsView = lazyScreen(() => import('../components/DocumentsView').then(module => ({ default: module.DocumentsView })))
const ForecastView = lazyScreen(() => import('../components/ForecastView').then(module => ({ default: module.ForecastView })))
// What Settings needs around it is only ever needed with it. Both files are asked for together.
const AuthenticatedSettingsRoute = lazyScreen(() => Promise.all([
  import('./AuthenticatedSettingsRoute'),
  import('../components/SettingsView'),
]).then(([module]) => ({ default: module.AuthenticatedSettingsRoute })))
const EmergencyFundView = lazyScreen(() => import('../components/EmergencyFundView').then(module => ({ default: module.EmergencyFundView })))

/**
 * What an entry passes through: the add button's sheet, the Ledger's form, the draft review, and the
 * totals that change before it has synced. Each one's file used to be fetched by the tap that asked for it.
 */
const ENTRY_FILES = [
  () => import('../components/nav/QuickAddSheet'),
  importLedgerView,
  importDraftStagingView,
  loadDashboardProjector,
]

export interface AuthenticatedTabContentProps {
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
  setIsLedgerAddOpen: (open: boolean) => void
  setIsReceiptSplitOpen: Dispatch<SetStateAction<boolean>>
  setIsInvestmentAddOpen: (open: boolean) => void
  handleSetTheme: (value: boolean | null) => void
  handleToggleHideSensitive: () => void
  handleToggleBalanceAmounts: () => void
  alert: (message: string) => void
  onExplainWithAi?: (context: AiInvocationContext, prompt: string) => void
  stabilityTopUpContext: any
  hasPendingLocalChanges: boolean
  unsyncedChangeCount: number
  draftCount: number
  handleOutsideCycleSave: (dates: string[]) => void
  openLinkedVaultTransaction: (transactionId: string, failureMessage?: string) => Promise<void>
}

export function AuthenticatedTabContent({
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
  stabilityTopUpContext,
  hasPendingLocalChanges,
  unsyncedChangeCount,
  draftCount,
  handleOutsideCycleSave,
  openLinkedVaultTransaction,
}: AuthenticatedTabContentProps) {
  useEffect(() => preloadWhenIdle(ENTRY_FILES), [])
  const {
    activeReceiptScanDraft,
    failedScanJob,
    receiptScanJobIds,
    handleReceiptScanStarted,
    clearReceiptScanJob,
  } = receiptScan

  const {
    activeReceiptSplitDraft,
    failedReceiptSplitJob,
    handleReceiptSplitStarted,
    releaseReceiptSplitReview,
    clearReceiptSplitJob,
  } = receiptSplit

  const {
    activeInvestmentScanDraft,
    failedInvestmentScanJob,
    investmentScanJobIds,
    handleInvestmentScanStarted,
    clearInvestmentScanJob,
  } = investmentScan

  const cycleDay = financial.optimisticDashboardData?.setting?.cycleDay || 28
  // Every bucket holds back its own unsettled bills, as the server's pool does; leaving Growth or
  // Stability bills out would show their commitments more free money than exists.
  const pendingBucketDeductions: Record<SavingsGoalFundingBucket, number> = {
    Essentials: wishlistPendingEssentialsDeduction,
    Growth: pendingBucketBills(wishlistDashboardData, 'Growth'),
    Stability: pendingBucketBills(wishlistDashboardData, 'Stability'),
    Rewards: wishlistPendingRewardsDeduction,
  }
  // The Ledger's all-cycles scope spans every saved cycle, so a single-cycle picker would claim to
  // filter rows it does not reach. It is disabled and says so rather than unmounted: taking it out
  // of the document moved every row on the page up by its own height on each toggle, which made
  // the scope switch hard to aim at twice in a row.
  const ledgerSpansAllCycles = prefs.activeTab === 'ledger'
    && nav.ledgerShowAllCycles
    && prefs.ledgerCyclesRange === 'all'
  // Read the address through the hook's value rather than `window.location`: the compiler memoises
  // this on its React inputs, so a direct read went stale when Bills switched to Loans in place.
  const { destination, sectionId, hiddenSections, showSections, showPages, showCyclePicker } =
    pageBarState(prefs.activeTab, useAppLocationKey(), draftCount)
  const pageRef = useRef<HTMLDivElement>(null)
  const pageBar = (showSections || showCyclePicker) && (
    <div className={PAGE_BAR}>
      {showSections && destination && (
        <Suspense fallback={sectionsPlaceholder(showPages)}>
          <HubNav
            destination={destination}
            activeSectionId={sectionId}
            hidden={hiddenSections}
            counts={{ review: draftCount }}
            onSelect={section => {
              if (section.id !== 'review') rememberSection(destination.id, section.id)
              prefs.setActiveTab(section.tab, section.search ? { search: section.search } : undefined)
            }}
          />
        </Suspense>
      )}
      {showCyclePicker && (
        <Suspense fallback={cyclePlaceholder(nav.selectedMonth !== currentCycleMonth || nav.selectedYear !== currentCycleYear)}>
          <CycleSwitcher
            pageRef={pageRef}
            className={showSections ? 'lg:justify-end' : undefined}
            selectedMonth={nav.selectedMonth}
            selectedYear={nav.selectedYear}
            availableYears={financial.optimisticDashboardData?.availableYears || [nav.selectedYear]}
            cycleDay={cycleDay}
            onSelectPeriod={nav.handleSelectPeriod}
            currentCycleMonth={currentCycleMonth}
            currentCycleYear={currentCycleYear}
            periodMode={prefs.activeTab === 'ledger' && nav.ledgerShowAllCycles && prefs.ledgerCyclesRange === 'yearly'
              ? 'year'
              : 'month-year'}
            surfaceLabel={prefs.activeTab === 'ledger' ? 'Ledger' : prefs.activeTab === 'reports' ? 'Report' : 'Recurring'}
            disabled={nav.isSwitchingCycle}
            onPickCycle={ledgerSpansAllCycles ? () => nav.setLedgerShowAllCycles(false) : undefined}
          />
        </Suspense>
      )}
    </div>
  )

  // Keep the section row outside the keyed page and the loading boundary so its selection pill
  // can follow navigation while the new view downloads.
  return (
    <div className="w-full">
      {pageBar}
    <Suspense fallback={<ContentViewFallback tab={prefs.activeTab} draftCount={draftCount} />}>
    <div ref={pageRef} key={prefs.activeTab === 'recurring' ? `recurring-${sectionId}` : prefs.activeTab} className="w-full">
      {prefs.activeTab === 'dashboard' && (
        <DashboardView
          dashboardData={todayDashboardData}
          account={session.username}
          onNavigate={prefs.setActiveTab}
          hideBalanceAmounts={prefs.hideFinancialFigures}
          onToggleBalanceAmounts={handleToggleBalanceAmounts}
          pendingNotificationCount={currentPendingNotificationsCount}
          onOpenNotifications={() => dialogs.setShowLoginModal(true)}
          wishlist={financial.allWishlist}
          savingsGoals={financial.allSavingsGoals}
          isSwitchingCycle={isCurrentCycleLoading || !todayDashboardData}
          investmentAllocation={investmentAllocation}
          onNavigateToCategoryLimits={category => nav.handleNavigateToReportSection('category-limits', category)}
          onNavigateToAccounts={nav.handleNavigateToAccounts}
          onNavigateToTransfer={shortfall => {
            if (shortfall) {
              nav.setAutoOpenLedgerPrefill({
                transactionType: 'transfer',
                amount: !(prefs.hideSensitive || prefs.hideFinancialFigures) && shortfall.shortfall > 0 ? shortfall.shortfall.toFixed(2) : undefined,
                description: `Top up ${shortfall.accountName} for ${shortfall.name}`,
              })
            }
            prefs.setActiveTab('ledger')
            nav.setAutoOpenLedgerAdd(true)
            nav.setAutoOpenLedgerTxType('transfer')
          }}
          onNavigateToRecurring={nav.handleNavigateToRecurring}
        />
      )}

      {prefs.activeTab === 'reports' && (
        <ReportsView
          dashboardData={financial.optimisticDashboardData}
          section={sectionId as InsightsSection}
          transactions={financial.allTransactions}
          recurringPayments={financial.allRecurringPayments}
          wishlist={financial.allWishlist}
          savingsGoals={financial.allSavingsGoals}
          hideBalanceAmounts={false}
          onNavigate={prefs.setActiveTab}
          onNavigateToAccounts={nav.handleNavigateToAccounts}
          onNavigateToLedger={nav.handleNavigateToLedger}
          isCurrentCycle={isCurrentCycle}
          isSwitchingCycle={nav.isSwitchingCycle}
          highlightedSection={nav.highlightedReportSection}
          highlightedCategory={nav.highlightedReportCategory}
          onClearHighlightedSection={nav.clearHighlightedReportSection}
          onViewCycleSummary={cycleSummary.openManual}
          onExplainWithAi={onExplainWithAi
            ? cycleKey => onExplainWithAi({
              surface: 'reports',
              preset: 'report-review',
              cycleKey,
            }, 'Explain this cycle')
            : undefined}
        />
      )}

      {(prefs.activeTab === 'settings' || prefs.activeTab === 'budget' || prefs.activeTab === 'accounts') && (
        <AuthenticatedSettingsRoute
          key={prefs.activeTab}
          scope={prefs.activeTab === 'budget' ? 'budget' : prefs.activeTab === 'accounts' ? 'accounts' : 'settings'}
          investmentAllocation={investmentAllocation}
          prefs={prefs}
          financial={financial}
          nav={nav}
          session={session}
          dialogs={dialogs}
          push={push}
          todayDashboardData={todayDashboardData}
          bucketPending={isWishlistCycleStale || !todayDashboardData?.activeRecurringPayments ? undefined : pendingBucketDeductions}
          handleSetTheme={handleSetTheme}
          handleToggleHideSensitive={handleToggleHideSensitive}
          hasPendingLocalChanges={hasPendingLocalChanges}
          unsyncedChangeCount={unsyncedChangeCount}
          draftCount={draftCount}
        />
      )}

      {prefs.activeTab === 'recurring' && (
        <RecurringPaymentsView 
          payments={financial.allRecurringPayments}
          accounts={financial.allAccounts}
          activeRecurringPayments={financial.optimisticDashboardData?.activeRecurringPayments || []}
          transactions={financial.allTransactions}
          selectedMonth={nav.selectedMonth}
          selectedYear={nav.selectedYear}
          cycleDay={financial.optimisticDashboardData?.setting?.cycleDay || 28}
          bucketContext={todayDashboardData?.categories && todayDashboardData.activeRecurringPayments ? {
            categories: todayDashboardData.categories,
            savingsGoals: financial.allSavingsGoals,
            reservedBills: pendingBucketDeductions,
            activeRecurringPayments: todayDashboardData.activeRecurringPayments,
            targetStabilityFund: financial.optimisticDashboardData?.setting?.targetStabilityFund ?? 10000,
          } : undefined}
          onAddPayment={financial.handleAddPayment}
          onToggleActive={financial.handleToggleActive}
          onDeletePayment={financial.requestDeletePayment}
          onUpdatePayment={financial.handleUpdatePayment}
          categories={financial.allCategories}
          autoOpenAddForm={nav.autoOpenSubscriptionAdd}
          onResetAutoOpen={() => nav.setAutoOpenSubscriptionAdd(false)}
          isSwitchingCycle={nav.isSwitchingCycle}
          highlightedRecurringId={nav.highlightedRecurringId}
          onClearHighlightedRecurring={nav.clearHighlightedRecurring}
          highlightedLoanId={nav.highlightedLoanId}
          onClearHighlightedLoan={nav.clearHighlightedLoan}
          onNavigateToLoan={nav.handleNavigateToLoan}
          globalPushEnabled={push.billRemindersEnabled || push.otherDevicesBillReminders}
          thisDevicePushEnabled={push.billRemindersEnabled}
          onUpdateReminder={financial.handleUpdateReminder}
          onUndoSkip={financial.handleUndoSkip}
          onPayEarly={financial.handlePayEarly}
          loans={financial.allLoans}
          onAddLoan={financial.handleAddLoan}
          onUpdateLoan={financial.handleUpdateLoan}
          onRequestDeleteLoan={financial.requestDeleteLoan}
          onAdvanceRepayment={financial.handleAdvanceRepayment}
          onFullSettlement={financial.handleFullSettlement}
          onUndoRepayment={financial.handleUndoRepayment}
          loanLoadStatus={financial.loanLoadStatus}
          hasLoadedLoans={financial.hasLoadedLoans}
          onLoadLoans={financial.loadLoans}
          onExplainLoan={onExplainWithAi
            ? loan => onExplainWithAi({
              surface: 'recurring',
              preset: 'loan-explain',
              loanId: loan.id,
            }, 'Explain this loan')
            : undefined}
          aiDraft={aiRouter.state.aiRecurringDraft}
          aiEditDraft={aiRouter.state.aiRecurringEditDraft}
          onAiDraftConsumed={() => aiRouter.dispatch({ aiRecurringDraft: null })}
          onAiEditDraftConsumed={() => aiRouter.dispatch({ aiRecurringEditDraft: null })}
        />
      )}

      {prefs.activeTab === 'ledger' && (
        <LedgerView 
          maskFinancialFigures={prefs.maskPassiveFinancialFigures}
          transactions={financial.allTransactions}
          accounts={financial.allAccounts}
          autocompleteSuggestions={financial.autocompleteSuggestions}
          onAddTransaction={async (tx, documents, options) => {
            let deferredTab: AppTab | null = null
            const draftId = await financial.handleAddTransaction(tx, tab => { deferredTab = tab }, documents)
            if (deferredTab && !options?.addAnother) {
              deferTabChange(prefs.setActiveTab, deferredTab)
            }
            return draftId
          }}
          onDeleteTransaction={financial.handleDeleteTransaction}
          onUpdateTransaction={financial.handleUpdateTransaction}
          activeSyncId={financial.activeTransactionSyncIds[0] ?? null}
          activeSyncIds={financial.activeTransactionSyncIds}
          onOutsideCycleSave={date => handleOutsideCycleSave([date])}
          categories={financial.allCategories}
          selectedMonth={nav.selectedMonth}
          selectedYear={nav.selectedYear}
          isCurrentCycle={isCurrentCycle}
          cycleDay={financial.optimisticDashboardData?.setting?.cycleDay || 28}
          incomingCategory={nav.ledgerIncomingFilters[0] || null}
          incomingFilters={nav.ledgerIncomingFilters}
          incomingSearch={nav.ledgerIncomingSearch}
          incomingSearchMode={nav.ledgerIncomingSearchMode}
          incomingStartDate={nav.ledgerIncomingStartDate}
          incomingEndDate={nav.ledgerIncomingEndDate}
          incomingMinAmount={nav.ledgerIncomingMinAmount}
          incomingMaxAmount={nav.ledgerIncomingMaxAmount}
          incomingRecurringFilter={nav.ledgerIncomingRecurringFilter}
          incomingWishlistFilter={nav.ledgerIncomingWishlistFilter}
          incomingReloadFilter={nav.ledgerIncomingReloadFilter}
          incomingAccountIds={nav.ledgerIncomingAccountIds}
          incomingTxType={nav.ledgerIncomingTxType}
          highlightedTxId={nav.highlightedTxId}
          onClearIncomingFilters={nav.clearIncomingFilters}
          onClearHighlightedTx={nav.clearHighlightedTx}
          showAllCycles={nav.ledgerShowAllCycles}
          onShowAllCyclesChange={nav.setLedgerShowAllCycles}
          cyclesRange={nav.ledgerCyclesRange}
          preferredPageSize={prefs.ledgerPageSize}
          preferredSortOrder={prefs.ledgerSortOrder}
          onPreferredPageSizeChange={prefs.setLedgerPageSize}
          onPreferredSortOrderChange={prefs.setLedgerSortOrder}
          onRouteStateChange={nav.syncLedgerRouteState}
          ledgerSummaries={financial.optimisticDashboardData?.categories}
          transactionFormLedgerSummaries={todayDashboardData?.categories}
          transactionFormLedgerSummariesLoading={isCurrentCycleLoading}
          savingsGoals={financial.allSavingsGoals}
          reservedBills={pendingBucketDeductions}
          activeRecurringPayments={todayDashboardData?.activeRecurringPayments}
          autoOpenAddForm={nav.autoOpenLedgerAdd}
          autoOpenTxType={nav.autoOpenLedgerTxType}
          autoOpenPrefill={nav.autoOpenLedgerPrefill}
          onResetAutoOpen={() => {
            nav.setAutoOpenLedgerAdd(false)
            nav.setAutoOpenLedgerTxType(null)
            nav.setAutoOpenLedgerPrefill(null)
          }}
          stabilityBalance={todayDashboardData?.categories?.find(c => c.name === 'Stability')?.remaining ?? 0}
          isSwitchingCycle={nav.isSwitchingCycle}
          stabilityTarget={financial.optimisticDashboardData?.setting?.targetStabilityFund ?? 10000}
          essentialsAlloc={financial.optimisticDashboardData?.setting?.essentialsAlloc ?? 0.5}
          growthAlloc={financial.optimisticDashboardData?.setting?.growthAlloc ?? 0.25}
          stabilityAlloc={financial.optimisticDashboardData?.setting?.stabilityAlloc ?? 0.15}
          rewardsAlloc={financial.optimisticDashboardData?.setting?.rewardsAlloc ?? 0.1}
          stabilityOverflowRedirect={financial.optimisticDashboardData?.setting?.stabilityOverflowRedirect}
          stabilityTopUpContext={stabilityTopUpContext}
          onFetchPagedTransactions={apiClient.fetchPagedTransactions}
          onFetchTransactionById={apiClient.fetchTransactionById}
          onLoadStagedDocumentChanges={financial.loadStagedTransactionDocumentChanges}
          onExportTransactions={apiClient.exportTransactionsCsv}
          onShowAlert={alert}
          onStartEditPending={financial.setEditingPendingId}
          receiptScanDraft={activeReceiptScanDraft}
          onReceiptScanStarted={handleReceiptScanStarted}
          onReceiptScanCleared={clearReceiptScanJob}
          onReviewReceiptScan={() => nav.setAutoOpenLedgerAdd(true)}
          onAddFormOpenChange={setIsLedgerAddOpen}
          activeScanJobIds={receiptScanJobIds}
          failedScanJob={failedScanJob}
          autoOpenReceiptSplit={nav.autoOpenReceiptSplit}
          onResetAutoOpenReceiptSplit={() => nav.setAutoOpenReceiptSplit(false)}
          receiptSplitDraft={activeReceiptSplitDraft}
          onReviewReceiptSplit={() => nav.setAutoOpenReceiptSplit(true)}
          failedReceiptSplitJob={failedReceiptSplitJob}
          onReceiptSplitStarted={handleReceiptSplitStarted}
          onReceiptSplitCleared={clearReceiptSplitJob}
          onReceiptSplitReviewReleased={releaseReceiptSplitReview}
          onReceiptSplitOpenChange={setIsReceiptSplitOpen}
          aiEditDraft={aiRouter.state.aiLedgerEditDraft}
          aiExportRequest={aiRouter.state.aiLedgerExportRequest}
          onAiEditDraftConsumed={() => aiRouter.dispatch({ aiLedgerEditDraft: null })}
          onAiExportRequestConsumed={() => aiRouter.dispatch({ aiLedgerExportRequest: null })}
        />
      )}

      {prefs.activeTab === 'wishlist' && (
        <CommitmentsRewardsView
          wishlist={financial.allWishlist}
          savingsGoals={financial.allSavingsGoals}
          accounts={financial.allAccounts}
          rewardsBalance={wishlistRewardsBalance}
          pendingRewardsDeduction={wishlistPendingRewardsDeduction}
          rewardsTarget={wishlistDashboardData?.categories?.find(c => c.name === 'Rewards')?.target ?? 400}
          bucketBalances={{
            Essentials: wishlistDashboardData?.categories?.find(c => c.name === 'Essentials')?.remaining ?? 0,
            Growth: wishlistDashboardData?.categories?.find(c => c.name === 'Growth')?.remaining ?? 0,
            Stability: wishlistDashboardData?.categories?.find(c => c.name === 'Stability')?.remaining ?? 0,
            Rewards: wishlistRewardsBalance,
          }}
          pendingBucketDeductions={pendingBucketDeductions}
          pastThreeMonthsRewardsAverage={wishlistDashboardData?.stats?.pastThreeMonthsRewardsAverage ?? 0}
          hasRewardsHistory={wishlistDashboardData?.stats?.hasRewardsHistory ?? false}
          onAddItem={financial.handleAddWishlistItem}
          onUpdateItem={financial.handleUpdateWishlistItem}
          onDeleteItem={financial.requestDeleteWishlistItem}
          onPurchaseItem={financial.handlePurchaseWishlistItem}
          onAddGoal={financial.handleAddSavingsGoal}
          onUpdateGoal={financial.handleUpdateSavingsGoal}
          onDeleteGoal={financial.requestDeleteSavingsGoal}
          onCompleteGoal={financial.requestCompleteSavingsGoal}
          onContributeToGoal={financial.handleContributeToSavingsGoal}
          onRecordGoalInterest={financial.handleRecordGoalInterest}
          onFundGoalsForCycle={financial.handleFundSavingsGoalsForCycle}
          isOffline={financial.isOffline}
          autoOpenAddModal={nav.autoOpenWishlistAdd}
          onResetAutoOpen={() => nav.setAutoOpenWishlistAdd(false)}
          onNavigateToLedger={nav.handleNavigateToLedger}
          cycleDay={wishlistDashboardData?.setting?.cycleDay || 28}
          isSwitchingCycle={isWishlistCycleStale}
          highlightedCommitmentId={nav.highlightedCommitmentId}
          highlightedRewardId={nav.highlightedRewardId}
          onClearHighlightedCommitment={nav.clearHighlightedCommitment}
          onClearHighlightedReward={nav.clearHighlightedReward}
          onStartEditPending={financial.setEditingPendingId}
          aiDraft={aiRouter.state.aiWishlistDraft}
          aiEditDraft={aiRouter.state.aiWishlistEditDraft}
          onAiDraftConsumed={() => aiRouter.dispatch({ aiWishlistDraft: null })}
          onAiEditDraftConsumed={() => aiRouter.dispatch({ aiWishlistEditDraft: null })}
          aiSavingsGoalDraft={aiRouter.state.aiSavingsGoalDraft}
          aiSavingsGoalEditDraft={aiRouter.state.aiSavingsGoalEditDraft}
          onAiSavingsGoalDraftConsumed={() => aiRouter.dispatch({ aiSavingsGoalDraft: null })}
          onAiSavingsGoalEditDraftConsumed={() => aiRouter.dispatch({ aiSavingsGoalEditDraft: null })}
          onExplainWithAi={onExplainWithAi
            ? () => onExplainWithAi({
              surface: 'wishlist',
              preset: 'rewards-plan',
            }, 'Explain my plan')
            : undefined}
        />
      )}

      {prefs.activeTab === 'drafts' && (
        <DraftStagingView 
          draftTransactions={financial.draftTransactions}
          highlightedDraftId={nav.highlightedDraftId}
          onClearHighlightedDraft={nav.clearHighlightedDraft}
          categories={financial.allCategories}
          onUpdateDraftTransaction={financial.handleUpdateDraftTransaction}
          onLoadDraftDocumentChanges={financial.loadDraftTransactionDocumentChanges}
          onCountDraftDocuments={financial.countDraftTransactionDocuments}
          onDeleteDraftTransaction={financial.requestDeleteDraftTransaction}
          onReorderDraftTransactions={financial.setDraftTransactions}
          onSyncDraftBatch={async () => handleOutsideCycleSave(await financial.handleSyncDraftBatch())}
          hideSensitive={prefs.hideSensitive}
          sensitivePreferenceStatus={prefs.sensitivePreferenceStatus}
          currency={financial.optimisticDashboardData?.setting?.currency || 'USD'}
          onCancel={() => prefs.setActiveTab('ledger')}
          onAddAnother={() => {
            prefs.setActiveTab('ledger')
            nav.setAutoOpenLedgerAdd(true)
          }}
          editorProps={{
            autocompleteSuggestions: financial.autocompleteSuggestions,
            transactions: financial.allTransactions,
            accounts: financial.allAccounts,
            essentialsAlloc: financial.optimisticDashboardData?.setting?.essentialsAlloc ?? 0.5,
            growthAlloc: financial.optimisticDashboardData?.setting?.growthAlloc ?? 0.25,
            stabilityAlloc: financial.optimisticDashboardData?.setting?.stabilityAlloc ?? 0.15,
            rewardsAlloc: financial.optimisticDashboardData?.setting?.rewardsAlloc ?? 0.1,
            cycleDay: financial.optimisticDashboardData?.setting?.cycleDay || 28,
            selectedMonth: nav.selectedMonth,
            selectedYear: nav.selectedYear,
            // Like the Ledger's own form: what the buckets hold today, whichever cycle is on screen.
            stabilityBalance: todayDashboardData?.categories?.find(c => c.name === 'Stability')?.remaining ?? 0,
            ledgerSummaries: todayDashboardData?.categories,
            ledgerSummariesLoading: isCurrentCycleLoading,
            savingsGoals: financial.allSavingsGoals,
            reservedBills: pendingBucketDeductions,
            activeRecurringPayments: todayDashboardData?.activeRecurringPayments,
            stabilityTarget: financial.optimisticDashboardData?.setting?.targetStabilityFund ?? 10000,
            stabilityOverflowRedirect: financial.optimisticDashboardData?.setting?.stabilityOverflowRedirect || '',
            stabilityTopUpContext,
            onAddFormOpenChange: setIsLedgerAddOpen,
            receiptScanDraft: activeReceiptScanDraft,
            onReceiptScanStarted: handleReceiptScanStarted,
            onReceiptScanCleared: clearReceiptScanJob,
            activeScanJobIds: receiptScanJobIds,
            failedScanJob,
            onShowAlert: alert,
            receiptSplitDraft: activeReceiptSplitDraft,
            failedReceiptSplitJob,
            onReceiptSplitStarted: handleReceiptSplitStarted,
            onReceiptSplitCleared: clearReceiptSplitJob,
            onReceiptSplitReviewReleased: releaseReceiptSplitReview,
            onReceiptSplitOpenChange: setIsReceiptSplitOpen,
          }}
        />
      )}

      {prefs.activeTab === 'investments' && (
        <InvestmentsView
          onNavigate={prefs.setActiveTab}
          autoOpenAddForm={autoOpenInvestmentAdd}
          onResetAutoOpen={() => setAutoOpenInvestmentAdd(false)}
          onAddFormOpenChange={setIsInvestmentAddOpen}
          investmentScanDraft={activeInvestmentScanDraft}
          failedScanJob={failedInvestmentScanJob}
          activeScanJobIds={investmentScanJobIds}
          onInvestmentScanStarted={handleInvestmentScanStarted}
          onInvestmentScanCleared={clearInvestmentScanJob}
          onExplainWithAi={onExplainWithAi
            ? range => onExplainWithAi({
              surface: 'investments',
              preset: 'investment-explain',
              investmentRange: range,
            }, 'Explain my portfolio')
            : undefined}
        />
      )}

      {prefs.activeTab === 'documents' && (
        <DocumentsView onNavigateToTransaction={openLinkedVaultTransaction} />
      )}

      {prefs.activeTab === 'forecast' && (
        <ForecastView
          account={session.username}
          spendingInsights={todayDashboardData?.todayPlanInsights}
          cycleDay={cycleDay}
        />
      )}

      {prefs.activeTab === 'stability' && (
        <EmergencyFundView
          recovery={todayDashboardData?.stabilityRecovery}
          stabilityAlloc={todayDashboardData?.setting?.stabilityAlloc ?? 0.15}
          overflowRedirect={todayDashboardData?.setting?.stabilityOverflowRedirect}
          currency={todayDashboardData?.setting?.currency || 'USD'}
          hideSensitive={prefs.hideSensitive}
          isLoading={isCurrentCycleLoading || !todayDashboardData}
          onPutBack={amount => {
            nav.setAutoOpenLedgerPrefill({
              transactionType: 'transfer',
              transferTarget: 'Stability',
              // Masked figures stay out of the form too; the reader types the amount.
              amount: amount > 0 && !prefs.hideSensitive ? amount.toFixed(2) : undefined,
              description: 'Put back into Stability fund',
            })
            nav.setAutoOpenLedgerTxType('transfer')
            nav.setAutoOpenLedgerAdd(true)
            prefs.setActiveTab('ledger')
          }}
          onOpenTransaction={withdrawal => void openLinkedVaultTransaction(
            withdrawal.transactionId,
            'This withdrawal could not be opened. It may have been deleted.',
          )}
          onViewMovements={fromDate => nav.handleNavigateToLedger({
            category: 'Stability',
            startDate: fromDate,
            endDate: financialDate(),
            showAllCycles: true,
            range: 'all',
          })}
          onEditRules={() => prefs.setActiveTab('budget')}
        />
      )}
    </div>
    </Suspense>
    </div>
  )
}
