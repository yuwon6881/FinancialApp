import { useRef, useState } from 'react'
import { BellRing } from 'lucide-react'
import { Z_LAYERS } from '../../lib/zLayers'
import { skipConfirmation } from '../../lib/billReview'
import { formatCurrencyVal } from '../../lib/utils'
import type { LedgerAccount, PendingNotification, RecurringPayment, SkippedBill, StabilityReloadAnswer } from '../../types'
import { BottomSheet } from '../ui/BottomSheet'
import { CustomConfirmModal } from '../ui/CustomConfirmModal'
import { SensitiveMask } from '../ui/SensitiveAmount'
import { BillReviewEmpty } from './BillReviewEmpty'
import { BillReviewList } from './BillReviewList'
import { BillReviewSkipped } from './BillReviewSkipped'

interface BillReviewSheetProps {
  isOpen: boolean
  bills?: RecurringPayment[]
  accounts?: LedgerAccount[]
  pendingNotifications: PendingNotification[]
  skippedBills?: SkippedBill[]
  currency: string
  /** Day the financial cycle starts; a bill paid from the fund schedules its put-back from it. */
  cycleDay?: number
  hideSensitive: boolean
  onClose: () => void
  onViewBills: () => void
  onAddBill: () => void
  onRevealSensitive?: () => void
  onConfirm: (notification: PendingNotification, paidDate: string, amount?: number, confirmVariable?: boolean, reload?: StabilityReloadAnswer) => void
  /** Skips one bill, once the sheet has asked. False when it was not skipped. */
  onSkip: (notification: PendingNotification) => boolean
  onUndoSkip: (bill: SkippedBill) => void
  onRemove: (recurringPaymentId: string) => void
}

/** Bills that have come due and wait for the user to say what happened to them. */
export function BillReviewSheet({
  isOpen, bills = [], accounts = [], pendingNotifications, skippedBills = [], currency, cycleDay = 1, hideSensitive,
  onClose, onViewBills, onAddBill, onRevealSensitive, onConfirm, onSkip, onUndoSkip, onRemove,
}: BillReviewSheetProps) {
  const headingRef = useRef<HTMLDivElement>(null)
  const count = pendingNotifications.length
  const totalDue = pendingNotifications.reduce((sum, notification) => sum + Math.abs(notification.amount), 0)
  // Skipping leaves no payment behind, so one stray press must never be enough.
  const [question, setQuestion] = useState<{ bills: PendingNotification[]; onSkipped: () => void } | null>(null)
  const skipped = (
    <BillReviewSkipped
      skippedBills={skippedBills}
      currency={currency}
      hideSensitive={hideSensitive}
      startsOpen={count === 0}
      onUndoSkip={bill => {
        onUndoSkip(bill)
        // The row that held focus is gone; keep the keyboard inside the sheet.
        headingRef.current?.focus({ preventScroll: true })
      }}
    />
  )

  return (
    <>
      <BottomSheet
        isOpen={isOpen}
        onClose={onClose}
        maxWidthClassName={count === 0 ? 'max-w-md' : 'max-w-xl'}
        initialFocusRef={headingRef}
        layerClassName={Z_LAYERS.billReviewSheet}
        backdropClassName="max-sm:p-2"
        title={
          <div ref={headingRef} tabIndex={-1} className="flex items-center gap-2.5 outline-none">
            <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-amber-500/12 text-amber-600 dark:text-amber-300">
              <BellRing className="size-4" />
            </span>
            <span className="text-section text-foreground">Bills to review</span>
          </div>
        }
        description={count === 0 ? undefined : (
          <span className="text-label text-muted-foreground">
            {count} {count === 1 ? 'bill' : 'bills'}
            {' · '}
            {hideSensitive ? <SensitiveMask /> : <span className="tabular-nums text-foreground">{formatCurrencyVal(totalDue, currency)}</span>}
            {' '}to confirm
          </span>
        )}
      >
        {count === 0
          ? (
            <BillReviewEmpty
              bills={bills}
              currency={currency}
              hideSensitive={hideSensitive}
              onClose={onClose}
              onViewBills={onViewBills}
              onAddBill={onAddBill}
            >
              {skipped}
            </BillReviewEmpty>
          )
          : (
            <BillReviewList
              bills={bills}
              accounts={accounts}
              pendingNotifications={pendingNotifications}
              currency={currency}
              cycleDay={cycleDay}
              hideSensitive={hideSensitive}
              headingRef={headingRef}
              onClose={onClose}
              onRevealSensitive={onRevealSensitive}
              onConfirm={onConfirm}
              onSkip={(skipping, onSkipped) => setQuestion({ bills: skipping, onSkipped })}
              onRemove={onRemove}
            >
              {skipped}
            </BillReviewList>
          )}
      </BottomSheet>
      {question && (
        <CustomConfirmModal
          isOpen
          {...skipConfirmation(question.bills)}
          onConfirm={() => {
            setQuestion(null)
            if (question.bills.map(onSkip).every(Boolean)) question.onSkipped()
          }}
          onCancel={() => setQuestion(null)}
        />
      )}
    </>
  )
}
