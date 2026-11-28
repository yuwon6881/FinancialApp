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

function BeforeAfter({ before, after, showAfter }: { before: string; after: string; showAfter: boolean }) {
  return (
    <dd className="flex shrink-0 items-center gap-1.5 font-semibold text-foreground tabular-nums">
      <span>{before}</span>
      {showAfter && (
        <>
          <ArrowRight className="size-3 text-muted-foreground" aria-label="becomes" />
          <span>{after}</span>
        </>
      )}
    </dd>
  )
}

/**
 * The Rewards pool as two parts: committed money, which this sheet cannot move, and free to spend,
 * the one figure the user edits. The pool total heads the section once; the account rows appear
 * only when they add something -- another Rewards account to tell apart, or a pending change.
 */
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
  const money = (value: number) => formatCurrencyVal(value, currency)

  const displayedFree = isBalanceValid
    ? Math.max(0, roundMoney(nextBucketTotal - committed))
    : freeToSpend
  const meterTotal = committed + displayedFree
  const committedPct = meterTotal > 0 ? Math.min(100, (committed / meterTotal) * 100) : 0
  const freePct = Math.max(0, 100 - committedPct)
  const shortfall = roundMoney(Math.max(0, committed - effectiveBucketTotal))
  const showChange = isBalanceDirty && isBalanceValid

  const nextAccountRemaining = roundMoney(accountRemaining + balanceDiff)
  const otherAccountsCount = Math.max(0, bucketAccountsCount - 1)
  const otherAccountsTotal = roundMoney(effectiveBucketTotal - accountRemaining)
  const displayAccountName = accountName.trim() || 'This account'
  // With one Rewards account its balance is the pool total, already shown in the header.
  const showAccountRows = otherAccountsCount > 0 || showChange

  return (
    <div className="space-y-3 rounded-control inset-group p-3.5">
      <div className="space-y-2">
        <dl className="flex items-baseline justify-between gap-3 text-caption">
          <dt className="text-muted-foreground">Rewards total</dt>
          <BeforeAfter before={money(effectiveBucketTotal)} after={money(nextBucketTotal)} showAfter={showChange} />
        </dl>
        <div
          className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-foreground/8"
          role="img"
          aria-label={meterTotal > 0
            ? `${Math.round(committedPct)}% of Rewards is fixed as committed and ${Math.round(freePct)}% is free to spend`
            : 'No money in Rewards yet'}
        >
          <div className="h-full transition-[width] duration-200" style={{ width: `${committedPct}%`, backgroundColor: committedColor }} />
          <div className="h-full transition-[width] duration-200" style={{ width: `${freePct}%`, backgroundColor: freeColor }} />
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
        <span className="shrink-0 text-body font-semibold text-foreground tabular-nums">{money(committed)}</span>
      </div>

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
          Commitments exceed Rewards by {money(shortfall)}. Entering a positive free-to-spend amount covers that shortfall first.
        </p>
      ) : canEdit && showChange ? (
        <p className="text-caption font-medium text-accent-ink">
          Was {money(freeToSpend)} · {balanceDiff > 0 ? '+' : '−'}{money(Math.abs(balanceDiff))} on {displayAccountName}
        </p>
      ) : null}

      {showAccountRows && (
        <dl className="space-y-1.5 border-t border-foreground/10 pt-2.5 text-caption">
          <div className="flex items-center justify-between gap-3">
            <dt className="min-w-0 truncate text-muted-foreground">{displayAccountName}</dt>
            <BeforeAfter
              before={formatAccountState(accountRemaining, isCard, currency)}
              after={formatAccountState(nextAccountRemaining, isCard, currency)}
              showAfter={showChange}
            />
          </div>
          {otherAccountsCount > 0 && (
            <div className="flex items-center justify-between gap-3">
              <dt className="min-w-0 truncate text-muted-foreground">
                {otherAccountsCount === 1 ? 'Other Rewards account' : `Other Rewards accounts (${otherAccountsCount})`}
              </dt>
              <dd className="shrink-0 text-muted-foreground tabular-nums">{money(otherAccountsTotal)} (unchanged)</dd>
            </div>
          )}
        </dl>
      )}
    </div>
  )
}
