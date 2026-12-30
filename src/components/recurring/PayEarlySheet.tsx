import { useEffect, useMemo, useRef, useState } from 'react'
import type { ActiveRecurringPayment, LedgerAccount, RecurringPayment, StabilityReloadAnswer } from '../../types'
import { formatDateForApi } from '../../lib/cycle'
import { useFinancialToday } from '../../lib/useFinancialToday'
import { typedAmount } from '../../lib/math'
import { formatCurrencyVal } from '../../lib/utils'
import { BottomSheet } from '../ui/BottomSheet'
import { Button } from '../ui/Button'
import { CustomSelect } from '../ui/CustomSelect'
import { FormField } from '../ui/FormField'
import { validPayment } from '../../lib/variableBills'
import { StabilityReloadIntentCard } from '../ledger/transaction-form/StabilityReloadIntentCard'
import { formatOccurrenceDate } from './formatters'
import { useReloadQuestion } from './useReloadQuestion'
import { VariableAmount } from './VariableAmount'
import { SmartAmountInput } from '../ui/SmartAmountInput'
import { AlertBanner } from '../ui/AlertBanner'
import { ModalActions } from '../ui/ModalActions'
import { Tabs } from '../ui/Tabs'
import { InfoHint } from '../ui/InfoHint'
import { Loader2 } from 'lucide-react'
import { getPaymentBucketPreview, type PaymentBucketContext } from '../../lib/transactionBucketWarnings'
import { BucketImpactCard } from '../ledger/transaction-form/BucketImpactCard'

interface PayEarlySheetProps {
  isOpen: boolean
  payment: RecurringPayment | null
  occurrence?: ActiveRecurringPayment | null
  accounts: LedgerAccount[]
  currency: string
  /** Day the financial cycle starts; a bill paid from the fund schedules its put-back from it. */
  cycleDay?: number
  /** Today's bucket balances, bills and commitments, so paying early warns when it reaches money set aside. */
  bucketContext?: PaymentBucketContext
  onClose: () => void
  onPayEarly: (id: string, amount?: number, accountId?: string, settlesOccurrence?: boolean, previousPaid?: number, reload?: StabilityReloadAnswer) => Promise<void> | void
}

type PayEarlyMode = 'full' | 'partial'

const PAY_MODES: ReadonlyArray<{ value: PayEarlyMode; label: string }> = [
  { value: 'full', label: 'Pay in full' },
  { value: 'partial', label: 'Pay part amount' },
]

export function PayEarlySheet({
  isOpen,
  payment,
  occurrence,
  accounts,
  currency,
  cycleDay = 1,
  bucketContext,
  onClose,
  onPayEarly,
}: PayEarlySheetProps) {
  const [mode, setMode] = useState<PayEarlyMode>('full')
  const today = formatDateForApi(useFinancialToday())
  const [partialAmount, setPartialAmount] = useState('')
  const [selectedAccountId, setSelectedAccountId] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const scheduledAmount = Math.abs(occurrence?.scheduledAmount ?? payment?.amount ?? 0)
  const outstandingAmount = Math.abs(occurrence?.remainingAmount ?? occurrence?.amount ?? payment?.amount ?? 0)
  const [actual, setActual] = useState<string>()
  const variable = payment?.amountMode && payment.amountMode !== 'Fixed' && mode === 'full'
  const raw = actual ?? outstandingAmount.toFixed(2)
  const finalAmount = variable ? Number(raw) : outstandingAmount
  const alreadyPaidAmount = Math.max(0, scheduledAmount - outstandingAmount)
  const isAutoDeduct = payment?.paymentMode !== 'Manual'
  const initializedPaymentIdRef = useRef<string | null>(null)
  // A bill already part paid is finished where it was started, even if it has moved since.
  const startedAccount = accounts.find(account => account.id === payment?.nextAccountId && !account.isArchived)
  const payingBucket = startedAccount?.bucket ?? payment?.ledgerCategory
  const reload = useReloadQuestion(payingBucket === 'Stability')
  const { reset: resetReload } = reload

  useEffect(() => {
    if (!isOpen || !payment) {
      initializedPaymentIdRef.current = null
      return
    }
    if (initializedPaymentIdRef.current === payment.id) return
    initializedPaymentIdRef.current = payment.id
    setMode('full')
    setActual(undefined)
    setPartialAmount('')
    const isOpenBucketAccount = Boolean(
      payment.accountId && accounts.some(a => a.id === payment.accountId && !a.isArchived && a.bucket === payment.ledgerCategory),
    )
    setSelectedAccountId(isOpenBucketAccount ? payment.accountId : '')
    setError(null)
    resetReload()
  }, [isOpen, payment, accounts, resetReload])

  // Only open accounts in the bill's own bucket. Offering every account in every bucket made the
  // picker a trap: the server settles a bill in the bucket it is scheduled against, so any other
  // choice was accepted here and then refused on sync as an invalid account.
  const bucketAccounts = useMemo(
    () => accounts.filter(account => !account.isArchived && account.bucket === payingBucket),
    [accounts, payingBucket],
  )

  const accountOptions = useMemo(
    () => bucketAccounts.map(account => ({ value: account.id, label: account.name })),
    [bucketAccounts],
  )

  // A bill that already names a live account settles there and nowhere else, so the account is
  // shown rather than offered. Only a bill that never had one (authored before accounts existed)
  // leaves the choice open, and then it has to be made before the payment can be recorded.
  const assignedAccount = useMemo(
    () => startedAccount ?? bucketAccounts.find(account => account.id === payment?.accountId) ?? null,
    [bucketAccounts, payment?.accountId, startedAccount],
  )
  const needsAccountChoice = !assignedAccount
  const isAccountMissing = needsAccountChoice && !bucketAccounts.some(account => account.id === selectedAccountId)

  const parsedPartialAmount = useMemo(() => {
    if (mode !== 'partial') return undefined
    const parsed = typedAmount(partialAmount)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
  }, [mode, partialAmount])

  const remainingAmount = useMemo(() => {
    if (parsedPartialAmount == null) return 0
    return Math.max(0, outstandingAmount - parsedPartialAmount)
  }, [outstandingAmount, parsedPartialAmount])

  // Paying this cycle's bill spends what the bucket already holds back for it; paying a later one
  // early spends free money, and may reach what commitments hold.
  const payingAmount = mode === 'partial' ? parsedPartialAmount ?? 0 : finalAmount
  const settledBills = (bucketContext?.activeRecurringPayments ?? []).filter(bill => occurrence
    && bill.recurringPaymentId === occurrence.recurringPaymentId
    && bill.dueDate.slice(0, 10) === occurrence.dueDate.slice(0, 10))
  const bucketPreview = getPaymentBucketPreview(payingBucket, payingAmount, bucketContext, settledBills)

  const handleSubmit = async () => {
    if (!payment) return
    setError(null)

    if (needsAccountChoice && !selectedAccountId) {
      setError('Choose the account this bill is paid from.')
      return
    }

    if (mode === 'partial') {
      if (parsedPartialAmount == null || parsedPartialAmount <= 0) {
        setError('Please enter a valid amount to pay.')
        return
      }
      if (parsedPartialAmount >= outstandingAmount) {
        setError('Part payment must be less than the amount still due. Choose "Pay in full" instead.')
        return
      }
    }

    if (reload.isOpen) {
      reload.demandAnswer()
      return
    }

    const previousPaid = variable ? alreadyPaidAmount : undefined
    const extras: [previousPaid?: number, reload?: StabilityReloadAnswer] = reload.answer
      ? [previousPaid, reload.answer]
      : previousPaid === undefined ? [] : [previousPaid]

    setSubmitting(true)
    try {
      await onPayEarly(
        payment.id,
        mode === 'partial' ? parsedPartialAmount : finalAmount,
        (assignedAccount?.id ?? selectedAccountId) || undefined,
        mode === 'full',
        ...extras,
      )
      onClose()
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to record payment'
      setError(message)
    } finally {
      setSubmitting(false)
    }
  }

  if (!payment) return null

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="min-w-0">
          <div className="line-clamp-2 text-sm font-semibold text-foreground [overflow-wrap:anywhere]">Pay {payment.name} early</div>
          <p className="text-xs font-normal text-muted-foreground">{payment.nextDueDate ? `Due ${formatOccurrenceDate(payment.nextDueDate)}` : 'Not due yet'}</p>
        </div>
      }
      maxWidthClassName="max-w-lg"
      stickyFooter
      footer={isAutoDeduct ? undefined : (
        <ModalActions>
          <Button variant="secondary" type="button" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            variant="primary"
            type="button"
            onClick={handleSubmit}
            disabled={Boolean(variable && !validPayment(raw)) || submitting || isAccountMissing || (mode === 'partial' && (parsedPartialAmount == null || parsedPartialAmount <= 0))}
          >
            {submitting ? (
              <span className="flex items-center gap-1.5"><Loader2 className="size-3.5 animate-spin" /> Recording…</span>
            ) : (
              <span>
                Pay now ({formatCurrencyVal(mode === 'partial' ? (parsedPartialAmount ?? 0) : finalAmount, currency)})
              </span>
            )}
          </Button>
        </ModalActions>
      )}
    >
      <div className="space-y-5">
        {isAutoDeduct ? (
          <AlertBanner variant="warning">
            This bill is deducted automatically, so it can’t be paid ahead of time. Switch the bill to manual payment first if you want to pay early.
          </AlertBanner>
        ) : (
          <>
            <div className="flex justify-center">
              <Tabs
                variant="segmented"
                label="How much to pay"
                idPrefix="pay-early-mode"
                value={mode}
                onValueChange={next => { setMode(next); setError(null) }}
                options={PAY_MODES}
              />
            </div>

            {error && (
              <AlertBanner variant="error" className="text-xs">
                {error}
              </AlertBanner>
            )}

            {variable && payment && <VariableAmount bill={payment} date={payment.nextDueDate ?? ''}
              paid={alreadyPaidAmount} value={raw} change={setActual} currency={currency} id="early-actual" />}
            {mode === 'full' ? (
              <div className="rounded-control inset-group p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">{variable ? 'Estimated amount due' : 'Amount still due'}</span>
                  <span className="text-sm font-semibold text-foreground">
                    {formatCurrencyVal(outstandingAmount, currency)}
                  </span>
                </div>
                {alreadyPaidAmount > 0 && (
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Already recorded</span>
                    <span className="font-semibold text-foreground">{formatCurrencyVal(alreadyPaidAmount, currency)}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-control inset-group p-3.5 space-y-2">
                  <div className="flex items-center gap-1">
                    <span className="text-caption font-semibold text-foreground">Part payment</span>
                    <InfoHint label="Part payment" text="Pay a portion of this bill now. The rest stays due on the scheduled date." />
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Total bill amount</span>
                    <span className="font-semibold text-foreground">{formatCurrencyVal(scheduledAmount, currency)}</span>
                  </div>
                  {alreadyPaidAmount > 0 && (
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Already recorded</span>
                      <span className="font-semibold text-foreground">{formatCurrencyVal(alreadyPaidAmount, currency)}</span>
                    </div>
                  )}
                </div>

                <FormField label="Amount to pay now" id="pay-early-partial-amount">
                  <SmartAmountInput
                    id="pay-early-partial-amount"
                    value={partialAmount}
                    onChange={e => setPartialAmount(e.target.value)}
                    placeholder="0.00"
                    disabled={submitting}
                  />
                </FormField>

                {parsedPartialAmount != null && (
                  <div className="grid grid-cols-2 gap-2 rounded-control inset-group p-3 text-xs">
                    <div>
                      <span className="text-label font-medium text-muted-foreground block">Paying now</span>
                      <span className="font-semibold text-foreground">{formatCurrencyVal(parsedPartialAmount, currency)}</span>
                    </div>
                    <div>
                      <span className="text-label font-medium text-muted-foreground block">Still due</span>
                      <span className="font-semibold text-accent-ink">{formatCurrencyVal(remainingAmount, currency)}</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {assignedAccount ? (
              <div className="flex items-center justify-between gap-3 rounded-control inset-group px-3.5 py-3">
                <span className="shrink-0 text-xs text-muted-foreground">Pay from account</span>
                <span title={assignedAccount.name} className="min-w-0 truncate text-caption font-semibold text-foreground">{assignedAccount.name}</span>
              </div>
            ) : accountOptions.length > 0 ? (
              <FormField label="Pay from account" id="pay-early-account-select" required>
                <CustomSelect
                  id="pay-early-account-select"
                  value={selectedAccountId}
                  onChange={setSelectedAccountId}
                  options={accountOptions}
                  placeholder="Choose an account"
                  disabled={submitting}
                />
              </FormField>
            ) : (
              <AlertBanner variant="warning" className="text-xs">
                This bill has no account in its {payingBucket} bucket yet. Open an account for that bucket first, then record the payment.
              </AlertBanner>
            )}

            {bucketPreview && (
              <BucketImpactCard impact={bucketPreview.impact} warning={bucketPreview.warning} currency={currency} masked={false} />
            )}

            {reload.asked && (
              <StabilityReloadIntentCard
                {...reload.card}
                date={today}
                amount={mode === 'partial' ? parsedPartialAmount ?? 0 : finalAmount}
                cycleDay={cycleDay}
                currency={currency}
                hideSensitive={false}
              />
            )}
          </>
        )}
      </div>
    </BottomSheet>
  )
}
