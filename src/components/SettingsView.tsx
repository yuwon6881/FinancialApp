import React from 'react'
import { PageHeader } from './ui/PageHeader'
import type {
  CategoryFlowType,
  DashboardData,
  LedgerAccount,
  SavingsGoal,
  PushChannel,
  RecurringPayment,
  Transaction,
  TransactionCategory,
  InvestmentAllocationOverview,
} from '../types'
import type { CategoryCleanupSuggestion } from '../lib/api'
import type { ToastTone } from './ui/ToastViewport'
import type { PushBusyAction } from '../app/usePushNotifications'
import { useAppContext } from '../contexts/AppContext'
import { useSettingsView } from './settings/view/useSettingsView'
import type { RequestDeleteCategoryOptions } from '../app/financialData/categoryActions'
import { isSpendingGuideCategory, isSystemCategoryName } from '../lib/categoryFlow'
import { AccountsSkeleton } from './settings/accounts/AccountsSkeleton'
import type { SensitivePreferenceStatus } from '../app/useAppPreferences'
import { APP_LOCATION_CHANGED_EVENT, navigateToAppTab, updateAppSearch } from '../lib/appLocation'
import { SettingsTabs } from './settings/SettingsTabs'
import { SETTINGS_TABS_BY_SCOPE, type SettingsScope, type SettingsTabId } from './settings/settingsScopes'
import type { LedgerAccountInput } from '../app/financialData/accountActions'
import type { LedgerAccountReconcileInput } from '../lib/api/accounts'
import type { SavingsGoalFundingBucket } from '../types'
import { FinancialModelTab } from './settings/FinancialModelTab'
import { CategoriesPreferencesTab } from './settings/CategoriesPreferencesTab'
import { TwoFactorSection } from './TwoFactorSection'
import { ChangePasswordSection } from './ChangePasswordSection'
import { ActiveDevicesSection } from './settings/ActiveDevicesSection'
import { PersonalApiTokensSection } from './settings/PersonalApiTokensSection'
import { FingerprintSection } from './settings/FingerprintSection'
import { InvestmentPlanSection } from './settings/InvestmentPlanSection'
import { useIsDenseContent } from '../lib/breakpoints'
import { cn } from '../lib/utils'
import { lazyScreen } from '../lib/lazyScreen'

const AccountsSection = lazyScreen(() => import('./settings/accounts/AccountsSection').then(m => ({ default: m.AccountsSection })))

/**
 * The `section` value each tab is addressed by, matching what the navigation rail links to.
 * Preferences is not `model`: that is the old name of the budget rules, so refreshing Settings
 * under it reopened Plan › Budget.
 */
const SECTION_BY_SETTINGS_TAB: Record<SettingsTabId, string> = {
  'financial-model': 'preferences',
  'investment-plan': 'investment-plan',
  'categories-preferences': 'categories',
  accounts: 'accounts',
  security: 'security',
}

interface SettingsViewProps {
  /** Which surface this is: Settings, Plan › Budget or Wealth › Accounts. */
  scope?: SettingsScope
  investmentAllocation?: InvestmentAllocationOverview | null
  dashboardData: DashboardData | null
  /**
   * The cycle today falls in, whichever cycle is being viewed. Supplies the figures Budget calls
   * "this cycle"; null while it is still loading. Defaults to `dashboardData`.
   */
  currentCycleDashboard?: DashboardData | null
  categoriesList: TransactionCategory[]
  darkMode?: boolean
  themePreference?: boolean | null
  onSetTheme?: (value: boolean | null) => void
  hideSensitive?: boolean
  sensitivePreferenceStatus?: SensitivePreferenceStatus
  onToggleHideSensitive?: () => void
  onUpdateSettings: (settings: {
    targetStabilityFund: number
    essentialsAlloc: number
    growthAlloc: number
    stabilityAlloc: number
    rewardsAlloc: number
    cycleDay: number
    currency?: string
    stabilityOverflowRedirect?: string
  }) => void
  onAddCategory: (category: Omit<TransactionCategory, 'id'>) => void
  onUpdateCategoryCycleLimit: (id: string, cycleLimit: number | null) => void
  onUpdateCategoryType?: (id: string, type: CategoryFlowType) => void
  onDeleteCategory: (id: string, options: RequestDeleteCategoryOptions) => void | Promise<void>
  onApplyCategoryCleanupSuggestion?: (suggestion: CategoryCleanupSuggestion, targetCategoryOverride?: string) => Promise<void> | void
  savingsGoals?: SavingsGoal[]
  accounts?: LedgerAccount[]
  recurringPayments?: RecurringPayment[]
  highlightedAccountId?: string | null
  onClearHighlightedAccount?: () => void
  onAddAccount?: (input: LedgerAccountInput) => Promise<void> | void
  onUpdateAccount?: (id: string, input: LedgerAccountInput) => Promise<void> | void
  onRequestDeleteAccount?: (id: string) => void
  onReconcileAccounts?: (input: LedgerAccountReconcileInput) => boolean | void
  onSettleCard?: (transactions: Array<Omit<Transaction, 'id'>>) => void
  bucketPending?: Record<SavingsGoalFundingBucket, number>
  activeSyncId?: string | null
  activeSyncIds?: string[]
  deletingId?: string | null
  onToast?: (message: string, title?: string, tone?: ToastTone) => void
  onNavigateToLedger?: (options: any) => void
  onClearLocalFinancialData?: () => void
  pushSupported?: boolean
  pushLoading?: boolean
  /** Which push switch is mid-flight, so only that row shows a busy state. */
  pushBusyAction?: PushBusyAction
  pushGuidance?: string | null
  pushStatusUnavailable?: boolean
  onRetryPushStatus?: () => void
  /** This device's own opt-in, per kind. Never an account-wide flag — see NotificationsCard. */
  billRemindersEnabled?: boolean
  categoryAlertsEnabled?: boolean
  otherDevicesBillReminders?: boolean
  otherDevicesCategoryAlerts?: boolean
  onToggleChannel?: (channel: PushChannel, checked: boolean) => void
  /** Rises per server-confirmed enrolment change; the devices roster re-reads on it. */
  pushEnrolmentRevision?: number
  onPushDevicesChanged?: () => void
}

export const SettingsView: React.FC<SettingsViewProps> = (props) => {
  const app = useAppContext()
  const darkMode = props.darkMode ?? app.darkMode
  const hideSensitive = props.hideSensitive ?? app.hideSensitive
  const activeSyncId = props.activeSyncId ?? app.activeSyncId
  const activeSyncIds = props.activeSyncIds
    ?? (props.activeSyncId !== undefined
      ? (props.activeSyncId ? [props.activeSyncId] : [])
      : (app.activeSyncIds?.length ? app.activeSyncIds : (app.activeSyncId ? [app.activeSyncId] : [])))
  const deletingId = props.deletingId ?? app.deletingId
  const onToast = props.onToast ?? app.showToast
  const syncIds = activeSyncIds.length > 0 ? activeSyncIds : activeSyncId ? [activeSyncId] : []
  const settingsOperation = [...(app.operations ?? [])].reverse().find(operation =>
    operation.entity === 'settings' && operation.type === 'update' && operation.targetId === 'settings')
  const darkModeOperation = [...(app.operations ?? [])].reverse().find(operation =>
    operation.entity === 'settings' && operation.type === 'update' && operation.targetId === 'darkMode')
  const hideSensitiveOperation = [...(app.operations ?? [])].reverse().find(operation =>
    operation.entity === 'settings' && operation.type === 'update' && operation.targetId === 'hideSensitive')
  const settingsSyncing = syncIds.includes('settings')
  const settingsPending = Boolean(settingsOperation && !settingsOperation.isCompleted && !settingsSyncing)
  const darkModeSyncing = syncIds.includes('darkMode')
  const darkModePending = Boolean(darkModeOperation && !darkModeOperation.isCompleted && !darkModeSyncing)
  const hideSensitiveSyncing = syncIds.includes('hideSensitive')
  const hideSensitivePending = Boolean(hideSensitiveOperation && !hideSensitiveOperation.isCompleted && !hideSensitiveSyncing)

  const scope = props.scope ?? 'settings'
  const cycleFigures = props.currentCycleDashboard === undefined ? props.dashboardData : props.currentCycleDashboard
  const view = useSettingsView({
    ...props,
    darkMode,
    hideSensitive,
    activeSyncId,
    activeSyncIds,
    deletingId,
    onToast,
    loadCategoryUsage: scope === 'budget',
  })

  const hasSpendingGuides = React.useMemo(
    () => (props.categoriesList || []).some((category: TransactionCategory) =>
      typeof category.cycleLimit === 'number' && category.cycleLimit > 0
      && !isSystemCategoryName(category.name)
      && isSpendingGuideCategory(category)),
    [props.categoriesList])

  // Settings proper is a two-pane page once there is room for both: its sections down the side,
  // the open one beside them. Budget and Accounts keep their tabs across the top.
  const isDense = useIsDenseContent()
  const twoPane = scope === 'settings' && isDense
  const allowedTabs = React.useMemo(() => SETTINGS_TABS_BY_SCOPE[scope].map(([id]) => id), [scope])
  const fitScope = React.useCallback(
    (tab: SettingsTabId): SettingsTabId => (allowedTabs.includes(tab) ? tab : allowedTabs[0]),
    [allowedTabs],
  )

  const [activeTab, setActiveTab] = React.useState<SettingsTabId>(() => {
    if (props.highlightedAccountId) return fitScope('accounts')
    if (typeof window !== 'undefined') {
      const search = window.location.search
      const hash = window.location.hash
      if (search.includes('investment-plan') || hash.includes('investment-plan') || search.includes('section=investment-plan')) return fitScope('investment-plan')
      if (search.includes('category') || search.includes('limits') || hash.includes('category') || hash.includes('limits') || search.includes('section=categories')) {
        return fitScope('categories-preferences')
      }
      if (search.includes('account') || hash.includes('account') || search.includes('section=accounts')) return fitScope('accounts')
      if (search.includes('security') || hash.includes('security') || search.includes('section=security')) return fitScope('security')
    }
    return fitScope('financial-model')
  })

  const [sessionsRevision, setSessionsRevision] = React.useState(0)
  const noteSessionsRevoked = () => setSessionsRevision(value => value + 1)

  // A tab pressed on this page writes the address itself, so the limits card must not be scrolled
  // to as if the reader had arrived from a link. Set synchronously before the address changes,
  // which dispatches the location event in the same call.
  const cameFromTabPress = React.useRef(false)

  const handleTabChange = React.useCallback((nextTab: SettingsTabId) => {
    if (nextTab !== 'accounts' && props.highlightedAccountId) props.onClearHighlightedAccount?.()
    setActiveTab(nextTab)
    cameFromTabPress.current = true
    // Every section is linkable, so the address follows the tab rather than lagging a section
    // behind it.
    updateAppSearch({ section: scope === 'budget' && nextTab === 'financial-model' ? 'rules' : SECTION_BY_SETTINGS_TAB[nextTab] })
    cameFromTabPress.current = false
  }, [props, scope])

  React.useEffect(() => {
    const syncFromLocation = () => {
      if (props.highlightedAccountId) {
        setActiveTab(fitScope('accounts'))
        return
      }
      const search = window.location.search
      const hash = window.location.hash
      if (search.includes('investment-plan') || hash.includes('investment-plan') || search.includes('section=investment-plan')) {
        setActiveTab(fitScope('investment-plan'))
      } else if (search.includes('category') || search.includes('limits') || hash.includes('category') || hash.includes('limits') || search.includes('section=categories')) {
        setActiveTab(fitScope('categories-preferences'))
        if (cameFromTabPress.current) return
        requestAnimationFrame(() => {
          const el = document.getElementById('category-limits-card')
          if (el) {
            const rect = el.getBoundingClientRect()
            if (rect.top > window.innerHeight || rect.top < 0) {
              el.scrollIntoView({ behavior: 'auto', block: 'start' })
            }
          }
        })
      } else if (search.includes('account') || hash.includes('account') || search.includes('section=accounts')) {
        setActiveTab(fitScope('accounts'))
      } else if (search.includes('security') || hash.includes('security') || search.includes('section=security')) {
        setActiveTab(fitScope('security'))
      } else if (/section=(?:preferences|notifications|model|rules)\b/.test(search) || search.includes('financial-model')) {
        setActiveTab(fitScope('financial-model'))
      }
    }
    window.addEventListener(APP_LOCATION_CHANGED_EVENT, syncFromLocation)
    window.addEventListener('popstate', syncFromLocation)
    return () => {
      window.removeEventListener(APP_LOCATION_CHANGED_EVENT, syncFromLocation)
      window.removeEventListener('popstate', syncFromLocation)
    }
  }, [props.highlightedAccountId, fitScope])

  // Search can name Notifications, which sits under App Preferences on a phone. Next frame, so it
  // follows the jump to the top that every change of page makes.
  React.useEffect(() => {
    const showNotifications = () => {
      if (scope !== 'settings' || !window.location.search.includes('section=notifications')) return
      requestAnimationFrame(() => {
        document.getElementById('settings-notifications-heading')?.scrollIntoView({ block: 'center' })
      })
    }
    showNotifications()
    window.addEventListener(APP_LOCATION_CHANGED_EVENT, showNotifications)
    return () => window.removeEventListener(APP_LOCATION_CHANGED_EVENT, showNotifications)
  }, [scope])

  return (
    <div className="w-full min-w-0 space-y-6">
      <PageHeader
        title={scope === 'budget' ? 'Budget' : scope === 'accounts' ? 'Accounts' : 'Settings'}
        description={scope === 'budget'
          ? 'How each pay is split, and how much each category may spend in a cycle.'
          : scope === 'accounts'
            ? 'Where your money is held, bucket by bucket.'
            : undefined}
      />

      <div className={cn(twoPane ? 'grid grid-cols-[15rem_minmax(0,1fr)] items-start gap-8' : 'space-y-6')}>
      <SettingsTabs scope={scope} activeTab={activeTab} onChange={handleTabChange} vertical={twoPane} />

      <div className="min-w-0 space-y-6">
      {activeTab === 'financial-model' && (
        <FinancialModelTab
          view={view}
          hideSensitive={hideSensitive}
          settingsSyncing={settingsSyncing}
          settingsPending={settingsPending}
          darkMode={darkMode}
          themePreference={props.themePreference}
          onSetTheme={props.onSetTheme}
          darkModeSyncing={darkModeSyncing}
          darkModePending={darkModePending}
          hideSensitiveSyncing={hideSensitiveSyncing}
          hideSensitivePending={hideSensitivePending}
          sensitivePreferenceStatus={props.sensitivePreferenceStatus}
          onToggleHideSensitive={props.onToggleHideSensitive}
          onClearLocalFinancialData={props.onClearLocalFinancialData}
          pushSupported={props.pushSupported}
          pushLoading={props.pushLoading}
          pushBusyAction={props.pushBusyAction}
          pushGuidance={props.pushGuidance}
          pushStatusUnavailable={props.pushStatusUnavailable}
          onRetryPushStatus={props.onRetryPushStatus}
          billRemindersEnabled={props.billRemindersEnabled}
          categoryAlertsEnabled={props.categoryAlertsEnabled}
          otherDevicesBillReminders={props.otherDevicesBillReminders}
          otherDevicesCategoryAlerts={props.otherDevicesCategoryAlerts}
          onToggleChannel={props.onToggleChannel}
          pushEnrolmentRevision={props.pushEnrolmentRevision}
          onPushDevicesChanged={props.onPushDevicesChanged}
          hasSpendingGuides={hasSpendingGuides}
          onNavigateToCategoryLimits={() => navigateToAppTab('budget', { search: { section: 'categories' } })}
          part={scope === 'budget' ? 'plan' : 'preferences'}
          dashboardData={cycleFigures}
        />
      )}

      {activeTab === 'investment-plan' && (
        <InvestmentPlanSection initialOverview={props.investmentAllocation} />
      )}

      {activeTab === 'categories-preferences' && (
        <CategoriesPreferencesTab
          view={view}
          categoriesList={props.categoriesList}
          hideSensitive={hideSensitive}
          activeSyncId={activeSyncId}
          activeSyncIds={activeSyncIds}
          dashboardData={cycleFigures}
          onAddCategory={props.onAddCategory}
          onUpdateCategoryCycleLimit={props.onUpdateCategoryCycleLimit}
          onUpdateCategoryType={props.onUpdateCategoryType}
          onApplyCategoryCleanupSuggestion={props.onApplyCategoryCleanupSuggestion}
          onNavigateToLedger={props.onNavigateToLedger}
        />
      )}

      {activeTab === 'accounts' && (
        <React.Suspense fallback={<AccountsSkeleton />}>
          <AccountsSection
            accounts={props.accounts ?? []}
            savingsGoals={props.savingsGoals}
            bucketPending={props.bucketPending}
            recurringPayments={props.recurringPayments}
            currency={view.activeSettings.currency || 'USD'}
            cycleDay={view.activeSettings.cycleDay}
            hideSensitive={hideSensitive}
            activeSyncId={activeSyncId}
            activeSyncIds={activeSyncIds}
            deletingId={deletingId}
            disabled={hideSensitive}
            highlightedAccountId={props.highlightedAccountId}
            onClearHighlightedAccount={props.onClearHighlightedAccount}
            onAddAccount={input => props.onAddAccount?.(input)}
            onUpdateAccount={(id, input) => props.onUpdateAccount?.(id, input)}
            onRequestDeleteAccount={id => props.onRequestDeleteAccount?.(id)}
            onReconcileAccounts={input => props.onReconcileAccounts?.(input)}
            categories={props.categoriesList || []}
            onSettleCard={props.onSettleCard}
            stabilityTarget={cycleFigures?.setting?.targetStabilityFund}
          />
        </React.Suspense>
      )}

      {/* Disclosures in two columns that grow on their own. In one grid, a row took the
          height of its taller card, so opening Active Devices stretched a closed Two-Factor card
          beside it into a tall empty panel. Closed, every header is the same height, so the two
          columns still line up; open, only the column holding the open panel grows. Sign-in (devices,
          password) reads first, then the second factors. */}
      {activeTab === 'security' && (
        <div id="settings-panel-security" role="tabpanel" aria-labelledby="settings-tab-security" className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
          <div className="flex min-w-0 flex-col gap-6">
            <ActiveDevicesSection revision={sessionsRevision} />
            <ChangePasswordSection hideSensitive={hideSensitive} onSessionsRevoked={noteSessionsRevoked} />
            <PersonalApiTokensSection hideSensitive={hideSensitive} />
          </div>
          <div className="flex min-w-0 flex-col gap-6">
            <TwoFactorSection hideSensitive={hideSensitive} onSessionsRevoked={noteSessionsRevoked} />
            <FingerprintSection />
          </div>
        </div>
      )}
      </div>
      </div>
    </div>
  )
}

export default SettingsView
