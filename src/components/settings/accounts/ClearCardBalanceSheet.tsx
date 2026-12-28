import { useEffect, useMemo, useState } from 'react'
import { CreditCard } from 'lucide-react'
import { BeforeAfter } from '../../ui/BeforeAfter'
import { BottomSheet } from '../../ui/BottomSheet'
import { Button } from '../../ui/Button'
import { ChoiceCards } from '../../ui/ChoiceCards'
import { CustomSelect } from '../../ui/CustomSelect'
import { DatePicker } from '../../ui/DatePicker'
import { FormField } from '../../ui/FormField'
import { ModalActions } from '../../ui/ModalActions'
import { SmartAmountInput } from '../../ui/SmartAmountInput'
import type { LedgerAccount, StabilityReloadIntent, Transaction, TransactionCategory } from '../../../types'
import {
  cardOwed,
  cardPaymentSources,
  cardStatementDue,
  defaultCardPaymentSource,
  defaultRebateCategory,
  planCardSettlement,
  type CardRemainder,
  type CardSettlementField,
} from '../../../lib/creditCards'
import { formatBillDueDate } from '../../../lib/accountBillRoster'
import { roundMoney } from '../../../lib/money'
import { getBucketImpact, getBucketOutflowWarning, type BucketWarningContext } from '../../../lib/transactionBucketWarnings'
import { formatCurrencyVal } from '../../../lib/utils'
import { getCategoryBadgeClass } from '../../../lib/categoryColors'
import { BucketImpactCard } from '../../ledger/transaction-form/BucketImpactCard'
import { getTodayDateString } from '../../ledger/transaction-form/transactionFormMapping'
import { StabilityReloadIntentCard } from '../../ledger/transaction-form/StabilityReloadIntentCard'
import { CardPaymentRemainder } from './CardPaymentRemainder'

interface ClearCardBalanceSheetProps {
  card: LedgerAccount | null
  accounts: LedgerAccount[]
  categories: TransactionCategory[]
  currency: string
  /** Day the financial cycle starts; a payment out of Stability schedules its put-back from it. */
  cycleDay?: number
  /** What each bucket holds and still has to cover, for the effect of paying from another bucket. */
  bucketContext?: BucketWarningContext
  onClose: () => void
  onConfirm: (transactions: Array<Omit<Transaction, 'id'>>) => void
}

type PaymentScope = 'statement' | 'full'

export function ClearCardBalanceSheet({
  card,
  accounts,
  categories,
  currency,
  cycleDay = 1,
  bucketContext,
  onClose,
  onConfirm,
}: ClearCardBalanceSheetProps) {
  const [sourceId, setSourceId] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState('')
  const [paymentScope, setPaymentScope] = useState<PaymentScope>('full')
  const [remainder, setRemainder] = useState<CardRemainder | null>(null)
  const [rebateCategory, setRebateCategory] = useState('')
  const [showErrors, setShowErrors] = useState(false)
  const [reloadIntent, setReloadIntent] = useState<StabilityReloadIntent>('Unanswered')
  const [repaymentCycles, setRepaymentCycles] = useState<number | null>(null)

  const sources = useMemo(() => (card ? cardPaymentSources(card, accounts) : []), [accounts, card])
  const rebateCategories = useMemo(
    () => categories.filter(category =>
      !category.isPendingDelete
      && category.type !== 'outflow'
      && !['transfer', 'adjustment'].includes(category.name.trim().toLowerCase())),
    [categories],
  )
  const owed = card ? cardOwed(card) : 0
  const statementDue = card ? cardStatementDue(card) : null
  // Worth offering only when it differs from paying everything off.
  const canPayStatement = statementDue !== null && statementDue > 0 && statementDue < owed

  useEffect(() => {
    if (!card) return
    // A card with a statement is usually paid by its statement, so that is the starting amount.
    const startingAmount = canPayStatement ? statementDue : owed
    setSourceId(defaultCardPaymentSource(card, accounts, startingAmount))
    setAmount(startingAmount > 0 ? startingAmount.toFixed(2) : '')
    setDate(getTodayDateString())
    setPaymentScope(canPayStatement ? 'statement' : 'full')
    setRemainder(null)
    setRebateCategory(defaultRebateCategory(categories))
    setShowErrors(false)
    setReloadIntent('Unanswered')
    setRepaymentCycles(null)
    // Reset only when a different card opens; live balance updates must not wipe what was typed.
  }, [card?.id])

  // A live purchase must not inherit an earlier decision to write the remainder off as a rebate.
  useEffect(() => {
    setRemainder(null)
  }, [owed, statementDue])

  if (!card) return null

  const source = sources.find(candidate => candidate.id === sourceId)
  const parsedAmount = amount.trim() ? Number(amount) : Number.NaN
  const payStatement = canPayStatement && paymentScope === 'statement'
    && (!Number.isFinite(parsedAmount) || roundMoney(parsedAmount) <= statementDue)
  const target = payStatement ? statementDue : owed
  const rest = Number.isFinite(parsedAmount) ? roundMoney(target - parsedAmount) : 0
  const today = getTodayDateString()
  const plan = planCardSettlement({
    card,
    source,
    amountPaid: parsedAmount,
    payStatement,
    remainder,
    rebateCategory: rebateCategories.some(category => category.name === rebateCategory) ? rebateCategory : '',
    date,
    today,
    stabilityReloadIntent: reloadIntent,
    stabilityRepaymentCycles: repaymentCycles ?? undefined,
  })
  const errorFor = (field: CardSettlementField) =>
    !plan.ok && plan.field === field && (showErrors || field === 'amount' && Number.isFinite(parsedAmount))
      ? plan.message
      : undefined
  const money = (value: number) => formatCurrencyVal(value, currency)
  const submitLabel = payStatement && rest <= 0 ? 'Pay statement' : 'Record payment'

  const chooseScope = (scope: PaymentScope) => {
    setPaymentScope(scope)
    setAmount((scope === 'statement' && statementDue !== null ? statementDue : owed).toFixed(2))
    setRemainder(null)
  }

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!plan.ok) {
      setShowErrors(true)
      return
    }
    onConfirm(plan.transactions)
    onClose()
  }

  // Money leaving another bucket for this card is money that bucket no longer has to spend.
  const outflow = source && source.bucket !== card.bucket && bucketContext && plan.ok
    ? { bucket: source.bucket, amount: roundMoney(parsedAmount), context: bucketContext }
    : null
  const impact = outflow && getBucketImpact(outflow)

  return (
    <BottomSheet
      isOpen
      title="Pay card"
      onClose={onClose}
      maxWidthClassName="max-w-xl"
      footer={(
        <ModalActions>
          <Button variant="secondary" type="button" onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="clear-card-balance-form" disabled={!source}>
            {submitLabel}
          </Button>
        </ModalActions>
      )}
    >
      <form id="clear-card-balance-form" noValidate onSubmit={submit} className="space-y-5">
        <div className="flex items-center gap-3">
          <span className={`grid size-10 shrink-0 place-items-center rounded-full border ${getCategoryBadgeClass(card.bucket)}`} aria-hidden="true">
            <CreditCard className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="break-words text-subsection text-foreground">{card.name}</p>
            <p className="text-label text-muted-foreground">
              Owed today <span className="font-semibold tabular-nums text-foreground">{money(owed)}</span>
              {statementDue === 0 && <> · Statement balance <span className="font-semibold text-foreground">paid</span></>}
            </p>
            {typeof card.statementDay !== 'number' && (
              <p className="mt-0.5 text-caption text-muted-foreground">
                To pay just the statement balance, set the day it closes in this card&apos;s settings.
              </p>
            )}
          </div>
        </div>

        {sources.length === 0 ? (
          <p role="alert" className="rounded-control inset-group p-3.5 text-body text-muted-foreground">
            Add an account to pay this card from.
          </p>
        ) : (
          <>
            {canPayStatement && (
              <ChoiceCards
                className="grid-cols-1 min-[360px]:grid-cols-2"
                label="What to pay"
                value={payStatement ? 'statement' : 'full'}
                onChange={chooseScope}
                options={[
                  { value: 'statement', label: 'Statement balance', figure: money(statementDue), detail: `Closed ${formatBillDueDate(card.statementDate) ?? 'last month'}` },
                  { value: 'full', label: 'Full balance', figure: money(owed), detail: 'With newer purchases' },
                ]}
              />
            )}

            <FormField
              label={`Amount paid (${currency})`}
              required
              error={errorFor('amount')}
              hint="What left your account. Lower it if you paid part, or the bank took some off."
            >
              <SmartAmountInput
                value={amount}
                onChange={event => {
                  const next = event.target.value
                  if (canPayStatement && paymentScope === 'statement'
                    && (parsedAmount > statementDue) !== (Number(next) > statementDue)) setRemainder(null)
                  setAmount(next)
                }}
                placeholder={owed.toFixed(2)}
              />
            </FormField>

            {rest > 0 && Number.isFinite(parsedAmount) && parsedAmount > 0 && (
              <CardPaymentRemainder
                amount={money(rest)}
                bucket={card.bucket}
                remainder={remainder}
                rebateCategory={rebateCategory}
                rebateCategories={rebateCategories}
                remainderError={errorFor('remainder')}
                categoryError={errorFor('category')}
                onRemainderChange={setRemainder}
                onRebateCategoryChange={setRebateCategory}
              />
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <FormField label="Pay from" required error={errorFor('source')}>
                <CustomSelect
                  value={sourceId}
                  onChange={setSourceId}
                  placeholder="Choose an account"
                  options={sources.map(option => ({
                    value: option.id,
                    label: option.bucket === card.bucket ? option.name : `${option.name} (${option.bucket})`,
                    badge: money(option.remaining),
                    // Still listed so the user sees why it is not offered: an account holding
                    // nothing, or already overdrawn, cannot pay any part of the card.
                    disabled: option.remaining < 0.005,
                  }))}
                  ariaLabel="Account the payment comes from"
                  className="w-full"
                />
              </FormField>
              <FormField label="Date paid" required error={errorFor('date')}>
                <DatePicker value={date} onChange={setDate} max={today} ariaLabel="Date paid" className="w-full" />
              </FormField>
            </div>

            {source?.bucket === 'Stability' && (
              <StabilityReloadIntentCard
                date={date}
                amount={amount}
                intent={reloadIntent}
                repaymentCycles={repaymentCycles}
                error={errorFor('reload')}
                cycleDay={cycleDay}
                currency={currency}
                hideSensitive={false}
                onIntentChange={setReloadIntent}
                onRepaymentCyclesChange={setRepaymentCycles}
              />
            )}

            {impact && outflow && (
              <BucketImpactCard impact={impact} warning={getBucketOutflowWarning(outflow)} currency={currency} masked={false} />
            )}

            {plan.ok && source && (
              <div className="rounded-control inset-group px-3.5 text-label" aria-live="polite">
                <dl className="divide-y divide-foreground/10">
                  <PaymentLine label={source.name}>
                    <BeforeAfter changed before={money(source.remaining)} after={money(roundMoney(source.remaining - parsedAmount))} />
                  </PaymentLine>
                  <PaymentLine label={`${card.name} owes`}>
                    <BeforeAfter changed before={money(owed)} after={money(plan.stillOwed)} />
                  </PaymentLine>
                  {plan.credit > 0 && (
                    <PaymentLine label="In credit on the card"><span className="font-semibold tabular-nums text-foreground">{money(plan.credit)}</span></PaymentLine>
                  )}
                  {plan.rebate > 0 && (
                    <PaymentLine label={`Rebate · ${rebateCategory}`}><span className="font-semibold tabular-nums text-foreground">+{money(plan.rebate)}</span></PaymentLine>
                  )}
                </dl>
                <p className="border-t border-foreground/10 py-2.5 text-caption text-muted-foreground">
                  {plan.credit > 0
                    ? `That is ${money(plan.credit)} more than you owe. The card keeps it towards your next purchases. `
                    : plan.stillOwed === 0 ? 'The card will be fully paid off. ' : ''}
                  Paying a card moves money between your accounts, so it is not counted as spending again.
                </p>
              </div>
            )}
          </>
        )}
      </form>
    </BottomSheet>
  )
}

function PaymentLine({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2.5">
      <dt className="min-w-0 break-words text-muted-foreground">{label}</dt>
      <dd className="ml-auto shrink-0">{children}</dd>
    </div>
  )
}
