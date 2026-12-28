import type { LedgerAccount, Transaction } from '../../types'
import { createFinalId, type OutboxPayload } from '../../lib/outbox'
import { triggerHaptic } from '../../lib/haptics'
import type { UseOutboxResult } from '../../lib/useOutbox'
import type { AppDialogs } from '../useAppDialogs'
import type { LedgerAccountReconcileInput } from '../../lib/api/accounts'
import { roundMoney } from '../../lib/money'
import { sanitizeReconciliationOperationId } from '../../lib/reconciliationOperationId'

interface LedgerAccountActionDependencies {
  accounts: LedgerAccount[]
  guardSensitive: () => boolean
  enqueue: UseOutboxResult['enqueue']
  mutateQueue: UseOutboxResult['mutateQueue']
  snapshotForUndo: UseOutboxResult['snapshotForUndo']
  setConfirmModalData: AppDialogs['setConfirmModalData']
  showToast?: (message: string, title?: string, tone?: import('../../components/ui/ToastViewport').ToastTone, action?: import('../../components/ui/ToastViewport').ToastAction) => void
  isServerAwakeRef?: React.RefObject<boolean> | { current: boolean }
}

export interface LedgerAccountInput {
  id?: string
  name: string
  bucket: LedgerAccount['bucket']
  kind: LedgerAccount['kind']
  openingAmount?: number
  isArchived?: boolean
  /** Omitted keeps the stored limit; null clears it. */
  creditLimit?: number | null
  /** Omitted keeps the stored statement day; null clears it. */
  statementDay?: number | null
}

export function createLedgerAccountActions(deps: LedgerAccountActionDependencies) {
  const {
    accounts,
    guardSensitive,
    enqueue,
    mutateQueue,
    snapshotForUndo,
    setConfirmModalData,
    showToast,
    isServerAwakeRef,
  } = deps

  const handleAddAccount = (value: LedgerAccountInput) => {
    if (!guardSensitive()) return
    const id = value.id ?? createFinalId('ledgerAccount')
    const openingAmount = Number.isFinite(value.openingAmount) ? roundMoney(value.openingAmount ?? 0) : 0
    const payload: OutboxPayload = {
      id,
      name: value.name.trim(),
      bucket: value.bucket,
      kind: value.kind,
      isArchived: false,
      openingAmount,
      remaining: openingAmount,
      ...(value.creditLimit !== undefined ? { creditLimit: value.creditLimit } : {}),
      ...(value.statementDay !== undefined ? { statementDay: value.statementDay } : {}),
    }
    mutateQueue(previous => enqueue(previous, 'ledgerAccount', 'add', id, payload))
  }

  const handleUpdateAccount = (id: string, value: LedgerAccountInput) => {
    if (!guardSensitive()) return
    const previous = accounts.find(account => account.id === id)
    if (previous && value.isArchived && !previous.isArchived) {
      const hasOtherLiveAccount = accounts.some(account =>
        account.id !== id && account.bucket === previous.bucket && !account.isArchived,
      )
      if (!hasOtherLiveAccount) {
        setConfirmModalData({
          title: 'Keep one account open',
          message: 'Every bucket needs one open account. Add another before closing this one.',
          confirmText: 'Close',
          onConfirm: () => undefined,
        })
        return
      }
    }
    snapshotForUndo('ledgerAccount', id, previous)
    const isArchived = value.isArchived ?? false
    // Only the server knows the close date and what was charged since it. A new statement day
    // makes the old figures wrong, so they read as unknown until the server answers.
    const isStatementDayChanged = value.statementDay !== undefined
      && (previous?.statementDay ?? null) !== value.statementDay
    mutateQueue(queue => enqueue(queue, 'ledgerAccount', 'update', id, {
      ...value,
      name: value.name.trim(),
      isArchived,
      ...(isStatementDayChanged ? { statementDate: null, chargedSinceStatement: null } : {}),
      undoSnapshot: previous,
    }))
  }

  const handleDeleteAccount = (id: string) => {
    if (!guardSensitive()) return
    void triggerHaptic(30)
    const previous = accounts.find(account => account.id === id)
    snapshotForUndo('ledgerAccount', id, previous)
    mutateQueue(queue => enqueue(queue, 'ledgerAccount', 'delete', id, {
      name: previous?.name,
      undoSnapshot: previous,
    }))
  }

  const requestDeleteAccount = (id: string) => {
    if (!guardSensitive()) return
    const account = accounts.find(item => item.id === id)
    setConfirmModalData({
      title: 'Delete account',
      message: `Delete “${account?.name || 'this account'}”? Accounts with ledger activity must be archived instead.`,
      confirmText: 'Delete',
      onConfirm: () => handleDeleteAccount(id),
    })
  }

  /** False when the correction was refused, so the sheet that sent it can keep what was typed. */
  const handleReconcileAccounts = (input: LedgerAccountReconcileInput): boolean => {
    if (isServerAwakeRef && !isServerAwakeRef.current) {
      showToast?.('A new balance is checked against your live records first, so it needs a connection. What you typed is still here.', 'Connect to save this balance', 'warning')
      return false
    }
    if (!guardSensitive()) return false
    const undoTargets = input.targets.map(target => {
      const account = target.id ? accounts.find(candidate => candidate.id === target.id) : undefined
      return account
        ? {
            id: account.id,
            name: account.name,
            bucket: account.bucket,
            kind: account.kind,
            creditLimit: account.creditLimit ?? null,
            expectedCurrent: target.target,
            target: account.remaining,
            isArchived: account.isArchived,
            expectedName: target.name,
            expectedKind: target.kind,
            expectedIsArchived: target.isArchived,
          }
        : {
            ...target,
            expectedCurrent: target.target,
            target: 0,
            isArchived: true,
            expectedName: target.name,
            expectedKind: target.kind,
            expectedIsArchived: target.isArchived,
          }
    })
    // The server never sets a non-card below zero, so a reversal that would put an overdraft back
    // (a settled bill had left the account short, and this reconciliation cleared it) would only
    // fail on sync. Such a reconciliation is not offered for Undo. Untouched overdrawn siblings
    // are sent back unchanged and do not count. The kind is compared directly: the card helpers
    // module is lazy, and this file is on the eager startup path.
    const undoRestoresOverdraft = undoTargets.some(target =>
      target.kind !== 'CreditCard' && target.target <= -0.005
        && Math.abs(target.target - target.expectedCurrent) >= 0.005)
    const undoExpectedBucketTotal = roundMoney(
      undoTargets.reduce((sum, target) => sum + target.expectedCurrent, 0),
    )
    mutateQueue(queue => enqueue(queue, 'ledgerAccountReconcile', 'add', input.operationId, {
      name: `${input.bucket} account reconciliation`,
      description: `Reconcile ${input.bucket} account balances`,
      reconciliation: input,
      undoReconciliation: undoRestoresOverdraft ? undefined : {
        ...input,
        operationId: sanitizeReconciliationOperationId(`${input.operationId}-undo`),
        expectedBucketTotal: undoExpectedBucketTotal,
        targets: undoTargets,
      },
    }))
    return true
  }

  // A rebate depends on its payment. Keep the pair in one bulk request: the server stops at the
  // first invalid row, and retries replay the same IDs rather than sending an orphan rebate.
  const handleSettleCard = (transactions: ReadonlyArray<Omit<Transaction, 'id'>>) => {
    if (!guardSensitive() || transactions.length === 0) return
    const postedAt = Date.now()
    const rows = transactions.map((transaction, index) => ({
      ...transaction,
      id: createFinalId('transaction'),
      postedAt: new Date(postedAt + index).toISOString(),
    }))
    mutateQueue(queue => rows.length === 1
      ? enqueue(queue, 'transaction', 'add', rows[0].id, rows[0])
      : enqueue(queue, 'transaction', 'bulkAdd', rows[0].id, { transactions: rows, description: transactions[0].description }))
  }

  return {
    handleAddAccount,
    handleSettleCard,
    handleUpdateAccount,
    handleDeleteAccount,
    requestDeleteAccount,
    handleReconcileAccounts,
  }
}
