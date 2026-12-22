// The savings-goal actions that move money, plus the confirmation copy that goes with them.
//
// These live in their own module, imported on demand by useFinancialData, for two reasons:
//
// 1. Bundle: useFinancialData is on the eager critical path, and none of this is reachable until
//    the user opens the (lazily-loaded) Rewards view and taps something. Keeping the bodies and
//    their user-facing strings here keeps them out of the entry chunk.
// 2. Correctness: every one of these needs the authoritative bucket balance so the server can
//    enforce SUM(earmarked) <= balance. They are deliberately online-only rather than outbox ops,
//    because a replayed op could apply against a pool that has since changed.

import type { SavingsGoal, Transaction } from '../types'
import type { ToastAction } from '../components/ui/ToastViewport'
import { getErrorMessage, getStatus } from '../lib/errors'
import { buildMutationSuccessToast, buildUndoSuccessToast } from '../lib/mutationToast'
import { formatCommitmentDate } from '../lib/commitmentProgress'
import { financialCalendarDate, financialDate } from '../lib/financialDate'
import { createFinalId } from '../lib/outbox'
import { nextRecurringDeadline } from '../lib/savingsGoals'
import { formatCurrencyVal } from '../lib/utils'
import { collectRefreshHints, type RefreshSlice } from '../lib/refreshSlices'

type ToastTone = 'info' | 'success' | 'warning' | 'error'

export interface SavingsGoalActionDeps {
  currency: string
  commitGoals: (goals: SavingsGoal[]) => void
  commitGoal: (goal: SavingsGoal) => void
  getGoalName: (id: number) => string | undefined
  getGoal?: (id: number) => SavingsGoal | undefined
  beginDirectSync?: (ids: Array<string | number>) => void
  endDirectSync?: (ids: Array<string | number>) => void
  getActiveGoalIds?: () => number[]
  addPendingLedgerTransaction?: (transaction: Transaction) => void
  replacePendingLedgerTransaction?: (pendingId: string, transaction: Transaction) => void
  removePendingLedgerTransaction?: (id: string) => void
  setDeletingTransactionId?: (id: string | null) => void
  refreshAll: (refreshSlices?: readonly RefreshSlice[]) => Promise<void>
  showToast: (message: string, title?: string, tone?: ToastTone, action?: ToastAction) => void
}

/**
 * Returns the rejection message when the move was refused, or `null` when it
 * succeeded (or was already reported, as with the offline notice). The caller
 * keeps its sheet open and renders the message on the amount field: an
 * over-commit is an answer about the number the user just typed, and a toast
 * for it would land behind the sheet that produced it.
 */
export async function contributeToGoal(
  deps: SavingsGoalActionDeps,
  id: number,
  amount: number,
): Promise<string | null> {
  if (!isOnline()) {
    showOnlineOnlyMessage(deps, 'Moving money into a savings goal needs a live connection so the current bucket balance can be checked.')
    return null
  }
  const { contributeToSavingsGoal, fetchSavingsGoals } = await import('../lib/api/savingsGoals')
  // What the user was looking at. If a first attempt went through and only its answer was lost, the
  // server now holds something else and refuses the retry instead of moving the money twice.
  const expectedEarmarkedAmount = deps.getGoal?.(id)?.earmarkedAmount
  deps.beginDirectSync?.([id])
  try {
    const { value: { goal, appliedAmount, appliedCycleFunding }, hints } = await collectRefreshHints(
      () => contributeToSavingsGoal(id, amount, { expectedEarmarkedAmount }))
    // The move is done from here on. The answer already carries the goal, so nothing that fails
    // afterwards can report it as refused and invite a second one.
    deps.commitGoal(goal)
    await deps.refreshAll(hintedSlices(hints))
    // The server clamps a top-up at the target and a release at zero, so describe and reverse
    // what it applied rather than what was typed.
    if (appliedAmount === 0) {
      deps.showToast('Nothing needed to move: this goal was already at that limit.', 'No change', 'info')
      return null
    }
    const copy = buildMutationSuccessToast({
      entity: 'Savings Goal',
      action: 'Updated',
      recordName: deps.getGoalName(id),
      messageSuffix: appliedAmount > 0
        ? `${formatCurrencyVal(Math.abs(appliedAmount), deps.currency)} was moved into this goal.`
        : `${formatCurrencyVal(Math.abs(appliedAmount), deps.currency)} was released back to ${freeMoneyOf(deps.getGoal?.(id))}.`,
    })
    const undoAmount = -appliedAmount
    deps.showToast(copy.message, copy.title, copy.tone, {
      label: 'Undo',
      onAction: () => {
        if (!isOnline()) {
          showOnlineOnlyMessage(deps, 'Undoing this move needs a live connection.')
          return
        }
        deps.beginDirectSync?.([id])
        void (async () => {
          try {
            const { contributeToSavingsGoal } = await import('../lib/api/savingsGoals')
            const { value: undone, hints } = await collectRefreshHints(() => contributeToSavingsGoal(id, undoAmount,
              appliedCycleFunding === undefined ? {} : { cycleFundingChange: -appliedCycleFunding }))
            deps.commitGoal(undone.goal)
            await deps.refreshAll(hintedSlices(hints))
            // The goal can have been emptied or filled since, leaving nothing for the Undo to move.
            if (undone.appliedAmount === 0) {
              deps.showToast('Nothing was left to move back: this goal has changed since.', 'No change', 'info')
              return
            }
            const undoCopy = buildUndoSuccessToast(deps.getGoalName(id) ?? 'goal', 'savings goal')
            deps.showToast(undoCopy.message, undoCopy.title, undoCopy.tone)
          } catch (err: unknown) {
            deps.showToast(getErrorMessage(err, 'Could not undo the move.'), 'Undo failed', 'error')
          } finally {
            deps.endDirectSync?.([id])
          }
        })()
      },
    })
    return null
  } catch (error: unknown) {
    // A refusal means this page is behind the server, so show what it holds now beside the message.
    if (getStatus(error) === 409) {
      await fetchSavingsGoals().then(deps.commitGoals, () => undefined)
    }
    // The likeliest failure is the server rejecting an over-commit against a balance the client
    // thought was larger. Surface its message rather than a generic one.
    return getErrorMessage(error, 'That money could not be moved.')
  } finally {
    deps.endDirectSync?.([id])
  }
}

export async function recordInterestOnGoal(
  deps: SavingsGoalActionDeps,
  id: number,
  amount: number,
  accountId: string,
  operationId: string,
): Promise<string | null> {
  if (!isOnline()) {
    showOnlineOnlyMessage(deps, 'Recording interest needs a live connection so your account balance can be updated.')
    return null
  }
  const { recordSavingsGoalInterest } = await import('../lib/api/savingsGoals')
  deps.beginDirectSync?.([id])
  try {
    const { value: goal, hints } = await collectRefreshHints(() => recordSavingsGoalInterest(id, amount, accountId, operationId))
    // Balances first, as in completeGoal: a raised earmark against an account that has not been
    // credited yet would take the interest out of free money until the refresh lands.
    try {
      await deps.refreshAll(hintedSlices(hints))
    } finally {
      deps.commitGoal(goal)
    }
    const goalName = deps.getGoalName(id) ?? 'this goal'
    const copy = buildMutationSuccessToast({
      entity: 'Interest',
      action: 'Recorded',
      message: `${formatCurrencyVal(amount, deps.currency)} of interest was added to ${goalName}. What you can spend is unchanged.`,
    })
    deps.showToast(copy.message, 'Interest recorded', copy.tone)
    return null
  } catch (error: unknown) {
    return getErrorMessage(error, 'That interest could not be recorded.')
  } finally {
    deps.endDirectSync?.([id])
  }
}

export async function fundGoalsForCycle(
  deps: SavingsGoalActionDeps,
  fundingBucket: import('../types').SavingsGoalFundingBucket = 'Rewards',
): Promise<void> {
  if (!isOnline()) {
    showOnlineOnlyMessage(deps, `Funding goals for a new cycle needs a live connection so the current ${fundingBucket} balance can be checked.`)
    return
  }
  const { fundSavingsGoalsForCycle } = await import('../lib/api/savingsGoals')
  const syncIds = ['savings-goals-fund', `savings-goals-fund:${fundingBucket}`, ...(deps.getActiveGoalIds?.() ?? [])]
  deps.beginDirectSync?.(syncIds)
  try {
    const { value: result, hints } = await collectRefreshHints(() => fundSavingsGoalsForCycle(fundingBucket))
    deps.commitGoals(result.goals)
    await deps.refreshAll(hintedSlices(hints))
    const funded = result.totalGranted > 0
    if (funded) {
      const copy = buildMutationSuccessToast({
        entity: 'Savings Goals',
        action: 'Funded',
        message: `${fundingBucket} commitments were funded for this cycle. ${formatCurrencyVal(result.totalGranted, deps.currency)} was set aside. ${formatCurrencyVal(result.freeToSpend, deps.currency)} remains free in ${fundingBucket}.`,
      })
      const undoAction = result.actionId ? {
        label: 'Undo',
        onAction: () => {
          void (async () => {
            if (!isOnline()) {
              showOnlineOnlyMessage(deps, 'Undoing cycle funding needs a live connection so later commitment changes cannot be overwritten.')
              return
            }
            const undoSyncIds = ['savings-goals-fund-undo', ...(deps.getActiveGoalIds?.() ?? [])]
            deps.beginDirectSync?.(undoSyncIds)
            try {
              const { undoSavingsGoalsCycleFunding } = await import('../lib/api/savingsGoals')
              const { value: goals, hints } = await collectRefreshHints(() => undoSavingsGoalsCycleFunding(result.actionId!))
              deps.commitGoals(goals)
              await deps.refreshAll(hintedSlices(hints))
              const undoCopy = buildUndoSuccessToast(`${fundingBucket} commitments`, 'cycle funding')
              deps.showToast(undoCopy.message, undoCopy.title, undoCopy.tone)
            } catch (error) {
              deps.showToast(getErrorMessage(error, 'Cycle funding could not be undone.'), 'Undo failed', 'error')
            } finally {
              deps.endDirectSync?.(undoSyncIds)
            }
          })()
        },
      } : undefined
      if (undoAction) deps.showToast(copy.message, copy.title, copy.tone, undoAction)
      else deps.showToast(copy.message, copy.title, copy.tone)
    } else {
      deps.showToast(`${formatCurrencyVal(result.freeToSpend, deps.currency)} remains free in ${fundingBucket}.`, 'Nothing set aside', 'info')
    }
  } catch (error: unknown) {
    deps.showToast(getErrorMessage(error), 'Could not fund your goals', 'error')
  } finally {
    deps.endDirectSync?.(syncIds)
  }
}

export async function completeGoal(deps: SavingsGoalActionDeps, id: number, accountId?: string): Promise<void> {
  if (!isOnline()) {
    showOnlineOnlyMessage(deps, 'Completing a savings goal needs a live connection so its linked ledger transaction and rollback snapshot stay authoritative.')
    return
  }
  const { completeSavingsGoal } = await import('../lib/api/savingsGoals')
  const goal = deps.getGoal?.(id)
  const pendingTransaction = goal ? createPendingCompletionTransaction(goal, accountId) : undefined
  const syncIds = [String(id), ...(pendingTransaction ? [pendingTransaction.id] : [])]
  deps.beginDirectSync?.(syncIds)
  if (pendingTransaction) deps.addPendingLedgerTransaction?.(pendingTransaction)
  try {
    const { value: result, hints } = await collectRefreshHints(() => completeSavingsGoal(id, accountId, pendingTransaction?.id, pendingTransaction?.postedAt))
    if (pendingTransaction) {
      deps.replacePendingLedgerTransaction?.(pendingTransaction.id, result.transaction)
    }
    // Committed only once the authoritative refresh has landed, and in a `finally` so a failed
    // refresh still records the completion. Zeroing the earmark first released it from the pool
    // while the matching Rewards spend was still absent from the dashboard — the optimistic
    // dashboard reads queued ops, not this direct row — so free-to-spend briefly claimed the
    // completed amount twice, which is long enough to claim a reward against money already gone.
    try {
      await deps.refreshAll(hintedSlices(hints))
    } finally {
      deps.commitGoal(result.goal)
    }
    // replacePendingLedgerTransaction swaps the local placeholder id for the server id.
    // Remove that server-shaped projection after the authoritative refresh; removing the old
    // placeholder would leave a hidden duplicate that resurfaces after the real row is deleted.
    if (pendingTransaction) deps.removePendingLedgerTransaction?.(result.transaction.id)
    const spent = formatCurrencyVal(Math.abs(result.transaction.amount), deps.currency)
    const copy = buildMutationSuccessToast({
      entity: 'Savings Goal',
      action: result.goal.isRecurring ? 'Rolled Forward' : 'Completed',
      recordName: result.goal.name,
      messageSuffix: `${spent} was spent from ${result.goal.fundingBucket} and recorded in your ledger.`,
    })
    deps.showToast(copy.message, copy.title, copy.tone, {
      label: 'Undo',
      onAction: () => {
        if (!isOnline()) {
          showOnlineOnlyMessage(deps, 'Undoing a completed savings goal needs a live connection so the linked ledger row and goal snapshot stay consistent.')
          return
        }
        void (async () => {
          const undoSyncIds = [result.transaction.id, String(result.goal.id)]
          deps.beginDirectSync?.(undoSyncIds)
          deps.setDeletingTransactionId?.(result.transaction.id)
          try {
            const { deleteTransaction } = await import('../lib/api/transactions')
            const { hints } = await collectRefreshHints(() => deleteTransaction(result.transaction.id))
            await deps.refreshAll(hintedSlices(hints))
            deps.removePendingLedgerTransaction?.(result.transaction.id)
            if (goal) deps.commitGoal(goal)
            const undoCopy = buildUndoSuccessToast(result.goal.name, 'savings goal')
            deps.showToast(undoCopy.message, undoCopy.title, undoCopy.tone)
          } catch (error: unknown) {
            deps.showToast(getErrorMessage(error), 'Could not undo completion', 'error')
          } finally {
            deps.setDeletingTransactionId?.(null)
            deps.endDirectSync?.(undoSyncIds)
          }
        })()
      },
    })
  } catch (error: unknown) {
    if (pendingTransaction) deps.removePendingLedgerTransaction?.(pendingTransaction.id)
    deps.showToast(getErrorMessage(error), 'Could not complete this goal', 'error')
  } finally {
    deps.endDirectSync?.(syncIds)
  }
}

function isOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false
}

function hintedSlices(hints: { seen: boolean; requiresFull: boolean; slices: RefreshSlice[] }): readonly RefreshSlice[] | undefined {
  return hints.seen && !hints.requiresFull && hints.slices.length > 0 ? hints.slices : undefined
}

function showOnlineOnlyMessage(deps: SavingsGoalActionDeps, message: string): void {
  deps.showToast(message, 'Available online only', 'warning')
}

function createPendingCompletionTransaction(goal: SavingsGoal, accountId?: string): Transaction {
  const now = new Date()
  const postedAt = now.toISOString()
  return {
    // This is the final ledger ID, not a disposable placeholder. A lost completion response can
    // therefore be retried without creating a second expense, and optimistic account attribution
    // exactly matches the server row from the first frame.
    id: createFinalId('transaction'),
    // The financial day, not the UTC one: just after midnight in Kuala Lumpur the UTC slice is
    // still yesterday, and the row would land in the previous day (or cycle) until the server answered.
    date: financialDate(now),
    postedAt,
    description: `Completed commitment: ${goal.name}`,
    category: 'Other',
    ledgerCategory: goal.fundingBucket,
    amount: -Math.abs(goal.earmarkedAmount),
    savingsGoalId: goal.id,
    accountId: accountId ?? null,
    // Planned spending, never money owed back to the Stability fund; the server records the same.
    stabilityReloadIntent: 'NotRequired',
    excludeFromAutocomplete: true,
    isPendingSync: true,
  }
}

/** Where released money goes, named when the goal is known. */
function freeMoneyOf(goal: SavingsGoal | undefined): string {
  return goal ? `free ${goal.fundingBucket}` : 'its bucket'
}

/** Confirmation copy for deleting a goal. Deleting only releases the earmark; no money moves. */
export function describeDeleteGoal(goal: SavingsGoal | undefined, currency: string) {
  return {
    title: 'Delete Savings Goal',
    message: goal && goal.earmarkedAmount > 0
      ? `Delete "${goal.name}"? ${formatCurrencyVal(goal.earmarkedAmount, currency)} returns to free ${goal.fundingBucket}; no ledger money moves.`
      : `Delete "${goal?.name || 'this savings goal'}"? This removes the commitment from ${goal ? `your ${goal.fundingBucket.toLowerCase()} pool` : 'its pool'}.`,
    confirmText: 'Delete',
  }
}

/** Confirmation copy for completing a goal, or rolling a recurring one forward. */
export function describeCompleteGoal(goal: SavingsGoal | undefined, currency: string) {
  const amount = formatCurrencyVal(goal?.earmarkedAmount ?? 0, currency)
  if (goal?.isRecurring) {
    return {
      title: 'Complete This Round',
      message: `Mark "${goal.name}" done? ${amount} is recorded in ${goal.fundingBucket}. The next one is due ${formatCommitmentDate(nextRecurringDeadline(goal, financialCalendarDate()))}; deleting that entry restores this round.`,
      confirmText: 'Roll Forward',
    }
  }
  return {
    title: 'Complete Savings Goal',
    message: `Mark "${goal?.name || 'this goal'}" done? ${amount} is recorded in ${goal?.fundingBucket ?? 'its bucket'}. Deleting that ledger entry restores the commitment.`,
    confirmText: 'Complete',
  }
}
