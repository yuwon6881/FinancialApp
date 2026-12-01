import { lazy, useEffect, useState } from 'react'
import type { useAppDialogs } from './useAppDialogs'
import type { useFinancialData } from './useFinancialData'

const FailedSyncModal = lazy(() => import('../components/FailedSyncModal').then(module => ({ default: module.FailedSyncModal })))
const AccountPlacementReviewSheet = lazy(() => import('../components/AccountPlacementReviewSheet').then(module => ({ default: module.AccountPlacementReviewSheet })))

export interface FailedSyncOverlaysProps {
  hideSensitive: boolean
  dialogs: Pick<ReturnType<typeof useAppDialogs>, 'showFailedOpsModal' | 'setShowFailedOpsModal'>
  financial: Pick<ReturnType<typeof useFinancialData>,
    | 'failedOps' | 'discardFailedOp' | 'discardAllFailedOps' | 'retryFailedOp'
    | 'allAccounts' | 'allRecurringPayments' | 'resolveAccountPlacementOps'>
}

/**
 * Where a failed-sync toast's action leads: the failed-changes dialog and the account placement
 * review it can open. Mounted by the app shell and by the first-run account gate alike, because a
 * rejected write can surface on either.
 */
export function FailedSyncOverlays({ dialogs, financial, hideSensitive }: FailedSyncOverlaysProps) {
  const [isAccountReviewOpen, setIsAccountReviewOpen] = useState(false)
  useEffect(() => {
    if (!hideSensitive) return
    dialogs.setShowFailedOpsModal(false)
    setIsAccountReviewOpen(false)
  }, [hideSensitive, dialogs.setShowFailedOpsModal])

  if (hideSensitive) return null

  return (
    <>
      <FailedSyncModal
        isOpen={dialogs.showFailedOpsModal}
        failedOps={financial.failedOps}
        onClose={() => dialogs.setShowFailedOpsModal(false)}
        onDiscard={financial.discardFailedOp}
        onDiscardAll={financial.discardAllFailedOps}
        onRetry={financial.retryFailedOp}
        onOpenAccountReview={() => {
          dialogs.setShowFailedOpsModal(false)
          setIsAccountReviewOpen(true)
        }}
      />

      <AccountPlacementReviewSheet
        isOpen={isAccountReviewOpen}
        failedOps={financial.failedOps}
        accounts={financial.allAccounts}
        recurringPayments={financial.allRecurringPayments}
        onClose={() => setIsAccountReviewOpen(false)}
        onResolve={(operation, selections) => {
          financial.resolveAccountPlacementOps(operation, selections)
          setIsAccountReviewOpen(false)
        }}
      />
    </>
  )
}
