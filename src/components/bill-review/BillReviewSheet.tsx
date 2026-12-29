import { useRef } from 'react'
import { BellRing } from 'lucide-react'
import { Z_LAYERS } from '../../lib/zLayers'
import { formatCurrencyVal } from '../../lib/utils'
import type { LedgerAccount, PendingNotification, RecurringPayment, StabilityReloadAnswer } from '../../types'
import { BottomSheet } from '../ui/BottomSheet'
import { SensitiveMask } from '../ui/SensitiveAmount'
import { BillReviewEmpty } from './BillReviewEmpty'
import { BillReviewList } from './BillReviewList'

interface BillReviewSheetProps {
  isOpen: boolean
  bills?: RecurringPayment[]
  accounts?: LedgerAccount[]
  pendingNotifications: PendingNotification[]
  currency: string
  /** Day the financial cycle starts; a bill paid from the fund schedules its put-back from it. */
  cycleDay?: number
  hideSensitive: boolean
  onClose: () => void
  onViewBills: () => void
  onAddBill: () => void
  onRevealSensitive?: () => void
  onConfirm: (notification: PendingNotification, paidDate: string, amount?: number, confirmVariable?: boolean, reload?: StabilityReloadAnswer) => void
  onSkip: (notification: PendingNotification) => void
  onRemove: (recurringPaymentId: string) => void
}

/** Bills that have come due and wait for the user to say what happened to them. */
export function BillReviewSheet({
  isOpen, bills = [], accounts = [], pendingNotifications, currency, cycleDay = 1, hideSensitive,
  onClose, onViewBills, onAddBill, onRevealSensitive, onConfirm, onSkip, onRemove,
}: BillReviewSheetProps) {
  const headingRef = useRef<HTMLDivElement>(null)
  const count = pendingNotifications.length
  const totalDue = pendingNotifications.reduce((sum, notification) => sum + Math.abs(notification.amount), 0)

  return (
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
          />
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
            onSkip={onSkip}
            onRemove={onRemove}
          />
        )}
    </BottomSheet>
  )
}
