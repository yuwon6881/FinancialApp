import { financialDate } from '../lib/financialDate'
import React from 'react'
import type { LedgerAccount, WishlistItem, SavingsGoal, SavingsGoalFundingBucket } from '../types'
import { CycleSkeleton } from './ui/CycleSkeleton'
import { useSyncStatus } from '../lib/useOptimisticList'
import { AskAiButton } from './ui/AskAiButton'
import { InfoHint } from './ui/InfoHint'
import { useAppContext } from '../contexts/AppContext'
import { useWishlistForm } from './wishlist/useWishlistForm'
import { useSavingsGoalForm } from './wishlist/useSavingsGoalForm'
import { useHighlightedElement } from './ui/useHighlightedElement'
import { CommitmentsSection } from './wishlist/CommitmentsSection'
import { PoolsPanel, RewardsPoolBar } from './wishlist/RewardsPoolBar'
import type { ContributeMode } from './wishlist/SavingsGoalContributeSheet'
import { CommitmentsRewardsTabs, type CommitmentsRewardsTabId } from './wishlist/CommitmentsRewardsTabs'
import { useCommitmentsRewardsData } from './wishlist/useCommitmentsRewardsData'
import { RewardsSection } from './wishlist/RewardsSection'
import { CommitmentsRewardsSheets } from './wishlist/CommitmentsRewardsSheets'
import { APP_LOCATION_CHANGED_EVENT, updateAppSearch } from '../lib/appLocation'
import { PageHeader } from './ui/PageHeader'

// The list leads and the pools sit beside it once the page is wide enough for both; on a phone the
// pools come first, as one compact panel, so the cycle's "set aside" action is the first thing seen.
// Placed by grid position rather than DOM order, so the pools stay first for keyboard and reading.
const PANEL_GRID = 'grid min-w-0 items-start gap-5 @5xl:grid-cols-[minmax(0,1fr)_22rem] @5xl:gap-6'
const POOLS_COLUMN = '@5xl:sticky @5xl:top-6 @5xl:col-start-2 @5xl:row-start-1'
const LIST_COLUMN = 'min-w-0 @5xl:col-start-1 @5xl:row-start-1'

function parseInitialCommitmentsRewardsTab(highlightedRewardId: string | null | undefined, highlightedCommitmentId: string | null | undefined): CommitmentsRewardsTabId {
  if (highlightedRewardId) return 'rewards'
  if (highlightedCommitmentId) return 'commitments'
  if (typeof window !== 'undefined') {
    const search = window.location.search
    const hash = window.location.hash
    if (search.includes('reward') || hash.includes('reward') || search.includes('section=rewards')) return 'rewards'
    if (search.includes('commitment') || hash.includes('commitment') || search.includes('section=commitments')) return 'commitments'
  }
  return 'commitments'
}

interface CommitmentsRewardsViewProps {
  wishlist: WishlistItem[]
  savingsGoals: SavingsGoal[]
  rewardsBalance: number
  pendingRewardsDeduction?: number
  essentialsBalance?: number
  pendingEssentialsDeduction?: number
  essentialsTarget?: number
  rewardsTarget: number
  pastThreeMonthsRewardsAverage: number
  hasRewardsHistory: boolean
  currency?: string
  hideSensitive?: boolean
  onAddItem: (item: Partial<WishlistItem>) => Promise<void> | void
  onUpdateItem: (id: number, item: WishlistItem) => Promise<void> | void
  onDeleteItem: (id: number) => Promise<void> | void
  accounts: LedgerAccount[]
  onPurchaseItem: (id: number, customDate?: string, accountId?: string) => Promise<void> | void
  onAddGoal: (goal: Partial<SavingsGoal>) => Promise<void> | void
  onUpdateGoal: (id: number, goal: SavingsGoal) => Promise<void> | void
  onDeleteGoal: (id: number) => Promise<void> | void
  onCompleteGoal: (id: number, accountId?: string) => Promise<void> | void
  /** Resolves to the server's rejection message, or null when the move stuck. */
  onContributeToGoal: (id: number, amount: number) => Promise<string | null> | void
  onRecordGoalInterest?: (id: number, amount: number, accountId: string, operationId: string) => Promise<string | null> | void
  onFundGoalsForCycle: (bucket?: SavingsGoalFundingBucket) => Promise<void> | void
  isOffline?: boolean
  formatSensitive?: (val: number) => React.ReactNode
  autoOpenAddModal?: boolean
  onResetAutoOpen?: () => void
  onNavigateToLedger?: (options: {
    category?: string | null
    date?: string | null
    txType?: 'inflow' | 'outflow' | null
    range?: 'monthly' | '3month' | '6month' | 'yearly'
    highlightedTxId?: string | null
    showAllCycles?: boolean
    targetMonth?: string
    targetYear?: number
  }) => void
  cycleDay?: number
  activeSyncId?: string | null
  activeSyncIds?: string[]
  deletingId?: string | null
  isSwitchingCycle?: boolean
  /** Search jumped to one of these records; the page opens the matching list and flashes it. */
  highlightedCommitmentId?: string | null
  highlightedRewardId?: string | null
  onClearHighlightedCommitment?: () => void
  onClearHighlightedReward?: () => void
  // Signals to the parent's drain loop which item is being edited, so the
  // corresponding queued op isn't dispatched while the edit modal is open.
  onStartEditPending?: (id: string | null) => void
  aiDraft?: { nonce: number; fields: Record<string, unknown> } | null
  aiEditDraft?: { nonce: number; id: number; changes: Record<string, unknown> } | null
  onExplainWithAi?: () => void
  onAiDraftConsumed?: () => void
  onAiEditDraftConsumed?: () => void
  aiSavingsGoalDraft?: { nonce: number; fields: Record<string, unknown> } | null
  aiSavingsGoalEditDraft?: { nonce: number; id: number; changes: Record<string, unknown> } | null
  onAiSavingsGoalDraftConsumed?: () => void
  onAiSavingsGoalEditDraftConsumed?: () => void
}

export const CommitmentsRewardsView: React.FC<CommitmentsRewardsViewProps> = ({
  wishlist,
  savingsGoals,
  rewardsBalance,
  pendingRewardsDeduction = 0,
  essentialsBalance = 0,
  pendingEssentialsDeduction = 0,
  essentialsTarget = 0,
  rewardsTarget,
  pastThreeMonthsRewardsAverage,
  hasRewardsHistory,
  currency: currencyProp,
  hideSensitive: hideSensitiveProp,
  onAddItem,
  onUpdateItem,
  onDeleteItem,
  onPurchaseItem,
  accounts,
  onAddGoal,
  onUpdateGoal,
  onDeleteGoal,
  onCompleteGoal,
  onContributeToGoal,
  onRecordGoalInterest,
  onFundGoalsForCycle,
  isOffline = false,
  formatSensitive: formatSensitiveProp,
  autoOpenAddModal,
  onResetAutoOpen,
  onNavigateToLedger,
  cycleDay = 28,
  activeSyncId: activeSyncIdProp,
  activeSyncIds: activeSyncIdsProp,
  deletingId: deletingIdProp,
  isSwitchingCycle = false,
  highlightedCommitmentId = null,
  highlightedRewardId = null,
  onClearHighlightedCommitment,
  onClearHighlightedReward,
  onStartEditPending,
  aiDraft = null,
  aiEditDraft = null,
  onAiDraftConsumed,
  onAiEditDraftConsumed,
  onExplainWithAi,
  aiSavingsGoalDraft,
  aiSavingsGoalEditDraft,
  onAiSavingsGoalDraftConsumed,
  onAiSavingsGoalEditDraftConsumed,
}) => {
  const app = useAppContext()
  const currency = currencyProp ?? app.currency
  const hideSensitive = hideSensitiveProp ?? app.hideSensitive
  const formatSensitive = formatSensitiveProp ?? app.formatSensitive
  const activeSyncIds = activeSyncIdsProp
    ?? (activeSyncIdProp !== undefined
      ? (activeSyncIdProp ? [activeSyncIdProp] : [])
      : (app.activeSyncIds?.length ? app.activeSyncIds : (app.activeSyncId ? [app.activeSyncId] : [])))
  const deletingId = deletingIdProp ?? app.deletingId
  const { isSyncing: isItemSyncing, isDeleting: isItemDeleting } = useSyncStatus(wishlist, activeSyncIds, deletingId)

  const [purchasingItem, setPurchasingItem] = React.useState<WishlistItem | null>(null)
  const [purchaseDateInput, setPurchaseDateInput] = React.useState<string>(financialDate())
  const [purchaseAccountId, setPurchaseAccountId] = React.useState('')
  const [purchaseError, setPurchaseError] = React.useState('')
  const [completingGoal, setCompletingGoal] = React.useState<SavingsGoal | null>(null)
  const [completionAccountId, setCompletionAccountId] = React.useState('')
  const [activeTab, setActiveTab] = React.useState<CommitmentsRewardsTabId>(() =>
    parseInitialCommitmentsRewardsTab(highlightedRewardId, highlightedCommitmentId),
  )

  React.useEffect(() => {
    const syncFromLocation = () => {
      const search = window.location.search
      const hash = window.location.hash
      if (search.includes('reward') || hash.includes('reward') || search.includes('section=rewards')) {
        setActiveTab('rewards')
      } else if (search.includes('commitment') || hash.includes('commitment') || search.includes('section=commitments')) {
        setActiveTab('commitments')
      }
    }
    window.addEventListener(APP_LOCATION_CHANGED_EVENT, syncFromLocation)
    window.addEventListener('popstate', syncFromLocation)
    return () => {
      window.removeEventListener(APP_LOCATION_CHANGED_EVENT, syncFromLocation)
      window.removeEventListener('popstate', syncFromLocation)
    }
  }, [])

  // A reward hit has to open the Rewards list before the highlight can find its row, the same
  // way a loan hit opens the Loans tab. Only an arriving highlight moves the tab; switching by
  // hand afterwards is left alone.
  React.useEffect(() => {
    if (highlightedRewardId) setActiveTab('rewards')
    else if (highlightedCommitmentId) setActiveTab('commitments')
  }, [highlightedCommitmentId, highlightedRewardId])

  const handleTabChange = React.useCallback((nextTab: CommitmentsRewardsTabId) => {
    if (nextTab !== 'commitments' && highlightedCommitmentId) onClearHighlightedCommitment?.()
    if (nextTab !== 'rewards' && highlightedRewardId) onClearHighlightedReward?.()
    setActiveTab(nextTab)
    // Commitments and Rewards are separate rail destinations: the address follows the tab so the
    // rail's marker, a reload and a shared link all agree with what is on screen.
    updateAppSearch({ section: nextTab })
  }, [highlightedCommitmentId, highlightedRewardId, onClearHighlightedCommitment, onClearHighlightedReward])

  useHighlightedElement(
    highlightedCommitmentId ? `commitment-card-${highlightedCommitmentId}` : null,
    onClearHighlightedCommitment,
  )
  useHighlightedElement(
    highlightedRewardId ? `reward-card-${highlightedRewardId}` : null,
    onClearHighlightedReward,
  )

  const handleOpenClaimModal = (item: WishlistItem) => {
    if (hideSensitive) return
    setPurchaseDateInput(financialDate())
    const rewardAccounts = accounts.filter(account => account.bucket === 'Rewards' && !account.isArchived)
    setPurchaseAccountId(rewardAccounts.length === 1 ? rewardAccounts[0].id : '')
    setPurchaseError('')
    setPurchasingItem(item)
  }

  const handleConfirmPurchase = () => {
    if (hideSensitive) return
    if (!purchasingItem) return
    if (!purchaseAccountId) {
      setPurchaseError('Choose the Rewards account that will record this purchase.')
      return
    }
    void onPurchaseItem(purchasingItem.id, purchaseDateInput, purchaseAccountId)
    setPurchasingItem(null)
  }

  const handleRequestCompleteGoal = (id: number) => {
    if (hideSensitive) return
    const goal = savingsGoals.find(item => item.id === id)
    if (!goal) return
    const bucket = goal.fundingBucket ?? 'Rewards'
    const matching = accounts.filter(account => account.bucket === bucket && !account.isArchived)
    setCompletionAccountId(matching.length === 1 ? matching[0].id : '')
    setCompletingGoal(goal)
  }

  const handleConfirmCompletion = () => {
    if (!completingGoal || !completionAccountId) return
    void onCompleteGoal(completingGoal.id, completionAccountId)
    setCompletingGoal(null)
  }

  const wishlistForm = useWishlistForm({
    wishlist,
    hideSensitive,
    sensitivePreferenceStatus: app.sensitivePreferenceStatus,
    autoOpenAddModal,
    onResetAutoOpen,
    onAddItem,
    onUpdateItem,
    onStartEditPending,
    aiDraft,
    aiEditDraft,
    onAiDraftConsumed,
    onAiEditDraftConsumed,
  })

  const goalForm = useSavingsGoalForm({
    goals: savingsGoals,
    hideSensitive,
    onAddGoal,
    onUpdateGoal,
    onStartEditPending,
    aiDraft: aiSavingsGoalDraft,
    aiEditDraft: aiSavingsGoalEditDraft,
    onAiDraftConsumed: onAiSavingsGoalDraftConsumed,
    onAiEditDraftConsumed: onAiSavingsGoalEditDraftConsumed,
  })

  const { isSyncing: isGoalSyncing, isDeleting: isGoalDeleting } = useSyncStatus(savingsGoals, activeSyncIds, deletingId)
  const isFunding = activeSyncIds.some(id => String(id) === 'savings-goals-fund')
  const [contributeTarget, setContributeTarget] = React.useState<{ goal: SavingsGoal; mode: ContributeMode } | null>(null)
  const [interestTarget, setInterestTarget] = React.useState<SavingsGoal | null>(null)

  React.useEffect(() => {
    if (!hideSensitive) return
    setPurchasingItem(null)
    setContributeTarget(null)
    setInterestTarget(null)
    // Its account picker and confirm action belong to an unmasked session too.
    setCompletingGoal(null)
  }, [hideSensitive])

  const {
    todayKey,
    rewardsPool,
    essentialsPool,
    commitmentsPool,
    completedGoals,
    goalPacePreview,
    claimableBalance,
    freeAfterGoalPace,
    activeItem,
    rewardItems,
    affordableCount,
    rewardTimeline,
  } = useCommitmentsRewardsData({
    wishlist,
    savingsGoals,
    rewardsBalance,
    rewardsTarget,
    pendingRewardsDeduction,
    essentialsBalance,
    essentialsTarget,
    pendingEssentialsDeduction,
    pastThreeMonthsRewardsAverage,
    hasRewardsHistory,
    cycleDay,
    goalTargetInput: goalForm.targetInput,
    editingGoal: goalForm.editingGoal,
    goalDateInput: goalForm.dateInput,
  })

  const handleToggleActive = async (item: WishlistItem) => {
    if (hideSensitive) return
    await onUpdateItem(item.id, {
      ...item,
      isActive: true,
    })
  }

  return (
    <div className="@container space-y-5">
      <PageHeader
        title={<span className="flex items-center gap-1">Goals <InfoHint label="this page" text="Set money aside for commitments, then see what is free for rewards." /></span>}
        titleActions={onExplainWithAi && (
            <AskAiButton label="Explain my plan" ariaLabel="Explain my commitments and rewards plan with Ask AI" onClick={onExplainWithAi} />
        )}
      />

      <CommitmentsRewardsTabs
        activeTab={activeTab}
        onChange={handleTabChange}
        commitmentsCount={commitmentsPool.activeGoals.length + completedGoals.length}
        rewardsCount={rewardItems.length}
      />

      {isSwitchingCycle ? (
        <CycleSkeleton variant="wishlist" goalsTab={activeTab} showEssentialsPool={activeTab === 'commitments' && essentialsPool.activeGoals.length > 0} />
      ) : activeTab === 'commitments' ? (
        <div id="commitments-rewards-panel-commitments" role="tabpanel" aria-labelledby="commitments-rewards-tab-commitments" className={PANEL_GRID}>
          <PoolsPanel className={POOLS_COLUMN}>
            <RewardsPoolBar
              summary={rewardsPool}
              activeView="commitments"
              bucket="Rewards"
              expectedInflow={rewardsTarget}
              formatSensitive={formatSensitive}
              hideSensitive={hideSensitive}
              isOffline={isOffline}
              isFunding={isFunding}
              onFundCycle={() => { void onFundGoalsForCycle('Rewards') }}
              onViewRewardsHistory={onNavigateToLedger ? () => onNavigateToLedger({ category: 'Rewards', showAllCycles: true }) : undefined}
            />
            {essentialsPool.activeGoals.length > 0 && (
              <RewardsPoolBar summary={essentialsPool} bucket="Essentials" expectedInflow={essentialsTarget} formatSensitive={formatSensitive} hideSensitive={hideSensitive} isOffline={isOffline} isFunding={isFunding} onFundCycle={() => { void onFundGoalsForCycle('Essentials') }} />
            )}
          </PoolsPanel>
          <div className={LIST_COLUMN}>
            <CommitmentsSection
              pool={commitmentsPool}
              completedGoals={completedGoals}
              formatSensitive={formatSensitive}
              hideSensitive={hideSensitive}
              isGoalSyncing={isGoalSyncing}
              isGoalDeleting={isGoalDeleting}
              onAddGoal={goalForm.handleOpenAddModal}
              onEditGoal={goalForm.handleOpenEditModal}
              onDeleteGoal={onDeleteGoal}
              onCompleteGoal={handleRequestCompleteGoal}
              onTopUp={target => setContributeTarget({ goal: target, mode: 'topUp' })}
              onRelease={target => setContributeTarget({ goal: target, mode: 'release' })}
              onAddInterest={onRecordGoalInterest ? (target => setInterestTarget(target)) : undefined}
            />
          </div>
        </div>
      ) : (
        <div id="commitments-rewards-panel-rewards" role="tabpanel" aria-labelledby="commitments-rewards-tab-rewards" className={PANEL_GRID}>
          <PoolsPanel className={POOLS_COLUMN}>
            <RewardsPoolBar
              summary={rewardsPool}
              activeView="rewards"
              bucket="Rewards"
              expectedInflow={rewardsTarget}
              formatSensitive={formatSensitive}
              hideSensitive={hideSensitive}
              isOffline={isOffline}
              isFunding={isFunding}
              onFundCycle={() => { void onFundGoalsForCycle('Rewards') }}
              onViewRewardsHistory={onNavigateToLedger ? () => onNavigateToLedger({ category: 'Rewards', showAllCycles: true }) : undefined}
            />
          </PoolsPanel>
          <div className={LIST_COLUMN}>
            <RewardsSection
              items={rewardItems}
              activeItem={activeItem}
              affordableCount={affordableCount}
              claimableBalance={claimableBalance}
              freeAfterGoalPace={freeAfterGoalPace}
              formatSensitive={formatSensitive}
              hideSensitive={hideSensitive}
              rewardTimeline={rewardTimeline}
              isSyncing={isItemSyncing}
              isDeleting={isItemDeleting}
              onAdd={wishlistForm.handleOpenAddModal}
              onClaim={handleOpenClaimModal}
              onFocus={target => { void handleToggleActive(target) }}
              onEdit={wishlistForm.handleOpenEditModal}
              onDelete={onDeleteItem}
            />
          </div>
        </div>
      )}

      <CommitmentsRewardsSheets
        purchasingItem={purchasingItem}
        setPurchasingItem={setPurchasingItem}
        purchaseDateInput={purchaseDateInput}
        setPurchaseDateInput={setPurchaseDateInput}
        onConfirmPurchase={handleConfirmPurchase}
        purchaseAccountId={purchaseAccountId}
        setPurchaseAccountId={value => {
          setPurchaseAccountId(value)
          setPurchaseError('')
        }}
        purchaseError={purchaseError}
        completingGoal={completingGoal}
        setCompletingGoal={setCompletingGoal}
        completionAccountId={completionAccountId}
        setCompletionAccountId={setCompletionAccountId}
        accounts={accounts}
        onConfirmCompletion={handleConfirmCompletion}
        wishlistForm={wishlistForm}
        goalForm={goalForm}
        contributeTarget={contributeTarget}
        setContributeTarget={setContributeTarget}
        interestTarget={interestTarget}
        setInterestTarget={setInterestTarget}
        rewardsPool={rewardsPool}
        essentialsPool={essentialsPool}
        claimableBalance={claimableBalance}
        freeAfterGoalPace={freeAfterGoalPace}
        goalPacePreview={goalPacePreview}
        currency={currency}
        hideSensitive={hideSensitive}
        isOffline={isOffline}
        sensitivePreferenceStatus={app.sensitivePreferenceStatus}
        todayKey={todayKey}
        formatSensitive={formatSensitive}
        onContributeToGoal={onContributeToGoal}
        onRecordGoalInterest={onRecordGoalInterest}
      />
    </div>
  )
}
