import { useEffect, useState } from 'react'
import type { useAppDialogs } from './useAppDialogs'
import type { useFinancialData } from './useFinancialData'
import { canReviewFailedOpWhileMasked } from '../lib/outboxSettingProjection'
import { lazyScreen } from '../lib/lazyScreen'
import { MissingSheet } from '../components/MissingScreen'

const FailedSyncModal = lazyScreen(() => import('../components/FailedSyncModal').then(module => ({ default: module.FailedSyncModal })), MissingSheet)
const AccountPlacementReviewSheet = lazyScreen(() => import('../components/AccountPlacementReviewSheet').then(module => ({ default: module.AccountPlacementReviewSheet })), MissingSheet)

export interface FailedSyncOverlaysProps {
  hideSensitive: boolean
  dialogs: Pick<ReturnType<typeof useAppDialogs>, 'showFailedOpsModal' | 'setShowFailedOpsModal'>
  financial: Pick<ReturnType<typeof useFinancialData>,
    | 'failedOps' | 'discardFailedOp' | 'discardAllFailedOps' | 'retryFailedOp'
    | 'allAccounts' | 'allRecurringPayments' | 'resolveAccountPlacementOps'> & {
      retryAllFailedOps?: () => void
      handleReturnRefusedToDrafts?: (operationId: string) => Promise<boolean>
    }
  /** Opens the drafts. Left out where there are none to open yet, as before the first account. */
  onOpenDrafts?: () => void
}

/**
 * Where a failed-sync toast's action leads: the failed-changes dialog and the account placement
 * review it can open. Mounted by the app shell and by the first-run account gate alike, because a
 * rejected write can surface on either.
 */
export function FailedSyncOverlays({ dialogs, financial, hideSensitive, onOpenDrafts }: FailedSyncOverlaysProps) {
  const [isAccountReviewOpen, setIsAccountReviewOpen] = useState(false)
  const visibleFailedOps = hideSensitive
    ? financial.failedOps.filter(canReviewFailedOpWhileMasked).map(op => ({
      ...op,
      lastError: 'The preference could not be saved.',
    }))
    : financial.failedOps

  useEffect(() => {
    if (!hideSensitive) return
    setIsAccountReviewOpen(false)
    if (visibleFailedOps.length === 0) dialogs.setShowFailedOpsModal(false)
  }, [hideSensitive, visibleFailedOps.length, dialogs.setShowFailedOpsModal])

  if (hideSensitive && visibleFailedOps.length === 0) return null

  return (
    <>
      <FailedSyncModal
        isOpen={dialogs.showFailedOpsModal}
        failedOps={visibleFailedOps}
        onClose={() => dialogs.setShowFailedOpsModal(false)}
        onDiscard={financial.discardFailedOp}
        onDiscardAll={hideSensitive
          ? () => visibleFailedOps.forEach(op => financial.discardFailedOp(op.id))
          : financial.discardAllFailedOps}
        onRetry={financial.retryFailedOp}
        onReturnToDrafts={hideSensitive || !onOpenDrafts || !financial.handleReturnRefusedToDrafts ? undefined : id => {
          void financial.handleReturnRefusedToDrafts!(id).then(returned => {
            if (!returned) return
            dialogs.setShowFailedOpsModal(false)
            onOpenDrafts()
          })
        }}
        onRetryAll={hideSensitive
          ? () => visibleFailedOps.filter(op => !op.needsAccountReview).forEach(op => financial.retryFailedOp(op.id))
          : financial.retryAllFailedOps ?? (() => visibleFailedOps.filter(op => !op.needsAccountReview).forEach(op => financial.retryFailedOp(op.id)))}
        onOpenAccountReview={() => {
          dialogs.setShowFailedOpsModal(false)
          setIsAccountReviewOpen(true)
        }}
      />

      {!hideSensitive && <AccountPlacementReviewSheet
        isOpen={isAccountReviewOpen}
        failedOps={financial.failedOps}
        accounts={financial.allAccounts}
        recurringPayments={financial.allRecurringPayments}
        onClose={() => setIsAccountReviewOpen(false)}
        onResolve={(operation, selections) => {
          financial.resolveAccountPlacementOps(operation, selections)
          setIsAccountReviewOpen(false)
        }}
      />}
    </>
  )
}
