import { ArrowRight, Lock } from 'lucide-react'
import { getCategoryChartColor } from '../../../lib/categoryColors'
import { roundMoney } from '../../../lib/money'
import { formatCurrencyVal } from '../../../lib/utils'
import { FormField } from '../../ui/FormField'
import { SmartAmountInput } from '../../ui/SmartAmountInput'

export interface RewardsCommitmentBreakdown {
  goals: number
  bills: number
}

interface RewardsBalanceSplitSectionProps {
  accountName: string
  accountRemaining: number
  isCard: boolean
  bucketAccountsCount: number
  effectiveBucketTotal: number
  nextBucketTotal: number
  rewardsAvailability: { committed: number; freeToSpend: number }
  rewardsBreakdown?: RewardsCommitmentBreakdown
  balanceAmount: string
  balanceError: string | null
  balanceDiff: number
  isBalanceDirty: boolean
  isBalanceValid: boolean
  canEdit: boolean
  disabledHint: string
  currency: string
  onBalanceChange: (next: string) => void
}

function formatAccountState(value: number, isCard: boolean, currency: string): string {
  if (!isCard) return formatCurrencyVal(value, currency)
  if (value <= -0.005) return `Owed ${formatCurrencyVal(Math.abs(value), currency)}`
  if (value >= 0.005) return `${formatCurrencyVal(value, currency)} in credit`
  return `Paid off (${formatCurrencyVal(0, currency)})`
}

function describeCommitted(
  committed: number,
  currency: string,
  breakdown?: RewardsCommitmentBreakdown,
): string {
  if (breakdown) {
    if (breakdown.goals > 0 && breakdown.bills > 0) {
      return `${formatCurrencyVal(breakdown.goals, currency)} in commitments · ${formatCurrencyVal(breakdown.bills, currency)} in pending bills`
    }
    if (breakdown.goals > 0) return 'Reserved for active commitments'
    if (breakdown.bills > 0) return 'Held for pending Rewards bills'
    return 'No commitments or pending bills'
  }
  return committed > 0
    ? 'Reserved for commitments and pending bills'
    : 'No commitments or pending bills'
}

export function RewardsBalanceSplitSection({
  accountName,
  accountRemaining,
  isCard,
  bucketAccountsCount,
  effectiveBucketTotal,
  nextBucketTotal,
  rewardsAvailability,
  rewardsBreakdown,
  balanceAmount,
  balanceError,
  balanceDiff,
  isBalanceDirty,
  isBalanceValid,
  canEdit,
  disabledHint,
  currency,
  onBalanceChange,
}: RewardsBalanceSplitSectionProps) {
  const { committed, freeToSpend } = rewardsAvailability
  const committedColor = getCategoryChartColor('Rewards')
  const freeColor = 'color-mix(in srgb, var(--foreground) 18%, transparent)'

  const displayedFree = isBalanceValid
    ? Math.max(0, roundMoney(nextBucketTotal - committed))
    : freeToSpend
  const meterTotal = committed + displayedFree
  const committedPct = meterTotal > 0 ? Math.min(100, (committed / meterTotal) * 100) : 0
  const freePct = Math.max(0, 100 - committedPct)
  const shortfall = roundMoney(Math.max(0, committed - effectiveBucketTotal))

  const nextAccountRemaining = roundMoney(accountRemaining + balanceDiff)
  const otherAccountsCount = Math.max(0, bucketAccountsCount - 1)
  const otherAccountsTotal = roundMoney(effectiveBucketTotal - accountRemaining)
  const displayAccountName = accountName.trim() || 'This account'

  return (
    <div className="space-y-3 rounded-control inset-group p-3.5">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-caption text-muted-foreground">
          <span>Rewards pool split</span>
          <span className="tabular-nums">
            {meterTotal > 0
              ? `${Math.round(committedPct)}% committed · ${Math.round(freePct)}% free`
              : 'Empty pool'}
          </span>
        </div>
        <div
          className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-foreground/8"
          role="img"
          aria-label={meterTotal > 0
            ? `${Math.round(committedPct)}% of Rewards is fixed as committed and ${Math.round(freePct)}% is free to spend`
            : 'No money in Rewards yet'}
        >
          <div
            className="h-full transition-[width] duration-200"
            style={{ width: `${committedPct}%`, backgroundColor: committedColor }}
          />
          <div
            className="h-full transition-[width] duration-200"
            style={{ width: `${freePct}%`, backgroundColor: freeColor }}
          />
        </div>
      </div>

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5 text-label">
            <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: committedColor }} aria-hidden="true" />
            <span className="font-medium text-foreground">Committed</span>
            <span className="inline-flex items-center gap-1 rounded-full border border-foreground/15 bg-muted px-2 py-0.5 text-micro font-medium text-muted-foreground dark:bg-card">
              <Lock className="size-2.5" aria-hidden="true" />
              Fixed
            </span>
          </div>
          <p className="text-caption text-muted-foreground">
            {describeCommitted(committed, currency, rewardsBreakdown)}
          </p>
        </div>
        <span className="shrink-0 text-body font-semibold text-foreground tabular-nums">
          {formatCurrencyVal(committed, currency)}
        </span>
      </div>

      <div className="border-t border-foreground/10" />

      <div className="space-y-1.5">
        <FormField
          label={`Free to spend (${currency})`}
          error={balanceError ?? undefined}
          hint={canEdit ? undefined : disabledHint}
        >
          <SmartAmountInput
            value={balanceAmount}
            onChange={event => onBalanceChange(event.target.value)}
            disabled={!canEdit}
            placeholder="0.00"
          />
        </FormField>

        {shortfall > 0 ? (
          <p className="text-caption font-medium text-amber-700 dark:text-amber-300">
            Commitments exceed Rewards by {formatCurrencyVal(shortfall, currency)}. Entering a positive free-to-spend amount covers that shortfall first.
          </p>
        ) : canEdit ? (
          !isBalanceDirty ? (
            <p className="text-caption text-muted-foreground">
              Free to spend unchanged · Only this section can be edited here.
            </p>
          ) : isBalanceValid ? (
            <p className="text-caption font-medium text-accent-ink">
              Was {formatCurrencyVal(freeToSpend, currency)} · {balanceDiff > 0 ? '+' : '−'}{formatCurrencyVal(Math.abs(balanceDiff), currency)} on {displayAccountName}
            </p>
          ) : null
        ) : null}
      </div>

      <dl className="space-y-1.5 border-t border-foreground/10 pt-2.5 text-caption">
        <div className="flex items-center justify-between gap-3">
          <dt className="min-w-0 truncate text-muted-foreground">{displayAccountName}</dt>
          <dd className="flex shrink-0 items-center gap-1.5 font-semibold text-foreground tabular-nums">
            <span>{formatAccountState(accountRemaining, isCard, currency)}</span>
            {isBalanceDirty && isBalanceValid && (
              <>
                <ArrowRight className="size-3 text-muted-foreground" aria-label="becomes" />
                <span>{formatAccountState(nextAccountRemaining, isCard, currency)}</span>
              </>
            )}
          </dd>
        </div>
        {otherAccountsCount > 0 && (
          <div className="flex items-center justify-between gap-3">
            <dt className="min-w-0 truncate text-muted-foreground">
              {otherAccountsCount === 1 ? 'Other Rewards account' : `Other Rewards accounts (${otherAccountsCount})`}
            </dt>
            <dd className="shrink-0 text-muted-foreground tabular-nums">
              {formatCurrencyVal(otherAccountsTotal, currency)} (unchanged)
            </dd>
          </div>
        )}
        <div className="flex items-center justify-between gap-3">
          <dt className="min-w-0 truncate text-muted-foreground">Rewards total</dt>
          <dd className="flex shrink-0 items-center gap-1.5 font-semibold text-foreground tabular-nums">
            <span>{formatCurrencyVal(effectiveBucketTotal, currency)}</span>
            {isBalanceDirty && isBalanceValid && (
              <>
                <ArrowRight className="size-3 text-muted-foreground" aria-label="becomes" />
                <span>{formatCurrencyVal(nextBucketTotal, currency)}</span>
              </>
            )}
          </dd>
        </div>
      </dl>
    </div>
  )
}
