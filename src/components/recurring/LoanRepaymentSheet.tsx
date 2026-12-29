import { useEffect, useMemo, useRef, useState } from 'react'
import type { LedgerAccount, Loan, LoanRepaymentPreviewCycle, LoanRepaymentPreviewResult, RecurringPayment, StabilityReloadAnswer } from '../../types'
import { financialDate } from '../../lib/financialDate'
import { previewAdvanceRepayment } from '../../lib/api/loans'
import { evaluateMathString } from '../../lib/math'
import { MAX_MONEY_AMOUNT, MAX_MONEY_AMOUNT_LABEL } from '../../lib/moneyLimits'
import { formatCurrencyVal } from '../../lib/utils'
import { StabilityReloadIntentCard } from '../ledger/transaction-form/StabilityReloadIntentCard'
import { formatOccurrenceDate } from './formatters'
import { useReloadQuestion } from './useReloadQuestion'
import { BottomSheet } from '../ui/BottomSheet'
import { Button } from '../ui/Button'
import { CustomSelect } from '../ui/CustomSelect'
import { FormField } from '../ui/FormField'
import { SmartAmountInput } from '../ui/SmartAmountInput'
import { ModalActions } from '../ui/ModalActions'
import { AlertBanner } from '../ui/AlertBanner'
import { InfoHint } from '../ui/InfoHint'
import { Input } from '../ui/Input'
import { Tabs } from '../ui/Tabs'
import { Loader2, Minus, Plus } from 'lucide-react'
import { getPaymentBucketPreview, type PaymentBucketContext } from '../../lib/transactionBucketWarnings'
import { BucketImpactCard } from '../ledger/transaction-form/BucketImpactCard'

interface LoanRepaymentSheetProps {
  isOpen: boolean
  loan: Loan | null
  payment?: RecurringPayment | null
  accounts: LedgerAccount[]
  currency: string
  /** Day the financial cycle starts; a repayment out of the fund schedules its put-back from it. */
  cycleDay?: number
  /** Today's bucket balances, bills and commitments, so a repayment warns when it reaches money set aside. */
  bucketContext?: PaymentBucketContext
  onClose: () => void
  onAdvanceRepayment: (loanId: string, cycles: number, accountId?: string, previewFingerprint?: string, previewOccurrences?: LoanRepaymentPreviewCycle[], reload?: StabilityReloadAnswer) => Promise<void>
  onFullSettlement: (loanId: string, quoteAmount: number, accountId?: string, reload?: StabilityReloadAnswer) => Promise<void>
}

type RepaymentTab = 'advance' | 'settlement'

const REPAYMENT_TABS: ReadonlyArray<{ value: RepaymentTab; label: string }> = [
  { value: 'advance', label: 'Advance cycles' },
  { value: 'settlement', label: 'Full settlement' },
]

export function LoanRepaymentSheet({
  isOpen,
  loan,
  payment,
  accounts,
  currency,
  cycleDay = 1,
  bucketContext,
  onClose,
  onAdvanceRepayment,
  onFullSettlement,
}: LoanRepaymentSheetProps) {
  const [tab, setTab] = useState<RepaymentTab>('advance')
  const [cyclesInput, setCyclesInput] = useState('1')
  const [quoteAmount, setQuoteAmount] = useState('')
  const [selectedAccountId, setSelectedAccountId] = useState('')
  const [previewState, setPreviewState] = useState<{ key: string; result: LoanRepaymentPreviewResult } | null>(null)
  const completedPreview = useRef<{ loan: Loan; cycles: number; result: LoanRepaymentPreviewResult } | null>(null)
  const initializedLoanId = useRef<string | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [previewAttempt, setPreviewAttempt] = useState(0)
  const [cappedNote, setCappedNote] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  // Unknown counts as blocked: payment is optional, and treating a bill that has not loaded as
  // manual opened both tabs on exactly the loans whose mode could not be checked.
  const isAutoDeduct = payment?.paymentMode !== 'Manual'
  const repaymentBlockedReason = !payment
    ? 'This loan\'s bill has not loaded yet, so its payment mode cannot be checked. Reopen this once the Recurring Bills tab has loaded.'
    : isAutoDeduct
      ? 'This loan is linked to an auto-deducted bill. Direct debits cannot be brought forward, paid in advance, or settled early — switch the bill to manual payment first.'
      : null
  const maxAvailableCycles = useMemo(() => {
    if (!loan) return 1
    // The loan list intentionally carries only a short schedule preview. The persisted term is
    // the honest input ceiling here; the server preview narrows it to the instalments still open.
    return Math.max(1, Math.min(loan.termPeriods, 60))
  }, [loan])

  const eligibleAccounts = useMemo(() => {
    return accounts.filter(account => !account.isArchived)
  }, [accounts])

  const accountOptions = useMemo(() => {
    return eligibleAccounts.map(account => ({
      value: account.id,
      label: `${account.name} (${account.bucket})`,
    }))
  }, [eligibleAccounts])

  // A repayment may come out of any bucket, and only money leaving the Stability fund can be put back.
  const reload = useReloadQuestion(eligibleAccounts.find(account => account.id === selectedAccountId)?.bucket === 'Stability')
  const { reset: resetReload } = reload

  useEffect(() => {
    if (!isOpen || !loan) {
      initializedLoanId.current = null
      completedPreview.current = null
      setTab('advance')
      setCyclesInput('1')
      setQuoteAmount('')
      setSelectedAccountId('')
      setPreviewState(null)
      setPreviewLoading(false)
      setPreviewError(null)
      setCappedNote(null)
      setSubmitting(false)
      setActionError(null)
      resetReload()
      return
    }

    if (initializedLoanId.current === loan.id) return
    initializedLoanId.current = loan.id
    const defaultAccId = eligibleAccounts.find(account => account.id === payment?.accountId)?.id
      ?? eligibleAccounts[0]?.id
      ?? ''
    setSelectedAccountId(defaultAccId)
    setQuoteAmount(loan.snapshot.outstandingBalance > 0 ? String(loan.snapshot.outstandingBalance) : '')
  }, [isOpen, loan, payment, eligibleAccounts, resetReload])

  const cycles = useMemo(() => {
    const parsed = Number.parseInt(cyclesInput, 10)
    return Number.isFinite(parsed) ? Math.min(maxAvailableCycles, Math.max(1, parsed)) : 1
  }, [cyclesInput, maxAvailableCycles])
  const requestKey = loan ? `${loan.id}:${cycles}` : ''
  const activePreview = previewState?.key === requestKey ? previewState.result : null
  const isPreviewPending = !isAutoDeduct && Boolean(isOpen && loan && tab === 'advance')
    && (previewLoading || (!activePreview && !previewError))

  useEffect(() => {
    if (!isOpen) return
    setCyclesInput(current => String(Math.min(maxAvailableCycles, Math.max(1, Number.parseInt(current, 10) || 1))))
  }, [isOpen, maxAvailableCycles])

  useEffect(() => {
    if (!isOpen || !loan || tab !== 'advance' || isAutoDeduct) return
    const key = `${loan.id}:${cycles}`
    const completed = completedPreview.current
    if (completed?.loan === loan && completed.cycles === cycles) {
      setPreviewState({ key, result: completed.result })
      setPreviewLoading(false)
      setPreviewError(null)
      return
    }
    const controller = new AbortController()
    setPreviewLoading(true)
    setPreviewError(null)
    const timer = window.setTimeout(() => {
      setPreviewLoading(true)
      previewAdvanceRepayment(loan.id, cycles, controller.signal)
        .then(result => {
          if (controller.signal.aborted) return
          if (result.cyclesCount > 0 && result.cyclesCount < cycles) {
            const nextKey = `${loan.id}:${result.cyclesCount}`
            completedPreview.current = { loan, cycles: result.cyclesCount, result }
            setPreviewState({ key: nextKey, result })
            setCyclesInput(String(result.cyclesCount))
            setCappedNote(`Only ${result.cyclesCount} unpaid ${result.cyclesCount === 1 ? 'cycle remains' : 'cycles remain'}, so all remaining cycles are selected.`)
            return
          }
          completedPreview.current = { loan, cycles, result }
          setPreviewState({ key, result })
        })
        .catch(err => {
          if (!controller.signal.aborted) {
            setPreviewError(err instanceof Error ? err.message : 'Failed to preview cycles')
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setPreviewLoading(false)
          }
        })
    }, 250)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [isOpen, loan, cycles, tab, isAutoDeduct, previewAttempt])

  if (!loan) return null

  const handleAdvanceSubmit = async () => {
    setActionError(null)
    if (reload.isOpen) {
      reload.demandAnswer()
      return
    }
    setSubmitting(true)
    try {
      if (!activePreview?.previewFingerprint) {
        setActionError('Wait for the repayment preview before confirming.')
        return
      }
      await onAdvanceRepayment(loan.id, activePreview.cyclesCount, selectedAccountId || undefined, activePreview.previewFingerprint, activePreview.occurrences, ...(reload.answer ? [reload.answer] : []))
      onClose()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to record advance repayment')
    } finally {
      setSubmitting(false)
    }
  }

  const settlementAmount = evaluateMathString(quoteAmount)
  const settlementTooLarge = settlementAmount !== null && settlementAmount > MAX_MONEY_AMOUNT
  const canSettle = settlementAmount !== null && settlementAmount > 0 && !settlementTooLarge

  const handleSettlementSubmit = async () => {
    setActionError(null)
    if (settlementAmount === null || settlementAmount <= 0) {
      setActionError('Enter a valid settlement amount.')
      return
    }
    if (settlementTooLarge) {
      setActionError(`Settlement amount cannot exceed ${MAX_MONEY_AMOUNT_LABEL}.`)
      return
    }
    if (reload.isOpen) {
      reload.demandAnswer()
      return
    }
    setSubmitting(true)
    try {
      await onFullSettlement(loan.id, settlementAmount, selectedAccountId || undefined, ...(reload.answer ? [reload.answer] : []))
      onClose()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to record full settlement')
    } finally {
      setSubmitting(false)
    }
  }

  const accountField = accountOptions.length > 0 ? (
    <FormField label="Pay from account" id={`${tab}-account-select`}>
      <CustomSelect
        id={`${tab}-account-select`}
        value={selectedAccountId}
        onChange={setSelectedAccountId}
        options={accountOptions}
        disabled={submitting}
      />
    </FormField>
  ) : (
    <AlertBanner variant="warning" className="text-xs">
      No open accounts available. Add an open account in Accounts first.
    </AlertBanner>
  )

  // A repayment can come out of any bucket. This cycle's instalment is already held back there, so
  // the part of the repayment that settles it is not weighed against the commitments a second time.
  const repaymentAmount = (tab === 'advance' ? activePreview?.totalAmount : settlementAmount) ?? 0
  const repaidDates = new Set((activePreview?.occurrences ?? []).map(occurrence => occurrence.occurrenceDate.slice(0, 10)))
  const settledBills = (bucketContext?.activeRecurringPayments ?? []).filter(bill => bill.recurringPaymentId === loan?.recurringPaymentId
    && (tab === 'settlement' || repaidDates.has(bill.dueDate.slice(0, 10))))
  const bucketPreview = getPaymentBucketPreview(
    eligibleAccounts.find(account => account.id === selectedAccountId)?.bucket,
    repaymentAmount,
    bucketContext,
    settledBills,
  )
  const bucketCard = bucketPreview && (
    <BucketImpactCard impact={bucketPreview.impact} warning={bucketPreview.warning} currency={currency} masked={false} />
  )

  const reloadQuestion = reload.asked && (
    <StabilityReloadIntentCard
      {...reload.card}
      date={financialDate()}
      amount={(tab === 'advance' ? activePreview?.totalAmount : settlementAmount) ?? 0}
      cycleDay={cycleDay}
      currency={currency}
      hideSensitive={false}
    />
  )

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="min-w-0">
          <div className="text-sm font-semibold text-foreground">Pay {loan.name}</div>
          <p className="text-xs font-normal text-muted-foreground">Linked bill: {loan.recurringPaymentName || 'Recurring bill'}</p>
        </div>
      }
      maxWidthClassName="max-w-xl"
    >
      <div className="space-y-5">
        <div className="flex justify-center">
          <Tabs
            variant="segmented"
            label="Kind of repayment"
            idPrefix="loan-repayment"
            value={tab}
            onValueChange={next => { setTab(next); setActionError(null) }}
            options={REPAYMENT_TABS}
          />
        </div>

        {actionError && (
          <AlertBanner variant="error" className="text-xs">
            {actionError}
          </AlertBanner>
        )}

        {tab === 'advance' ? (
          <div className="space-y-4">
            {repaymentBlockedReason ? (
              <AlertBanner variant="warning">{repaymentBlockedReason}</AlertBanner>
            ) : (
              <>
                <div className="rounded-control bg-inset p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="min-w-0">
                      <p className="text-caption font-semibold text-foreground">Number of instalments to pay</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        variant="secondary"
                        size="sm"
                        type="button"
                        onClick={() => {
                          setCappedNote(null)
                          setCyclesInput(String(Math.max(1, cycles - 1)))
                        }}
                        disabled={cycles <= 1 || submitting}
                        aria-label="Decrease cycles"
                      >
                        <Minus className="size-3.5" />
                      </Button>
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={maxAvailableCycles}
                        step={1}
                        value={cyclesInput}
                        onChange={event => {
                          const digits = event.target.value.replace(/\D/g, '')
                          setCappedNote(null)
                          if (!digits) {
                            setCyclesInput('')
                            return
                          }
                          const parsed = Number.parseInt(digits, 10)
                          setCyclesInput(parsed > maxAvailableCycles ? String(maxAvailableCycles) : digits)
                        }}
                        onBlur={() => setCyclesInput(String(cycles))}
                        aria-label="Number of instalments to pay"
                        controlSize="sm"
                        className="w-16 text-center font-semibold tabular-nums"
                        disabled={submitting}
                      />
                      <Button
                        variant="secondary"
                        size="sm"
                        type="button"
                        onClick={() => {
                          setCappedNote(null)
                          setCyclesInput(String(Math.min(maxAvailableCycles, cycles + 1)))
                        }}
                        disabled={cycles >= maxAvailableCycles || submitting}
                        aria-label="Increase cycles"
                      >
                        <Plus className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                </div>
                {cappedNote && (
                  <p className="text-xs text-muted-foreground">{cappedNote}</p>
                )}

                {isPreviewPending ? (
                  <div className="flex items-center justify-center py-6 gap-2 text-xs text-muted-foreground">
                    <Loader2 className="size-4 animate-spin text-accent-ink" />
                    <span>Calculating cycle breakdown…</span>
                  </div>
                ) : previewError ? (
                  <AlertBanner variant="warning" className="text-xs [&>div]:flex-1">
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <span className="min-w-0 flex-1">{previewError}</span>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => setPreviewAttempt(value => value + 1)}
                        className="shrink-0"
                      >
                        Retry
                      </Button>
                    </div>
                  </AlertBanner>
                ) : activePreview ? (
                  <div className="space-y-3">
                    <div className="rounded-xl border border-border/60 overflow-hidden text-xs">
                      <div className="bg-inset px-3 py-2 font-semibold text-muted-foreground border-b border-foreground/10 flex justify-between">
                        <span>Cycle</span>
                        <span>Payment</span>
                      </div>
                      <div className="divide-y divide-border/50 max-h-48 overflow-y-auto">
                        {activePreview.occurrences.map((occ, idx) => (
                          <div key={occ.occurrenceDate} className="px-3 py-2 flex items-center justify-between">
                            <div>
                              <p className="font-semibold text-foreground">Cycle {idx + 1} · {formatOccurrenceDate(occ.occurrenceDate)}</p>
                              <p className="text-xs text-muted-foreground">
                                Principal: {formatCurrencyVal(occ.principal, currency)} · Interest: {formatCurrencyVal(occ.interest, currency)}
                              </p>
                            </div>
                            <span className="font-semibold text-foreground">
                              {formatCurrencyVal(occ.payment, currency)}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="bg-inset px-3 py-2.5 border-t border-foreground/10 flex items-center justify-between font-semibold">
                        <span className="text-foreground">Total to pay</span>
                        <span className="text-sm text-accent-ink">
                          {formatCurrencyVal(activePreview.totalAmount, currency)}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : null}

                {accountField}
                {bucketCard}
                {reloadQuestion}

                <ModalActions className="pt-2">
                  <Button variant="secondary" type="button" onClick={onClose} disabled={submitting} className="rounded-xl">
                    Cancel
                  </Button>
                  <Button
                    variant="primary"
                    type="button"
                    onClick={handleAdvanceSubmit}
                    disabled={submitting || isPreviewPending || !activePreview || !selectedAccountId || isAutoDeduct}
                    className="rounded-xl shadow-md"
                  >
                    {submitting ? (
                      <span className="flex items-center gap-1.5"><Loader2 className="size-3.5 animate-spin" /> Recording…</span>
                    ) : previewError ? (
                      <span>Preview unavailable</span>
                    ) : isPreviewPending || !activePreview ? (
                      <span>Calculating…</span>
                    ) : (
                      <span>Pay {activePreview.cyclesCount} {activePreview.cyclesCount === 1 ? 'cycle' : 'cycles'} ({formatCurrencyVal(activePreview.totalAmount, currency)})</span>
                    )}
                  </Button>
                </ModalActions>
              </>
            )}
          </div>
        ) : repaymentBlockedReason ? (
          <AlertBanner variant="warning">{repaymentBlockedReason}</AlertBanner>
        ) : (
          <div className="space-y-4">
            <div className="rounded-control inset-group p-4 space-y-2">
              <div className="flex items-center gap-1">
                <span className="text-caption font-semibold text-foreground">Lender settlement quote</span>
                <InfoHint label="Lender settlement quote" text="Enter the exact amount your lender quoted to close the loan account in full, including any interest rebate." />
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Recording a full settlement sets the loan balance to zero, stops its recurring bill schedule, and marks every remaining instalment as settled by the payoff. Any instalment still unpaid from before today has to be recorded or discarded first.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField
                label="Settlement amount"
                id="settlement-amount-input"
                error={settlementTooLarge ? `Settlement amount cannot exceed ${MAX_MONEY_AMOUNT_LABEL}.` : undefined}
              >
                <SmartAmountInput
                  id="settlement-amount-input"
                  value={quoteAmount}
                  onChange={e => setQuoteAmount(e.target.value)}
                  placeholder="0.00"
                  disabled={submitting}
                />
              </FormField>

              {accountField}
            </div>
            {bucketCard}
            {reloadQuestion}

            <ModalActions className="pt-2">
              <Button variant="secondary" type="button" onClick={onClose} disabled={submitting} className="rounded-xl">
                Cancel
              </Button>
              <Button
                variant="primary"
                type="button"
                onClick={handleSettlementSubmit}
                disabled={submitting || !canSettle || !selectedAccountId}
                className="rounded-xl shadow-md"
              >
                {submitting ? (
                  <span className="flex items-center gap-1.5"><Loader2 className="size-3.5 animate-spin" /> Settling…</span>
                ) : (
                  <span>Record full settlement{canSettle ? ` (${formatCurrencyVal(settlementAmount, currency)})` : ''}</span>
                )}
              </Button>
            </ModalActions>
          </div>
        )}
      </div>
    </BottomSheet>
  )
}
