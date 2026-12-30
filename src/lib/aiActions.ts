// AI UI-action dispatcher, extracted from App.tsx's handleAiActions.
//
// The AI assistant returns a list of UI actions (open a tab, prefill a draft,
// request a delete, etc.); this routes each one to the matching app handler.
// It orchestrates App-level handlers rather than owning state, so those are
// injected via `AiActionsDeps`. The payload coercion helpers are pure and
// exported for direct testing.

import type { Dispatch, ReactNode } from 'react'
import type { AiUiAction } from './api/ai'
import { fetchTransactionById } from './api/transactions'
import { isPaidFromFund, isVariableBill } from './billReview'
import { capitalizeWords } from './utils'
import { getErrorMessage } from './errors'
import { dispatchAiRecurringSettingAction } from './aiRecurringActions'
import type { LedgerAccount, PendingNotification, RecurringPayment, Transaction, TransactionCategory, WishlistItem } from '../types'
import type {
  AiActionRouterPatch,
  UseAiActionRouterOptions,
} from '../app/useAiActionRouter'
import { MONTH_NAMES } from './cycle'

/** Trim-and-return a string payload field, or null if absent/blank. */
export function getPayloadString(payload: Record<string, unknown>, key: string): string | null {
  const value = payload[key]
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/**
 * Return a copy of an AI add payload with the given free-text field title-cased,
 * so assistant-added records read cleanly (e.g. "bills" → "Bills"). Non-string or
 * blank values are left untouched.
 */
function capitalizePayloadField(payload: Record<string, unknown>, key: string): Record<string, unknown> {
  const value = payload[key]
  if (typeof value !== 'string' || !value.trim()) return payload
  return { ...payload, [key]: capitalizeWords(value) }
}


function parseCycleKey(value: string | null): { month: string; year: number } | null {
  if (!value) return null
  const match = /^(19|20)(\d{2})-(0[1-9]|1[0-2])$/.exec(value)
  if (!match) return null
  return { year: Number(`${match[1]}${match[2]}`), month: MONTH_NAMES[Number(match[3]) - 1] }
}

/** Coerce a numeric payload field (number or numeric string), or null. */
export function getPayloadNumber(payload: Record<string, unknown>, key: string): number | null {
  const value = payload[key]
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

/** Action types that mutate records — blocked while sensitive mode is active. */
export const AI_MUTATION_TYPES = new Set<AiUiAction['type']>([
  'openAddLedgerDraft', 'openAddRecurringDraft', 'openAddWishlistDraft', 'openEditLedgerDraft', 'openEditRecurringDraft', 'openEditWishlistDraft',
  'openAddSavingsGoalDraft', 'openEditSavingsGoalDraft',
  'requestDeleteLedger', 'requestDeleteRecurring', 'requestDeleteWishlist',
  'requestConfirmRecurringBill', 'requestDiscardRecurringBill',
  'requestPurchaseWishlist', 'requestUnpurchaseWishlist', 'toggleRecurring', 'updateRecurringReminder',
])

/**
 * Where the app should end up once a batch has been applied, plus the record to scroll to and
 * highlight once there. Collected during dispatch and handed to the app exactly once at the end,
 * so an action later in the batch cannot leave the user looking at the wrong screen and a
 * repeated request always re-triggers the navigation (the app keys it on a fresh nonce rather
 * than on the tab changing value).
 */
export interface AiNavigationTarget {
  tab: 'dashboard' | 'reports' | 'investments' | 'recurring' | 'stability' | 'wishlist' | 'ledger' | 'drafts'
  /** Recurring payment to scroll to and highlight on the Recurring tab. */
  recurringId?: string | null
  /** Transaction to scroll to and highlight in the ledger list. */
  ledgerTxId?: string | null
  cycleKey?: string | null
  /** Reward to scroll to and highlight so account selection can continue in its Claim sheet. */
  wishlistItemId?: string | null
  /** Commitment (savings goal) to scroll to and highlight on the Wishlist tab. */
  savingsGoalId?: string | null
  /** Which of the Wishlist tab's two addresses to open; Commitments when absent. */
  section?: 'commitments' | 'rewards'
}

/**
 * Lazy App adapter. Keeping this dependency assembly in the action chunk prevents Ask AI-only
 * routing branches from joining the eager application path.
 */
export function dispatchAiActionsForApp(
  actions: AiUiAction[],
  options: UseAiActionRouterOptions,
  dispatch: Dispatch<AiActionRouterPatch>,
  nextNonce: () => number,
): Promise<void> {
  return dispatchAiActions(actions, {
    hideSensitive: options.hideSensitive,
    showToast: options.showToast,
    navigate: target => dispatch({ aiNavigation: { ...target, nonce: nextNonce() } }),
    handleSelectPeriod: options.handleSelectPeriod,
    handleNavigateToLedger: options.handleNavigateToLedger,
    nextNonce,
    transactionCategories: options.allCategories,
    ledgerAccounts: options.allLedgerAccounts,
    stageAiLedgerDrafts: options.handleStageDraftTransactions,
    setAiRecurringDraft: value => dispatch({ aiRecurringDraft: value }),
    setAiWishlistDraft: value => dispatch({ aiWishlistDraft: value }),
    setAiLedgerEditDraft: value => dispatch({ aiLedgerEditDraft: value }),
    setAiRecurringEditDraft: value => dispatch({ aiRecurringEditDraft: value }),
    setAiWishlistEditDraft: value => dispatch({ aiWishlistEditDraft: value }),
    setAiSavingsGoalDraft: value => dispatch({ aiSavingsGoalDraft: value }),
    setAiSavingsGoalEditDraft: value => dispatch({ aiSavingsGoalEditDraft: value }),
    setAiLedgerExportRequest: value => dispatch({ aiLedgerExportRequest: value }),
    requestDeleteLedger: id => requestAiLedgerDelete(id, {
      showToast: options.showToast,
      setConfirmModalData: options.setConfirmModalData,
      allTransactions: options.allTransactions,
      handleDeleteTransaction: options.handleDeleteTransaction,
    }),
    requestDeletePayment: options.requestDeletePayment,
    requestDeleteWishlistItem: options.requestDeleteWishlistItem,
    allRecurringPayments: options.allRecurringPayments,
    allWishlist: options.allWishlist,
    getRewardsBalance: options.getRewardsBalance,
    handleToggleActive: options.handleToggleActive,
    handleUpdateReminder: options.handleUpdateReminder,
    getPendingNotifications: () => options.optimisticDashboardData?.pendingNotifications || [],
    setConfirmModalData: options.setConfirmModalData,
    handleDiscardSubscription: options.handleDiscardSubscription,
    handleConfirmSubscription: options.handleConfirmSubscription,
    openBillReview: options.openBillReview,
    handlePurchaseWishlistItem: options.handlePurchaseWishlistItem,
    handleUnpurchaseWishlistItem: options.handleUnpurchaseWishlistItem,
  })
}

/** Actions that open the single shared confirm modal before anything is applied. */
const AI_CONFIRMATION_TYPES = new Set<string>([
  'requestDeleteLedger', 'requestDeleteRecurring', 'requestDeleteWishlist',
  'requestConfirmRecurringBill', 'requestDiscardRecurringBill',
  'requestPurchaseWishlist', 'requestUnpurchaseWishlist',
  'toggleRecurring', 'updateRecurringReminder',
])

interface NonceDraft { nonce: number; fields: Record<string, unknown> }
interface NonceEditDraft<Id> { nonce: number; id: Id; changes: Record<string, unknown> }

type ToastFn = (message: string, title?: string, tone?: 'info' | 'success' | 'warning' | 'error') => void

export interface AiActionsDeps {
  hideSensitive: boolean
  showToast: ToastFn
  /** Applies the batch's single final destination (tab + optional scroll/highlight target). */
  navigate: (target: AiNavigationTarget) => void
  handleSelectPeriod: (month: string, year: number) => Promise<void> | void
  handleNavigateToLedger: (options: {
    category?: string | null
    search?: string | null
    date?: string | null
    startDate?: string | null
    endDate?: string | null
    minAmount?: string | null
    maxAmount?: string | null
    recurringOnly?: boolean
    wishlistOnly?: boolean
    txType?: 'inflow' | 'outflow' | 'transfer' | null
    range?: 'monthly' | '3month' | '6month' | 'yearly' | 'all'
    highlightedTxId?: string | null
    showAllCycles?: boolean
  }) => void
  nextNonce: () => number
  transactionCategories: TransactionCategory[]
  /** Drafted rows preselect a bucket's sole open account; see `buildAiLedgerDraftTransactions`. */
  ledgerAccounts: LedgerAccount[]
  stageAiLedgerDrafts: (drafts: Omit<Transaction, 'id'>[]) => void
  setAiRecurringDraft: (v: NonceDraft) => void
  setAiWishlistDraft: (v: NonceDraft) => void
  setAiLedgerEditDraft: (v: NonceEditDraft<string>) => void
  setAiRecurringEditDraft: (v: NonceEditDraft<string>) => void
  setAiWishlistEditDraft: (v: NonceEditDraft<number>) => void
  setAiSavingsGoalDraft: (v: NonceDraft) => void
  setAiSavingsGoalEditDraft: (v: NonceEditDraft<number>) => void
  setAiLedgerExportRequest: (v: { nonce: number }) => void
  requestDeleteLedger: (id: string) => Promise<void> | void
  requestDeletePayment: (id: string) => void
  requestDeleteWishlistItem: (id: number) => void
  allRecurringPayments: RecurringPayment[]
  allWishlist: WishlistItem[]
  /** Current Rewards balance — a wishlist claim is only possible once this covers the price. */
  getRewardsBalance: () => number
  handleToggleActive: (id: string) => void
  handleUpdateReminder: (id: string, settings: { enabled: boolean; mode: 'Once' | 'Daily'; leadDays: number }) => void
  getPendingNotifications: () => PendingNotification[]
  setConfirmModalData: (data: {
    title: string
    message: ReactNode
    confirmText?: string
    confirmDisabled?: boolean
    onConfirm: () => void
  }) => void
  handleDiscardSubscription: (noti: PendingNotification) => void
  handleConfirmSubscription: (noti: PendingNotification, paidDate: string) => void
  /** Opens the bills waiting to be confirmed, where a bill paid from the fund is asked about. */
  openBillReview: () => void
  handlePurchaseWishlistItem: (id: number, customDate?: string, accountId?: string) => void
  handleUnpurchaseWishlistItem: (id: number) => void
}

/** Build the confirm-delete flow for an AI-requested ledger deletion. */
async function requestAiLedgerDelete(
  id: string,
  deps: Pick<AiActionsDeps, 'showToast' | 'setConfirmModalData'> & {
    allTransactions: Transaction[]
    handleDeleteTransaction: (id: string, transaction?: Transaction) => void
  }
): Promise<void> {
  let transaction: Transaction | undefined =
    deps.allTransactions.find(t => String(t.id) === String(id))
  if (!transaction) {
    transaction = await fetchTransactionById(id).catch(() => undefined)
  }
  if (!transaction) {
    deps.showToast('The transaction could not be found.', 'Delete unavailable', 'warning')
    return
  }
  const deletesSplitGroup = transaction.id.includes('-split-')
  const tx = transaction
  deps.setConfirmModalData({
    title: 'Delete Transaction',
    message: deletesSplitGroup
      ? `Delete "${tx.description}"? Its Income Auto-Split parent and related splits will also be deleted.`
      : tx.savingsGoalId != null
        ? `Delete "${tx.description}"? This restores the commitment's saved amount and deadline.`
      : `Delete "${tx.description}"? Confirm to continue.`,
    confirmText: 'Delete',
    onConfirm: () => deps.handleDeleteTransaction(tx.id, tx),
  })
}

/** False when the device could not keep the drafts, having said so. */
function stageDrafts(drafts: Omit<Transaction, 'id'>[], deps: AiActionsDeps): boolean {
  try {
    deps.stageAiLedgerDrafts(drafts)
    return true
  } catch (error) {
    deps.showToast(getErrorMessage(error, 'The drafts could not be kept on this device.'), 'Drafts not created', 'error')
    return false
  }
}

/** Route AI UI actions within the shared four-action server contract. */
export async function dispatchAiActions(actions: AiUiAction[], deps: AiActionsDeps): Promise<void> {
  const candidates = actions.slice(0, 50)
  const containsOnlyLedgerDrafts = candidates.length > 0 && candidates.every(action => action.type === 'openAddLedgerDraft')
  const selectedActions = containsOnlyLedgerDrafts ? candidates.slice(0, 4) : actions.slice(0, 4)

  if (containsOnlyLedgerDrafts) {
    if (deps.hideSensitive) {
      deps.showToast('Unhide balances to make record changes.', 'Sensitive mode active', 'warning')
      return
    }
    const { buildAiLedgerDraftTransactions } = await import('./aiLedgerDrafts')
    const drafts = selectedActions.flatMap(action =>
      buildAiLedgerDraftTransactions(
        (action.payload || {}) as Record<string, unknown>,
        deps.transactionCategories,
        deps.ledgerAccounts,
      )
    )
    if (drafts.length === 0) {
      deps.showToast('No valid ledger transactions were found in the AI response.', 'Drafts not created', 'warning')
      return
    }
    if (stageDrafts(drafts, deps)) deps.navigate({ tab: 'drafts' })
    return
  }

  // Every branch below records where the user should end up instead of navigating inline, and
  // the winner is applied once after the loop. An AI reply can include a follow-up navigation
  // action after creating a ledger draft, so the staged draft claims the destination and a
  // later action cannot leave the user on another tab with an unseen draft.
  const finalDestination: { target: AiNavigationTarget | null; locked: boolean } = { target: null, locked: false }
  const setDestination = (target: AiNavigationTarget) => {
    if (!finalDestination.locked) finalDestination.target = target
  }
  // Only one confirm modal can be on screen at a time — `setConfirmModalData` is a
  // plain setState, so a second confirmation-bearing action in the same batch would
  // silently replace the first. Honour the first and tell the user about the rest.
  let confirmClaimed = false
  let skippedConfirmations = 0
  for (const action of selectedActions) {
    const payload = (action.payload || {}) as Record<string, unknown>
    if (deps.hideSensitive && AI_MUTATION_TYPES.has(action.type)) {
      deps.showToast('Unhide balances to make record changes.', 'Sensitive mode active', 'warning')
      continue
    }
    if (deps.hideSensitive && action.type === 'openLedgerExport') {
      deps.showToast('Unhide balances before exporting transactions.', 'Sensitive mode active', 'warning')
      continue
    }
    if (AI_CONFIRMATION_TYPES.has(action.type)) {
      if (confirmClaimed) {
        skippedConfirmations += 1
        continue
      }
      confirmClaimed = true
    }
    if (action.type === 'openDashboard') {
      setDestination({ tab: 'dashboard' })
    } else if (action.type === 'openReports') {
      const cycle = parseCycleKey(getPayloadString(payload, 'cycleKey'))
      if (cycle) await deps.handleSelectPeriod(cycle.month, cycle.year)
      setDestination({ tab: 'reports', cycleKey: cycle ? `${cycle.year}-${String(MONTH_NAMES.indexOf(cycle.month) + 1).padStart(2, '0')}` : null })
    } else if (action.type === 'openInvestments') {
      setDestination({ tab: 'investments' })
    } else if (action.type === 'openEmergencyFund') {
      setDestination({ tab: 'stability' })
    } else if (action.type === 'openRecurring') {
      const recurringId = getPayloadString(payload, 'id')
      setDestination(recurringId ? { tab: 'recurring', recurringId } : { tab: 'recurring' })
    } else if (action.type === 'openWishlist') {
      const savingsGoalId = getPayloadNumber(payload, 'savingsGoalId')
      const section = getPayloadString(payload, 'section')
      if (savingsGoalId != null) {
        setDestination({ tab: 'wishlist', savingsGoalId: String(savingsGoalId) })
      } else if (section === 'rewards' || section === 'commitments') {
        setDestination({ tab: 'wishlist', section })
      } else {
        setDestination({ tab: 'wishlist' })
      }
    } else if (action.type === 'openLedger' || action.type === 'openLedgerExport') {
      const month = getPayloadString(payload, 'month')
      const year = getPayloadNumber(payload, 'year')
      if (month && year) {
        await deps.handleSelectPeriod(month, year)
      }
      const txTypeValue = getPayloadString(payload, 'txType')
      const txType = txTypeValue === 'inflow' || txTypeValue === 'outflow' || txTypeValue === 'transfer' ? txTypeValue : null
      const rangeValue = getPayloadString(payload, 'range')
      // "Every cycle" is the Ledger's own 'all' range, the one its global search opens with; a
      // monthly range under showAllCycles is a different, narrower view.
      const range = rangeValue === '3month' || rangeValue === '6month' || rangeValue === 'yearly'
        ? rangeValue
        : payload.allCycles === true ? 'all' : 'monthly'
      // The server has already switched month/year to this transaction's own cycle.
      const highlightedTxId = getPayloadString(payload, 'id')
      const minAmount = getPayloadNumber(payload, 'minAmount')
      const maxAmount = getPayloadNumber(payload, 'maxAmount')
      deps.handleNavigateToLedger({
        category: getPayloadString(payload, 'category') || getPayloadString(payload, 'ledgerCategory'),
        txType,
        search: getPayloadString(payload, 'search'),
        date: getPayloadString(payload, 'date'),
        startDate: getPayloadString(payload, 'startDate'),
        endDate: getPayloadString(payload, 'endDate'),
        // The filter bar stores amounts as raw input strings, not numbers.
        minAmount: minAmount != null && minAmount >= 0 ? String(minAmount) : null,
        maxAmount: maxAmount != null && maxAmount >= 0 ? String(maxAmount) : null,
        recurringOnly: payload.recurringOnly === true,
        wishlistOnly: payload.wishlistOnly === true,
        showAllCycles: range !== 'monthly',
        range,
        highlightedTxId,
      })
      setDestination(highlightedTxId ? { tab: 'ledger', ledgerTxId: highlightedTxId } : { tab: 'ledger' })
      if (action.type === 'openLedgerExport') {
        deps.setAiLedgerExportRequest({ nonce: deps.nextNonce() })
      }
    } else if (action.type === 'openAddLedgerDraft') {
      const { buildAiLedgerDraftTransactions } = await import('./aiLedgerDrafts')
      const drafts = buildAiLedgerDraftTransactions(payload, deps.transactionCategories, deps.ledgerAccounts)
      if (drafts.length === 0) {
        deps.showToast('No valid ledger transactions were found in the AI response.', 'Drafts not created', 'warning')
        continue
      }
      if (!stageDrafts(drafts, deps)) continue
      setDestination({ tab: 'drafts' })
      finalDestination.locked = true
    } else if (action.type === 'openAddRecurringDraft') {
      deps.setAiRecurringDraft({ nonce: deps.nextNonce(), fields: capitalizePayloadField(payload, 'name') })
      setDestination({ tab: 'recurring' })
    } else if (action.type === 'openAddWishlistDraft') {
      deps.setAiWishlistDraft({ nonce: deps.nextNonce(), fields: capitalizePayloadField(payload, 'name') })
      setDestination({ tab: 'wishlist', section: 'rewards' })
    } else if (action.type === 'openAddSavingsGoalDraft') {
      deps.setAiSavingsGoalDraft({ nonce: deps.nextNonce(), fields: capitalizePayloadField(payload, 'name') })
      setDestination({ tab: 'wishlist' })
    } else if (action.type === 'openEditLedgerDraft') {
      if (deps.hideSensitive) {
        deps.showToast('Unhide balances to make changes.', 'Sensitive mode active', 'warning')
        continue
      }
      const id = getPayloadString(payload, 'id')
      const changes = payload.changes && typeof payload.changes === 'object' ? payload.changes as Record<string, unknown> : {}
      if (id) {
        deps.setAiLedgerEditDraft({ nonce: deps.nextNonce(), id, changes })
        setDestination({ tab: 'ledger', ledgerTxId: id })
      }
    } else if (action.type === 'openEditRecurringDraft') {
      if (deps.hideSensitive) {
        deps.showToast('Unhide balances to make changes.', 'Sensitive mode active', 'warning')
        continue
      }
      const id = getPayloadString(payload, 'id')
      const changes = payload.changes && typeof payload.changes === 'object' ? payload.changes as Record<string, unknown> : {}
      if (id) {
        deps.setAiRecurringEditDraft({ nonce: deps.nextNonce(), id, changes })
        setDestination({ tab: 'recurring', recurringId: id })
      }
    } else if (action.type === 'openEditWishlistDraft') {
      if (deps.hideSensitive) {
        deps.showToast('Unhide balances to make changes.', 'Sensitive mode active', 'warning')
        continue
      }
      const id = getPayloadNumber(payload, 'id')
      const changes = payload.changes && typeof payload.changes === 'object' ? payload.changes as Record<string, unknown> : {}
      if (id != null) {
        deps.setAiWishlistEditDraft({ nonce: deps.nextNonce(), id, changes })
        setDestination({ tab: 'wishlist', section: 'rewards' })
      }
    } else if (action.type === 'openEditSavingsGoalDraft') {
      if (deps.hideSensitive) {
        deps.showToast('Unhide balances to make changes.', 'Sensitive mode active', 'warning')
        continue
      }
      const id = getPayloadNumber(payload, 'id')
      const changes = payload.changes && typeof payload.changes === 'object' ? payload.changes as Record<string, unknown> : {}
      if (id != null && Object.keys(changes).length > 0) {
        deps.setAiSavingsGoalEditDraft({ nonce: deps.nextNonce(), id, changes })
        setDestination({ tab: 'wishlist' })
      }
    } else if (action.type === 'requestDeleteLedger') {
      const id = getPayloadString(payload, 'id')
      if (id) {
        await deps.requestDeleteLedger(id)
        setDestination({ tab: 'ledger', ledgerTxId: id })
      }
    } else if (action.type === 'requestDeleteRecurring') {
      const id = getPayloadString(payload, 'id')
      if (id) {
        deps.requestDeletePayment(id)
        setDestination({ tab: 'recurring', recurringId: id })
      }
    } else if (action.type === 'requestDeleteWishlist') {
      const id = getPayloadNumber(payload, 'id')
      if (id != null) {
        deps.requestDeleteWishlistItem(id)
        setDestination({ tab: 'wishlist', section: 'rewards' })
      }
    } else if (action.type === 'toggleRecurring' || action.type === 'updateRecurringReminder') {
      const recurringId = dispatchAiRecurringSettingAction(action, deps)
      if (recurringId) setDestination({ tab: 'recurring', recurringId })
    } else if (action.type === 'requestConfirmRecurringBill' || action.type === 'requestDiscardRecurringBill') {
      const id = getPayloadString(payload, 'id')
      const requestedDate = getPayloadString(payload, 'date')
      const pending = deps.getPendingNotifications().find(notification =>
        notification.recurringPaymentId === id && (!requestedDate || notification.billingDate === requestedDate)
      )
      if (!pending) {
        deps.showToast('No matching pending bill was found in the active cycle.', 'Bill action unavailable', 'warning')
        continue
      }
      const isDiscard = action.type === 'requestDiscardRecurringBill'
      // A plain yes would leave the put-back question unanswered, and the money counted as owed. On a
      // bill whose amount varies it would record the estimate as what was paid.
      const bill = deps.allRecurringPayments.find(candidate => candidate.id === pending.recurringPaymentId)
      if (!isDiscard && (isPaidFromFund(pending) || isVariableBill(bill))) {
        deps.openBillReview()
        setDestination({ tab: 'recurring', recurringId: pending.recurringPaymentId })
        continue
      }
      deps.setConfirmModalData({
        title: isDiscard ? 'Discard Scheduled Bill' : 'Confirm Bill Paid',
        message: isDiscard
          ? `Discard "${pending.name}" for ${pending.billingDate}? No expense will be recorded for this cycle.`
          : `Mark "${pending.name}" as paid on ${requestedDate || pending.billingDate}?`,
        confirmText: isDiscard ? 'Discard' : 'Confirm Paid',
        onConfirm: () => {
          if (isDiscard) deps.handleDiscardSubscription(pending)
          else deps.handleConfirmSubscription(pending, requestedDate || pending.billingDate)
          deps.navigate({ tab: 'recurring', recurringId: pending.recurringPaymentId })
        },
      })
      setDestination({ tab: 'recurring', recurringId: pending.recurringPaymentId })
    } else if (action.type === 'requestPurchaseWishlist' || action.type === 'requestUnpurchaseWishlist') {
      const id = getPayloadNumber(payload, 'id')
      const item = id == null ? undefined : deps.allWishlist.find(w => Number(w.id) === id)
      if (!item) {
        deps.showToast('The reward could not be found.', 'Reward action unavailable', 'warning')
        continue
      }
      const undoPurchase = action.type === 'requestUnpurchaseWishlist'
      // Mirror exactly what the Wishlist card allows, so the assistant can never open a
      // confirmation for a claim the user could not make by hand: the goal must still be open
      // and the Rewards bucket must already cover its full price.
      if (!undoPurchase) {
        if (item.isPurchased) {
          deps.showToast(`"${item.name}" has already been claimed.`, 'Already claimed', 'info')
          setDestination({ tab: 'wishlist', section: 'rewards' })
          continue
        }
        if (deps.getRewardsBalance() < item.price) {
          deps.showToast(
            `"${item.name}" is not claimable yet — the Rewards bucket does not cover its price.`,
            'Not enough in Rewards',
            'warning',
          )
          setDestination({ tab: 'wishlist', section: 'rewards' })
          continue
        }
      }
      const rewardsAccounts = deps.ledgerAccounts.filter(account =>
        !account.isArchived && account.bucket === 'Rewards')
      const claimAccount = rewardsAccounts.length === 1 ? rewardsAccounts[0] : undefined
      deps.setConfirmModalData({
        title: undoPurchase ? 'Undo Reward Claim' : claimAccount ? 'Claim Reward' : 'Choose Reward Account',
        message: undoPurchase
          ? `Undo the purchase of "${item.name}" and remove its linked ledger transaction?`
          : claimAccount
            ? `Claim "${item.name}" from ${claimAccount.name} and create its linked Rewards transaction?`
            : `Open "${item.name}" to choose the Rewards account for its linked transaction.`,
        confirmText: undoPurchase ? 'Undo Purchase' : claimAccount ? 'Claim' : 'Open Reward',
        onConfirm: () => {
          if (undoPurchase) deps.handleUnpurchaseWishlistItem(item.id)
          else if (claimAccount) deps.handlePurchaseWishlistItem(item.id, undefined, claimAccount.id)
          deps.navigate({ tab: 'wishlist', wishlistItemId: String(item.id) })
        },
      })
      setDestination({ tab: 'wishlist', section: 'rewards' })
    }
  }
  if (finalDestination.target) deps.navigate(finalDestination.target)
  if (skippedConfirmations > 0) {
    deps.showToast(
      `${skippedConfirmations} more ${skippedConfirmations === 1 ? 'change needs' : 'changes need'} confirming. Ask again once you have answered this one.`,
      'One confirmation at a time',
      'info',
    )
  }
}
