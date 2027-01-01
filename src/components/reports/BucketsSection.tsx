import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Wallet } from 'lucide-react'
import type { AppTab, CategorySummary, SavingsGoal, StabilityRecovery, Transaction } from '../../types'
import type { NavigateToLedgerOptions } from '../dashboard/types'
import { splitBucketMoves } from '../../lib/bucketMoves'
import { getCategoryChartColor } from '../../lib/categoryColors'
import { bucketEarmarked, getBucketAvailability } from '../../lib/freeRewards'
import { cn, SENSITIVE_AMOUNT_MASK } from '../../lib/utils'
import { AmountText } from '../ui/AmountText'
import { Button } from '../ui/Button'
import { CategoryIcon } from '../ui/CategoryIcon'
import { CollapsibleBody } from '../ui/CollapsibleBody'
import { SectionHeader } from '../ui/SectionHeader'
import { SegmentedMeter } from '../ui/SegmentedMeter'
import { panelClass } from '../ui/panelStyles'
import { BucketAccountsSheet } from './BucketAccountsSheet'

interface GrowthMetric { target: number; currentPct: number; pending: number; safePct: number; atRiskPct: number }
interface EssentialsMetric { totalAvailable: number; currentPct: number; pending: number; projectedPct: number; atRiskPct: number }
interface StabilityMetric { hasTarget: boolean; currentPct: number; pending: number; projectedPct: number; atRiskPct: number }

export interface BucketsSectionProps {
  categories: CategorySummary[]
  isCurrentCycle: boolean
  cycleLabel: string
  pendingDeductionsByCategory: Record<string, number>
  savingsGoals?: SavingsGoal[]
  /** The cycle's own entries, for naming what moved a bucket besides its income and its spending. */
  cycleTransactions?: Transaction[]
  /** What the Stability fund was put back and is still owed. */
  stabilityRecovery?: StabilityRecovery
  currency: string
  /** Sensitive mode or the balance toggle: either hides the rolling balances. */
  amountsMasked: boolean
  formatCurrency: (value: number) => string
  /** Plan figures follow sensitive mode only, as the plan metrics always have. */
  formatSensitive: (value: number) => ReactNode
  growthMetric: GrowthMetric
  essentialsMetric: EssentialsMetric
  stabilityMetric: StabilityMetric
  targetStabilityFund: number
  onNavigateToAccounts?: (targetIdOrBucket?: string | null) => void
  onNavigateToLedger?: (options: NavigateToLedgerOptions) => void
  onNavigate?: (tab: AppTab) => void
}

const PENDING_COLOR = 'var(--color-amber-500)'
const POSITIVE_AMOUNT = 'text-emerald-600 dark:text-emerald-400'
const NEGATIVE_BALANCE = 'text-red-600 dark:text-red-400'
const PENDING_AMOUNT = 'text-amber-700 dark:text-amber-300'
const MEASURE_CAPTION = 'mt-1.5 flex items-baseline justify-between gap-2 text-caption'
const DETAIL_LIST = 'space-y-2 rounded-control inset-group p-3'
const pct = (value: number) => `${(value * 100).toFixed(1)}%`

interface PlanMeter {
  label: string
  /** Current share, 0-1. */
  current: number
  /** Share after pending bills, 0-1; shown only while something is pending. */
  projected?: number
  fill: number
  atRisk: number
}

/**
 * The four buckets as one object: each bucket's rolling balance is the figure with its change this
 * cycle under it, its plan measure is the bar, and the ledger behind the balance -- income added,
 * carried over, moves and whatever is still pending -- is detail that a row opens in place, at
 * every width. The change counts every row, adjustments included: a bucket that got its income and
 * was then drawn down further reads as down, however green the income is.
 */
export function BucketsSection({
  categories,
  isCurrentCycle,
  cycleLabel,
  pendingDeductionsByCategory,
  savingsGoals = [],
  cycleTransactions,
  stabilityRecovery,
  currency,
  amountsMasked,
  formatCurrency,
  formatSensitive,
  growthMetric,
  essentialsMetric,
  stabilityMetric,
  targetStabilityFund,
  onNavigateToAccounts,
  onNavigateToLedger,
  onNavigate,
}: BucketsSectionProps) {
  const [openBuckets, setOpenBuckets] = useState<ReadonlySet<string>>(() => new Set())
  const [accountsBucketName, setAccountsBucketName] = useState<string | null>(null)
  const accountsBucket = accountsBucketName ? categories.find(category => category.name === accountsBucketName) ?? null : null
  const amount = (value: number) => amountsMasked ? SENSITIVE_AMOUNT_MASK : formatCurrency(value)
  const balanceTone = (value: number) => !amountsMasked && value < 0 ? NEGATIVE_BALANCE : undefined
  const signed = (value: number) => amountsMasked
    ? SENSITIVE_AMOUNT_MASK
    : Math.abs(value) < 0.005
      ? formatCurrency(0)
      : `${value < 0 ? '−' : '+'}${formatCurrency(Math.abs(value))}`

  const toggle = (name: string) => setOpenBuckets(current => {
    const next = new Set(current)
    if (next.has(name)) next.delete(name)
    else next.add(name)
    return next
  })

  const planMeter = (bucket: CategorySummary): PlanMeter | null => {
    // Below zero there is no share left to measure; the caption says so instead of 0% -> 0%.
    if (bucket.name === 'Essentials' && bucket.remaining < 0) return null
    if (bucket.name === 'Essentials') {
      return { label: 'Remaining', current: essentialsMetric.currentPct, projected: essentialsMetric.pending > 0 ? essentialsMetric.projectedPct : undefined, fill: essentialsMetric.projectedPct, atRisk: essentialsMetric.pending > 0 ? essentialsMetric.atRiskPct : 0 }
    }
    if (bucket.name === 'Growth') {
      return { label: 'Plan achieved', current: growthMetric.currentPct, projected: growthMetric.pending > 0 ? growthMetric.safePct : undefined, fill: growthMetric.safePct, atRisk: growthMetric.pending > 0 ? growthMetric.atRiskPct : 0 }
    }
    if (bucket.name === 'Stability' && stabilityMetric.hasTarget) {
      return { label: 'Progress to target', current: stabilityMetric.currentPct, projected: stabilityMetric.pending > 0 ? stabilityMetric.projectedPct : undefined, fill: stabilityMetric.projectedPct, atRisk: stabilityMetric.pending > 0 ? stabilityMetric.atRiskPct : 0 }
    }
    return null
  }

  return (
    <section id="report-section-buckets" aria-labelledby="report-buckets-heading" className="@container space-y-3">
      <SectionHeader
        titleId="report-buckets-heading"
        title="Buckets"
        description="What each bucket holds, and how much it went up or down this cycle."
      />
      <ul className={cn(panelClass, 'divide-y divide-border/60 overflow-hidden')}>
        {categories.map(bucket => {
          const key = bucket.name.toLowerCase()
          const pending = pendingDeductionsByCategory[bucket.name] ?? 0
          const rewards = isCurrentCycle && bucket.name === 'Rewards'
            ? getBucketAvailability(bucket.remaining, savingsGoals, pending, 'Rewards')
            : null
          const accountCount = bucket.accounts?.length ?? 0
          const open = openBuckets.has(bucket.name)
          const detailsId = `bucket-details-${key}`
          const color = getCategoryChartColor(bucket.name)
          const plan = planMeter(bucket)
          const freeShare = rewards && bucket.remaining > 0 ? Math.min(1, rewards.freeToSpend / bucket.remaining) : null
          const projected = bucket.remaining - pending
          // Rewards already folds its commitments into "Reserved"; every other bucket names them here.
          // Today's earmarks describe today's balances, so a past cycle shows none.
          const held = isCurrentCycle && bucket.name !== 'Rewards' ? bucketEarmarked(savingsGoals, bucket.name) : 0
          const freeAfterHeld = Math.round((projected - held) * 100) / 100
          const income = bucket.incomeAllocated
          // Whatever income and spending do not explain: transfers, refunds, interest, corrections.
          const moves = splitBucketMoves(bucket, cycleTransactions)
          const recovery = bucket.name === 'Stability' ? stabilityRecovery : undefined
          const hasChanged = Math.abs(bucket.netChange) >= 0.005

          return (
            <li key={bucket.name} data-testid={`bucket-${key}`} className="min-w-0">
              <div className="relative px-4 py-3.5 transition-colors has-[>button:hover]:bg-surface-2/60 sm:px-5">
                <Button
                  variant="tertiary"
                  onClick={() => toggle(bucket.name)}
                  aria-expanded={open}
                  aria-controls={detailsId}
                  aria-label={`${bucket.name} details`}
                  className="absolute inset-0 z-0 size-full min-h-0 rounded-none p-0 hover:bg-transparent focus-visible:-outline-offset-2"
                />
                <div className="pointer-events-none relative grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-3 @2xl:grid-cols-[auto_8rem_minmax(0,1fr)_minmax(9rem,auto)_auto]">
                  <CategoryIcon category={bucket.name} size="sm" />
                  <div className="min-w-0">
                    <h3 className="truncate text-body font-medium text-foreground">{bucket.name}</h3>
                    <p className="truncate text-caption text-muted-foreground tabular-nums">{(bucket.allocation * 100).toFixed(0)}% of income</p>
                  </div>
                  <div className="text-right @2xl:col-start-4">
                    <span className="sr-only">Remaining balance </span>
                    <AmountText
                      value={bucket.remaining}
                      currency={currency}
                      isMasked={amountsMasked}
                      className={cn('text-subsection text-foreground', balanceTone(bucket.remaining))}
                    />
                    <p data-testid={`bucket-change-${key}`} className="text-caption text-muted-foreground tabular-nums">
                      <span className="sr-only">Change this cycle </span>
                      {amountsMasked || hasChanged ? (
                        <AmountText
                          value={bucket.netChange}
                          currency={currency}
                          isMasked={amountsMasked}
                          signDisplay="always"
                          tone="positive"
                          className={cn('font-medium', !amountsMasked && bucket.netChange < 0 && 'text-foreground')}
                        />
                      ) : 'No change'}
                    </p>
                  </div>
                  <ChevronDown
                    aria-hidden="true"
                    className={cn('size-4 text-muted-foreground transition-transform duration-(--duration-enter) ease-fluid', open && 'rotate-180')}
                  />
                  {/* Under the name on a phone; between the name and the balance once a row has room. */}
                  <div className="col-span-full min-w-0 empty:hidden @2xl:col-span-1 @2xl:col-start-3 @2xl:row-start-1 @2xl:pl-3">
                    {plan ? (
                      <>
                        <SegmentedMeter
                          size="sm"
                          total={1}
                          label={`${bucket.name} ${plan.label.toLowerCase()}: ${pct(plan.current)}${plan.projected !== undefined ? `, ${pct(plan.projected)} after pending bills` : ''}`}
                          segments={[
                            { label: plan.label, value: plan.fill, color },
                            { label: 'Pending', value: plan.atRisk, color: PENDING_COLOR },
                          ]}
                        />
                        <p className={MEASURE_CAPTION}>
                          <span className="text-muted-foreground">{plan.label}</span>
                          <span className="tabular-nums text-foreground">
                            {pct(plan.current)}
                            {plan.projected !== undefined && <span className="ml-1 text-amber-700 dark:text-amber-300">→ {pct(plan.projected)}</span>}
                          </span>
                        </p>
                      </>
                    ) : freeShare !== null ? (
                      <>
                        <SegmentedMeter
                          size="sm"
                          total={1}
                          label={`${bucket.name}: ${Math.round(freeShare * 100)}% of the balance is free to spend`}
                          segments={[{ label: 'Free to spend', value: freeShare, color }]}
                        />
                        <p className={MEASURE_CAPTION}>
                          <span className="text-muted-foreground">Share free to spend</span>
                          <span className="tabular-nums text-foreground">{Math.round(freeShare * 100)}%</span>
                        </p>
                      </>
                    ) : bucket.name === 'Essentials' && bucket.remaining < 0 ? (
                      <p className="text-caption text-red-600 dark:text-red-400">Below zero, so nothing is left to spend this cycle.</p>
                    ) : bucket.name === 'Stability' ? (
                      <p className="text-caption text-muted-foreground">No Stability limit is set.</p>
                    ) : null}
                  </div>
                </div>
              </div>

              <CollapsibleBody id={detailsId} open={open}>
                <div className="grid min-w-0 gap-3 px-4 pb-4 sm:px-5 @2xl:grid-cols-2">
                  {/* A sum the reader can check: carried over + income - spent + moves = balance now. */}
                  <dl className={DETAIL_LIST}>
                    <DetailRow label="Carried over" value={amount(bucket.budget)} className={balanceTone(bucket.budget)} />
                    <DetailRow label="Income added" value={signed(income)} className={!amountsMasked && income >= 0.005 ? POSITIVE_AMOUNT : undefined} />
                    {bucket.spent !== undefined && <DetailRow label="Spent" value={signed(-bucket.spent)} />}
                    {moves.map(move => <DetailRow key={move.kind} label={move.label} value={signed(move.amount)} className="text-muted-foreground" />)}
                    <DetailRow
                      label="Balance now"
                      value={amount(bucket.remaining)}
                      className={cn('font-semibold', balanceTone(bucket.remaining))}
                    />
                  </dl>

                  {(rewards || pending > 0 || held > 0 || bucket.name === 'Growth' || bucket.name === 'Stability') && (
                    <dl className={DETAIL_LIST}>
                      {rewards ? (
                        <>
                          <DetailRow label="Reserved for bills and goals" value={amount(rewards.committed)} />
                          <DetailRow label="Free to spend" value={amount(rewards.freeToSpend)} className={cn('font-semibold', !amountsMasked && rewards.freeToSpend > 0 && POSITIVE_AMOUNT)} />
                        </>
                      ) : pending > 0 && (
                        <>
                          <DetailRow label="Pending" value={signed(-pending)} className={!amountsMasked ? PENDING_AMOUNT : undefined} />
                          <DetailRow
                            label="Projected"
                            value={amount(projected)}
                            className={cn('font-semibold', balanceTone(projected))}
                          />
                        </>
                      )}
                      {held > 0 && (
                        <>
                          <DetailRow label="Held for commitments" value={signed(-held)} />
                          {/* A bucket that holds less than it promised says by how much, not "0 free". */}
                          <DetailRow
                            label={freeAfterHeld < 0 ? 'Short for bills and commitments' : 'Free after bills and commitments'}
                            value={amount(Math.abs(freeAfterHeld))}
                            className={cn('font-semibold', !amountsMasked && freeAfterHeld > 0 && POSITIVE_AMOUNT, balanceTone(freeAfterHeld))}
                          />
                        </>
                      )}
                      {bucket.name === 'Growth' && (
                        <DetailRow
                          label={`Plan target · ${(bucket.allocation * 100).toFixed(0)}% of income`}
                          value={formatSensitive(growthMetric.target)}
                        />
                      )}
                      {bucket.name === 'Stability' && (
                        <DetailRow label="Fund target" value={stabilityMetric.hasTarget ? formatSensitive(targetStabilityFund) : 'No limit set'} />
                      )}
                      {recovery && recovery.putBackThisCycle > 0 && (
                        <DetailRow label="Put back this cycle" value={signed(recovery.putBackThisCycle)} />
                      )}
                      {recovery && recovery.outstandingShortfall > 0 && (
                        <DetailRow label="Still to put back" value={amount(recovery.outstandingShortfall)} className={!amountsMasked ? PENDING_AMOUNT : undefined} />
                      )}
                    </dl>
                  )}

                  <div className="col-span-full flex flex-wrap items-center justify-end gap-1.5">
                    {bucket.name === 'Growth' && onNavigate && (
                      <Button variant="tertiary" size="sm" onClick={() => onNavigate('investments')} aria-label="View Growth Investments">
                        Investments
                        <ChevronRight className="size-3.5" aria-hidden="true" />
                      </Button>
                    )}
                    {onNavigateToLedger && (
                      <Button
                        variant="tertiary"
                        size="sm"
                        onClick={() => onNavigateToLedger({
                          category: bucket.name,
                          showAllCycles: bucket.name === 'Growth' || bucket.name === 'Stability',
                        })}
                        aria-label={`View ${bucket.name} activity in Ledger`}
                      >
                        Activity
                        <ChevronRight className="size-3.5" aria-hidden="true" />
                      </Button>
                    )}
                    {accountCount > 0 && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setAccountsBucketName(bucket.name)}
                        aria-label={`View account breakdown for ${bucket.name}`}
                      >
                        <Wallet className="size-3.5" aria-hidden="true" />
                        {accountCount} {accountCount === 1 ? 'account' : 'accounts'}
                      </Button>
                    )}
                  </div>
                </div>
              </CollapsibleBody>
            </li>
          )
        })}
      </ul>

      <BucketAccountsSheet
        bucket={accountsBucket}
        onClose={() => setAccountsBucketName(null)}
        isCurrentCycle={isCurrentCycle}
        cycleLabel={cycleLabel}
        amountsMasked={amountsMasked}
        formatCurrency={formatCurrency}
        onNavigateToAccounts={onNavigateToAccounts}
      />
    </section>
  )
}

function DetailRow({ label, value, className }: { label: string; value: ReactNode; className?: string }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3 text-caption">
      <dt className="min-w-0 truncate text-muted-foreground">{label}</dt>
      <dd className={cn('shrink-0 font-medium tabular-nums text-foreground', className)}>{value}</dd>
    </div>
  )
}
