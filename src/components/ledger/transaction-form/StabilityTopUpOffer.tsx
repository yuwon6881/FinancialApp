import { useId } from 'react'
import { ChevronRight } from 'lucide-react'
import { formatAmountParts } from '../../../lib/amountFormat'
import { computeIncomeLedgerCategory, type IncomeSplitInput } from '../../../lib/incomeSplit'
import { getIncomeSplitAmounts } from '../../../lib/incomeSplitProjection'
import type { RecoveryOffer } from '../../../lib/stabilityRecovery'
import { formatCurrencyVal, maskCurrencyInput } from '../../../lib/utils'
import { Button } from '../../ui/Button'
import { Checkbox } from '../../ui/Checkbox'
import { InfoHint } from '../../ui/InfoHint'
import { Input } from '../../ui/Input'
import { typedAmount } from '../../../lib/math'

interface StabilityTopUpOfferProps {
  offer: RecoveryOffer | null
  accepted: boolean
  onToggle: (accepted: boolean) => void
  /** Empty string means "follow the offer's default", so it tracks a changing salary. */
  amount: string
  onAmountChange: (amount: string) => void
  income: Omit<IncomeSplitInput, 'recoveryTopUp'>
  currency: string
  hideSensitive: boolean
  error?: string
}

/**
 * The offer to put money back into the Stability fund, shown while entering income.
 *
 * A decision, never a default: it renders unticked every time the form opens, because how much a
 * person can spare varies cycle to cycle and a pre-ticked box would move money they did not
 * choose to move. The suggestion is this cycle's payment less what this income's usual Stability
 * share already puts back; the amount is editable up to everything still owed.
 */
export function StabilityTopUpOffer({
  offer,
  accepted,
  onToggle,
  amount,
  onAmountChange,
  income,
  currency,
  hideSensitive,
  error,
}: StabilityTopUpOfferProps) {
  const checkboxId = useId()
  const amountId = useId()
  if (!offer || offer.maxTopUp <= 0) return null

  const typed = typedAmount(amount)
  const chosen = amount.trim() === '' ? offer.proposedTopUp : typed
  const overMax = chosen > offer.maxTopUp
  const overSafe = !overMax && chosen > offer.safeCap
  const invalid = (!hideSensitive && overMax) || !Number.isFinite(chosen) || chosen <= 0 || Boolean(error)

  const isSuggestedPressed = amount.trim() === ''
  const hasCustomAmount = amount.trim() !== '' && Number.isFinite(typed)
  const isAllPressed = hasCustomAmount && (chosen === offer.maxTopUp || Math.abs(chosen - offer.maxTopUp) < 0.005)

  // Masked amounts are decoration for a screen reader; the labels carry the meaning.
  const money = (value: number) =>
    hideSensitive ? <span aria-hidden="true">•••</span> : formatCurrencyVal(value, currency)

  return (
    <div className="rounded-control inset-group p-3.5 sm:col-span-2">
      <div className="flex items-center gap-3">
        <Checkbox
          id={checkboxId}
          checked={accepted}
          onChange={event => onToggle(event.target.checked)}
          className="shrink-0"
        />
        <label htmlFor={checkboxId} className="flex min-w-0 flex-1 cursor-pointer items-center gap-1 text-body font-semibold text-foreground select-none">
          <span>Put money back into your Stability fund</span>
          <InfoHint
            label="What putting money back means"
            text="Money you took out of your Stability fund can be put back from this income. Your usual Stability share already counts; this is extra on top of it."
          />
        </label>
      </div>

      <p className="mt-1.5 text-caption text-muted-foreground">
        Up to {money(offer.maxTopUp)} can go back from this income.
      </p>

      {!accepted && offer.proposedTopUp > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              onToggle(true)
              onAmountChange('')
            }}
          >
            Put back {money(offer.proposedTopUp)}
          </Button>
          {offer.proposedTopUp < offer.maxTopUp && (
            <span className="text-caption text-muted-foreground">
              of the {money(offer.maxTopUp)} still to go.
            </span>
          )}
        </div>
      )}

      {/* Two different reasons to suggest nothing, and calling the first one "covered" told the user
          they had already put money back when they had not. */}
      {!accepted && offer.proposedTopUp <= 0 && (
        <p className="mt-1.5 text-caption text-muted-foreground">
          {offer.isDeferred
            ? <>Putting this back starts next cycle, so nothing is asked for now. You can still put some back early.</>
            : offer.requestedTopUp > 0
              ? <>Bills and commitments already need the rest of this income, so nothing extra is suggested. You can still choose an amount.</>
              : offer.coveredBySalaryShare > 0
                ? <>Your usual share ({money(offer.coveredBySalaryShare)}) already covers this cycle&rsquo;s payment. You can still put back more.</>
                : <>This cycle&rsquo;s payment is covered. You can still choose to put back more.</>}
        </p>
      )}

      {accepted && (
        <div className="mt-3 space-y-3">
          <div role="group" aria-label="Amount to put back" className="flex flex-wrap items-center gap-2">
            {offer.proposedTopUp > 0 && (
              <Button
                type="button"
                size="sm"
                variant={isSuggestedPressed ? 'primary' : 'secondary'}
                aria-pressed={isSuggestedPressed}
                onClick={() => onAmountChange('')}
              >
                Suggested {money(offer.proposedTopUp)}
              </Button>
            )}
            {offer.maxTopUp > offer.proposedTopUp && (
              <Button
                type="button"
                size="sm"
                variant={isAllPressed ? 'primary' : 'secondary'}
                aria-pressed={isAllPressed} disabled={hideSensitive}
                onClick={() => onAmountChange(offer.maxTopUp.toFixed(2))}
              >
                All {money(offer.maxTopUp)}
              </Button>
            )}
          </div>

          <div>
            <label htmlFor={amountId} className="mb-1 block text-caption font-medium text-muted-foreground">
              Amount to put back (up to {money(offer.maxTopUp)})
            </label>
            <Input
              id={amountId}
              inputMode="decimal"
              value={amount}
              placeholder={!hideSensitive && offer.proposedTopUp > 0 ? offer.proposedTopUp.toFixed(2) : 'Enter an amount'}
              invalid={invalid}
              onChange={event => onAmountChange(maskCurrencyInput(event.target.value, amount))}
              className="w-full"
            />
          </div>

          {!hideSensitive && overMax && (
            <p className="text-caption text-destructive">
              That is more than the {money(offer.maxTopUp)} this pay packet can put back.
            </p>
          )}

          {error && (hideSensitive || !overMax) && (
            <p className="text-caption text-destructive">{error}</p>
          )}

          {!hideSensitive && overSafe && (
            <p className="text-caption text-amber-700 dark:text-amber-300">
              Above {money(offer.safeCap)}, bills or commitments may be short this cycle. Still your call.
            </p>
          )}

          {!invalid && (
            <p className="text-caption text-muted-foreground">
              {money(chosen)} goes back into your Stability fund.
            </p>
          )}

          {!hideSensitive && (
            <TopUpSplitPreview income={income} recoveryTopUp={invalid ? undefined : chosen} currency={currency} />
          )}
        </div>
      )}
    </div>
  )
}

function TopUpSplitPreview({
  income,
  recoveryTopUp,
  currency,
}: {
  income: Omit<IncomeSplitInput, 'recoveryTopUp'>
  recoveryTopUp?: number
  currency: string
}) {
  const before = getIncomeSplitAmounts({ amount: income.amount, ledgerCategory: computeIncomeLedgerCategory(income) }, income)
  const after = recoveryTopUp == null ? null : getIncomeSplitAmounts({
    amount: income.amount,
    ledgerCategory: computeIncomeLedgerCategory({ ...income, recoveryTopUp }),
  }, income)
  const money = (value: number) => {
    const { integer, fraction } = formatAmountParts(value, currency)
    return integer + fraction
  }

  return (
    <details open className="group rounded-control bg-muted p-2.5 dark:bg-card">
      <summary className="flex min-h-11 cursor-pointer items-center gap-1.5 text-label font-medium text-foreground lg:min-h-9 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-3.5 shrink-0 group-open:rotate-90" aria-hidden />
        Where it comes from
      </summary>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-caption tabular-nums">
          <caption className="pb-2 text-left text-muted-foreground">Estimated split of this income with and without the put-back ({currency})</caption>
          <thead>
            <tr className="border-b border-border text-muted-foreground">
              <th scope="col" className="pb-1.5 text-left font-medium">Bucket</th>
              <th scope="col" className="px-0.5 pb-1.5 text-right font-medium">Before</th>
              <th scope="col" className="px-0.5 pb-1.5 text-right font-medium">Change</th>
              <th scope="col" className="pb-1.5 text-right font-medium">After</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {before.map(({ bucket, amount }, index) => {
              const next = after?.[index]?.amount
              const change = next == null ? null : Math.round((next - amount) * 100) / 100
              return (
                <tr key={bucket}>
                  <th scope="row" className="py-2 pr-1 text-left font-medium text-foreground">
                    {bucket === 'Stability' ? 'Stability fund' : bucket}
                  </th>
                  <td className="whitespace-nowrap px-0.5 py-2 text-right text-muted-foreground">{money(amount)}</td>
                  <td className="whitespace-nowrap px-0.5 py-2 text-right text-muted-foreground">
                    {change == null ? '—' : `${change > 0 ? '+' : change < 0 ? '−' : ''}${money(Math.abs(change))}`}
                  </td>
                  <td className="whitespace-nowrap py-2 text-right font-semibold text-foreground">{next == null ? '—' : money(next)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {!after && (
        <p className="mt-2 text-caption text-muted-foreground">Enter a valid amount to see the updated split.</p>
      )}
    </details>
  )
}
