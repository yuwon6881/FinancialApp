import { Trash2 } from 'lucide-react'
import { billAmountFieldId, billReloadId, canPayPartially, hasPartPayment, isPaidFromFund, isVariableBill } from '../../lib/billReview'
import { cn, formatCurrencyVal } from '../../lib/utils'
import { StabilityReloadIntentCard } from '../ledger/transaction-form/StabilityReloadIntentCard'
import { VariableAmount } from '../recurring/VariableAmount'
import { Button } from '../ui/Button'
import { DatePicker } from '../ui/DatePicker'
import { SmartAmountInput } from '../ui/SmartAmountInput'
import { ToggleButton } from '../ui/ToggleButton'
import type { BillReviewRowProps } from './BillReviewRow'

// Quick fills for "half now, half later". All stay below the total, so none can settle the bill.
const QUICK_FRACTIONS = [0.25, 0.5, 0.75] as const

const HIDDEN_HINT = 'Show sensitive information to change bills'

/** What was paid and when, plus the two ways out for a bill that was not paid. */
export function BillReviewDetails({
  notification, bill, accountName, draft, plan, currency, cycleDay, today, hideSensitive, standalone, showError, onChange, onSkip, onRemove,
}: BillReviewRowProps) {
  const due = Math.abs(notification.amount)
  const allowsPart = canPayPartially(notification)
  const isPartial = allowsPart && Boolean(draft.partial)
  const partPaid = hasPartPayment(notification)
  const fieldId = billAmountFieldId(notification.id)
  // An empty field is unfinished rather than wrong until the user tries to confirm it.
  const amountError = plan.errorField === 'amount' ? plan.error : null
  const isInvalid = Boolean(amountError) && (showError || Boolean(draft.amount?.trim()))

  return (
    <div className={cn('space-y-3 px-3 pb-3', standalone ? 'pt-4' : 'pt-2')}>
      {/* The row has no space for the account on a phone. */}
      {accountName && <p className="text-caption text-muted-foreground sm:hidden">Paid from {accountName}</p>}
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <div className="space-y-1.5">
          <span className="block text-label text-muted-foreground">Paid on</span>
          <DatePicker
            popoverLayer="billReview"
            value={plan.paidDate}
            onChange={paidDate => onChange({ paidDate, selected: true })}
            max={today}
            align="left"
            className="w-full"
          />
        </div>
        {allowsPart && (
          <div className="flex min-h-11 items-center justify-between gap-2 sm:justify-start">
            <span className="text-label text-foreground sm:order-2">Paid only part</span>
            <ToggleButton
              active={isPartial}
              label={`Paid only part of ${notification.name}`}
              onClick={() => onChange({ partial: !isPartial, amount: undefined, selected: true })}
              disabled={hideSensitive}
            />
          </div>
        )}
      </div>

      {bill && isVariableBill(bill) && !isPartial && !hideSensitive && (
        <VariableAmount
          bill={bill}
          date={notification.billingDate}
          paid={notification.paidAmount ?? 0}
          value={draft.amount ?? due.toFixed(2)}
          currency={currency}
          id={fieldId}
          change={amount => onChange({ amount, selected: true })}
        />
      )}

      {isPartial && (
        <div className="space-y-1.5">
          <label htmlFor={fieldId} className="block text-label text-muted-foreground">Amount paid</label>
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <SmartAmountInput
              id={fieldId}
              type="text"
              inputMode="decimal"
              value={draft.amount ?? ''}
              onChange={event => onChange({ amount: event.target.value, selected: true })}
              placeholder="0.00"
              disabled={hideSensitive}
              aria-invalid={isInvalid || undefined}
              aria-describedby={`${fieldId}-hint`}
              className="w-full font-medium"
            />
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Quick part payment">
              {QUICK_FRACTIONS.map(fraction => {
                const value = (Math.round(due * fraction * 100) / 100).toFixed(2)
                const selected = Boolean(draft.amount) && Number(draft.amount) === Number(value)
                return (
                  <Button
                    key={fraction}
                    variant={selected ? 'primary' : 'secondary'}
                    size="sm"
                    aria-pressed={selected}
                    disabled={hideSensitive}
                    onClick={() => onChange({ amount: value, selected: true })}
                    className="w-full tabular-nums sm:w-16"
                  >
                    {fraction * 100}%
                  </Button>
                )
              })}
            </div>
          </div>
          <p id={`${fieldId}-hint`} role="status" className={cn('text-caption tabular-nums', isInvalid ? 'text-destructive' : 'text-muted-foreground')}>
            {amountError ?? `${formatCurrencyVal(plan.remaining, currency)} stays due`}
          </p>
        </div>
      )}

      {isPaidFromFund(notification) && !hideSensitive && (
        <div id={billReloadId(notification.id)}>
          <StabilityReloadIntentCard
            date={plan.paidDate}
            amount={plan.paying}
            intent={draft.reloadIntent ?? 'Unanswered'}
            repaymentCycles={draft.repaymentCycles}
            error={showError && plan.errorField === 'reload' ? plan.error ?? undefined : undefined}
            cycleDay={cycleDay}
            currency={currency}
            hideSensitive={hideSensitive}
            onIntentChange={reloadIntent => onChange({ reloadIntent, selected: true })}
            onRepaymentCyclesChange={repaymentCycles => onChange({ repaymentCycles, selected: true })}
          />
        </div>
      )}

      <div className="flex items-center justify-end gap-2">
        <Button
          variant="tertiary"
          size="sm"
          onClick={onRemove}
          disabled={hideSensitive}
          aria-label={`Remove ${notification.name}`}
          title={hideSensitive ? HIDDEN_HINT : 'Stop tracking this bill'}
          className="mr-auto gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2 className="size-3.5" aria-hidden="true" />
          Remove
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={onSkip}
          disabled={hideSensitive || partPaid}
          aria-label={`Skip ${notification.name}`}
          title={hideSensitive
            ? HIDDEN_HINT
            : partPaid
              ? 'Part of this bill has already been paid, so it cannot be skipped. Pay the rest instead.'
              : 'Skip this one without recording a payment'}
        >
          Skip this one
        </Button>
      </div>
    </div>
  )
}
