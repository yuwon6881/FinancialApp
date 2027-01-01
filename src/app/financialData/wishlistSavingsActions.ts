import type { Dispatch, SetStateAction } from 'react'
import type { SavingsGoal, Transaction, WishlistItem } from '../../types'
import { CACHE_KEYS, setCachedJSON } from '../../lib/cache'
import { financialDate } from '../../lib/financialDate'
import { createFinalId, createLocalNumericId, type OutboxPayload } from '../../lib/outbox'
import { COMMITMENT_FIELD_GROUPS, withNewestCopy } from '../../lib/newestCopy'
import { triggerHaptic } from '../../lib/haptics'
import type { UseOutboxResult } from '../../lib/useOutbox'
import type { AppDialogs } from '../useAppDialogs'
import type { RefreshSlice } from '../../lib/refreshSlices'

interface WishlistSavingsActionDependencies {
  savingsGoals: SavingsGoal[]
  allWishlist: WishlistItem[]
  allSavingsGoals: SavingsGoal[]
  currency: string
  editingPendingId: string | null
  guardSensitive: () => boolean
  showToast: (...toast: Parameters<AppDialogs['showToast']>) => void
  setConfirmModalData: AppDialogs['setConfirmModalData']
  setEditingPendingId: UseOutboxResult['setEditingPendingId']
  enqueue: UseOutboxResult['enqueue']
  mutateQueue: UseOutboxResult['mutateQueue']
  snapshotForUndo: UseOutboxResult['snapshotForUndo']
  setSavingsGoals: Dispatch<SetStateAction<SavingsGoal[]>>
  beginDirectSync: (ids: Array<string | number>) => void
  endDirectSync: (ids: Array<string | number>) => void
  getGoal: (id: number) => SavingsGoal | undefined
  getActiveGoalIds: () => number[]
  addPendingLedgerTransaction: (transaction: Transaction) => void
  replacePendingLedgerTransaction: (pendingId: string, transaction: Transaction) => void
  removePendingLedgerTransaction: (id: string) => void
  setDeletingTransactionId: (id: string | null) => void
  refreshAll: (refreshSlices?: readonly RefreshSlice[]) => Promise<void>
}

/** An edit is what the record says, without the marks the list puts on one that is still waiting. */
const toOutboxPayload = (value: object): OutboxPayload => {
  const payload: OutboxPayload = { ...value }
  for (const marker of ['isPendingSync', 'isPendingDelete', 'pendingSyncOperationId']) delete payload[marker]
  return payload
}

export function createWishlistSavingsActions(deps: WishlistSavingsActionDependencies) {
  const {
    savingsGoals,
    allWishlist,
    allSavingsGoals,
    currency,
    editingPendingId,
    guardSensitive,
    showToast,
    setConfirmModalData,
    setEditingPendingId,
    enqueue,
    mutateQueue,
    snapshotForUndo,
    setSavingsGoals,
    beginDirectSync,
    endDirectSync,
    getGoal,
    getActiveGoalIds,
    addPendingLedgerTransaction,
    replacePendingLedgerTransaction,
    removePendingLedgerTransaction,
    setDeletingTransactionId,
    refreshAll,
  } = deps

  const handleAddWishlistItem = (newWish: Partial<WishlistItem>) => {
    if (!guardSensitive()) return
    const placeholderId = String(createLocalNumericId())
    const payload = {
      name: newWish.name || '',
      price: newWish.price || 0,
      priority: newWish.priority || 'Medium',
      isPurchased: false,
      createdAt: new Date().toISOString(),
      isActive: newWish.isActive ?? false,
    }
    mutateQueue(previous => enqueue(previous, 'wishlistItem', 'add', placeholderId, payload))
  }

  const handleUpdateWishlistItem = (id: number, updatedWish: WishlistItem, opened?: WishlistItem) => {
    if (!guardSensitive()) return
    const previousItem = allWishlist.find(item => String(item.id) === String(id))
    const focused = allWishlist.find(item => item.isActive && !item.isPurchased)
    const edited = withNewestCopy(updatedWish, opened, previousItem)
    snapshotForUndo('wishlistItem', String(id), previousItem)
    mutateQueue(previous => enqueue(previous, 'wishlistItem', 'update', String(id), {
      ...toOutboxPayload(edited),
      // Undo has to give the focus back to this one: taking it off a reward leaves nothing focused.
      ...(edited.isActive && focused && focused.id !== id ? { focusTakenFrom: focused.id } : {}),
      undoSnapshot: previousItem,
    }))
    if (String(id) === editingPendingId) setEditingPendingId(null)
  }

  const handleDeleteWishlistItem = (id: number) => {
    if (!guardSensitive()) return
    void triggerHaptic(30)
    const item = allWishlist.find(wish => String(wish.id) === String(id))
    snapshotForUndo('wishlistItem', String(id), item)
    mutateQueue(previous => enqueue(previous, 'wishlistItem', 'delete', String(id), {
      name: item?.name,
      undoSnapshot: item,
    }))
  }

  const requestDeleteWishlistItem = (id: number) => {
    if (!guardSensitive()) return
    const item = allWishlist.find(wish => wish.id === id)
    setConfirmModalData({
      title: 'Delete Reward',
      message: `Delete "${item?.name || 'this reward'}"? This removes the reward from your plan.`,
      confirmText: 'Delete',
      onConfirm: () => { handleDeleteWishlistItem(id) },
    })
  }

  const handlePurchaseWishlistItem = (id: number, customDate?: string, accountId?: string) => {
    if (!guardSensitive()) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      showToast(
        'Reward claims need a live balance check. Reconnect, then claim this reward again.',
        'Available online only',
        'warning',
      )
      return
    }
    const item = allWishlist.find(wish => String(wish.id) === String(id))
    const now = new Date()
    const date = customDate || financialDate(now)
    const purchaseTransactionId = createFinalId('transaction')
    mutateQueue(previous => enqueue(previous, 'wishlistItem', 'purchase', String(id), item ? {
      name: item.name,
      price: item.price,
      date,
      // When it was recorded, as for every other entry: a set hour put a claim made this morning
      // above everything added until eight in the evening.
      postedAt: now.toISOString(),
      purchaseTransactionId,
      accountId,
    } : undefined))
  }

  const handleUnpurchaseWishlistItem = (id: number) => {
    if (!guardSensitive()) return
    const item = allWishlist.find(wish => String(wish.id) === String(id))
    mutateQueue(previous => enqueue(previous, 'wishlistItem', 'unpurchase', String(id), item ? {
      purchaseTransactionId: item.purchaseTransactionId,
      name: item.name,
      price: item.price,
      date: item.purchasedAt && financialDate(new Date(item.purchasedAt)),
    } : undefined))
  }

  const commitSavingsGoals = (goals: SavingsGoal[]) => {
    setSavingsGoals(goals)
    setCachedJSON(CACHE_KEYS.savingsGoals, goals)
  }

  const commitSavingsGoal = (goal: SavingsGoal) => {
    setSavingsGoals(previous => {
      const next = previous.some(item => item.id === goal.id)
        ? previous.map(item => item.id === goal.id ? goal : item)
        : [...previous, goal]
      setCachedJSON(CACHE_KEYS.savingsGoals, next)
      return next
    })
  }

  const handleAddSavingsGoal = (goal: Partial<SavingsGoal>) => {
    if (!guardSensitive()) return
    const placeholderId = String(createLocalNumericId())
    const payload = {
      name: goal.name || '',
      targetAmount: goal.targetAmount || 0,
      earmarkedAmount: 0,
      fundingBucket: goal.fundingBucket || 'Rewards',
      targetDate: goal.targetDate || '',
      priority: goal.priority || 'Medium',
      status: 'active',
      isRecurring: goal.isRecurring ?? false,
      recurrenceMonths: goal.recurrenceMonths ?? 12,
      createdAt: new Date().toISOString(),
    }
    mutateQueue(previous => enqueue(previous, 'savingsGoal', 'add', placeholderId, payload))
  }

  const handleUpdateSavingsGoal = (id: number, updatedGoal: SavingsGoal, opened?: SavingsGoal) => {
    if (!guardSensitive()) return
    const previousGoal = allSavingsGoals.find(goal => String(goal.id) === String(id))
    snapshotForUndo('savingsGoal', String(id), previousGoal)
    // Persisted alongside the in-memory capture so Undo survives a reload while the op is queued,
    // matching every other update handler.
    mutateQueue(previous => enqueue(previous, 'savingsGoal', 'update', String(id), {
      ...toOutboxPayload(withNewestCopy(updatedGoal, opened, previousGoal, COMMITMENT_FIELD_GROUPS)),
      undoSnapshot: previousGoal,
    }))
    if (String(id) === editingPendingId) setEditingPendingId(null)
  }

  const handleDeleteSavingsGoal = (id: number) => {
    if (!guardSensitive()) return
    void triggerHaptic(30)
    const goal = allSavingsGoals.find(item => String(item.id) === String(id))
    snapshotForUndo('savingsGoal', String(id), goal)
    mutateQueue(previous => enqueue(previous, 'savingsGoal', 'delete', String(id), {
      name: goal?.name,
      undoSnapshot: goal,
    }))
  }

  const requestDeleteSavingsGoal = async (id: number) => {
    if (!guardSensitive()) return
    const { describeDeleteGoal } = await import('../savingsGoalActions')
    setConfirmModalData({
      ...describeDeleteGoal(allSavingsGoals.find(goal => goal.id === id), currency),
      onConfirm: () => { handleDeleteSavingsGoal(id) },
    })
  }

  const savingsGoalDependencies = () => ({
    currency,
    commitGoals: commitSavingsGoals,
    commitGoal: commitSavingsGoal,
    getGoalName: (id: number) => allSavingsGoals.find(goal => goal.id === id)?.name,
    getGoal,
    beginDirectSync,
    endDirectSync,
    getActiveGoalIds,
    addPendingLedgerTransaction,
    replacePendingLedgerTransaction,
    removePendingLedgerTransaction,
    setDeletingTransactionId,
    refreshAll,
    showToast,
  })

  /** Resolves to the rejection message when the move was refused, else null. */
  const handleContributeToSavingsGoal = async (id: number, amount: number): Promise<string | null> => {
    if (!guardSensitive()) return null
    beginDirectSync([id])
    try {
      const { contributeToGoal } = await import('../savingsGoalActions')
      return await contributeToGoal(savingsGoalDependencies(), id, amount)
    } finally {
      endDirectSync([id])
    }
  }

  /** Resolves to the rejection message when recording interest was refused, else null. */
  const handleRecordGoalInterest = async (
    id: number,
    amount: number,
    accountId: string,
    operationId: string,
  ): Promise<string | null> => {
    if (!guardSensitive()) return null
    beginDirectSync([id])
    try {
      const { recordInterestOnGoal } = await import('../savingsGoalActions')
      return await recordInterestOnGoal(savingsGoalDependencies(), id, amount, accountId, operationId)
    } finally {
      endDirectSync([id])
    }
  }

  const handleFundSavingsGoalsForCycle = async (
    fundingBucket: import('../../types').SavingsGoalFundingBucket,
  ) => {
    if (!guardSensitive()) return
    const syncIds = ['savings-goals-fund', `savings-goals-fund:${fundingBucket}`, ...getActiveGoalIds()]
    beginDirectSync(syncIds)
    try {
      const { fundGoalsForCycle } = await import('../savingsGoalActions')
      await fundGoalsForCycle(savingsGoalDependencies(), fundingBucket)
    } finally {
      endDirectSync(syncIds)
    }
  }

  const handleCompleteSavingsGoal = async (id: number, accountId?: string) => {
    if (!guardSensitive()) return
    beginDirectSync([id])
    try {
      const { completeGoal } = await import('../savingsGoalActions')
      await completeGoal(savingsGoalDependencies(), id, accountId)
    } finally {
      endDirectSync([id])
    }
  }

  const requestCompleteSavingsGoal = async (id: number, accountId?: string) => {
    if (!guardSensitive()) return
    const { describeCompleteGoal } = await import('../savingsGoalActions')
    setConfirmModalData({
      ...describeCompleteGoal(savingsGoals.find(goal => goal.id === id), currency),
      onConfirm: () => { void handleCompleteSavingsGoal(id, accountId) },
    })
  }

  return {
    handleAddWishlistItem,
    handleUpdateWishlistItem,
    handleDeleteWishlistItem,
    requestDeleteWishlistItem,
    handlePurchaseWishlistItem,
    handleUnpurchaseWishlistItem,
    handleAddSavingsGoal,
    handleUpdateSavingsGoal,
    handleDeleteSavingsGoal,
    requestDeleteSavingsGoal,
    handleContributeToSavingsGoal,
    handleRecordGoalInterest,
    handleFundSavingsGoalsForCycle,
    requestCompleteSavingsGoal,
  }
}
