import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Wallet } from 'lucide-react'
import type { AppTab, CategorySummary, SavingsGoal, StabilityRecovery, Transaction } from '../../types'
import type { NavigateToLedgerOptions } from '../dashboard/types'
import { datedAfter, splitBucketMoves } from '../../lib/bucketMoves'
import { getCategoryChartColor } from '../../lib/categoryColors'
import { incomeShareShifts, sharePercent } from '../../lib/financialPlanMetrics'
import { getBucketTiedMoney } from '../../lib/freeRewards'
import { formatDateForApi } from '../../lib/cycle'
import { useFinancialToday } from '../../lib/useFinancialToday'
import { cn, SENSITIVE_AMOUNT_MASK } from '../../lib/utils'
import { AmountText } from '../ui/AmountText'
import { Button } from '../ui/Button'
import { CategoryIcon } from '../ui/CategoryIcon'
import { CollapsibleBody } from '../ui/CollapsibleBody'
import { SectionHeader } from '../ui/SectionHeader'
import { SegmentedMeter } from '../ui/SegmentedMeter'
import { SensitiveMask } from '../ui/SensitiveAmount'
import { panelClass } from '../ui/panelStyles'
import { BucketAccountsSheet } from './BucketAccountsSheet'

interface GrowthMetric { target: number; currentPct: number; pending: number; safePct: number; atRiskPct: number }
interface EssentialsMetric { totalAvailable: number; currentPct: number; pending: number; projectedPct: number; atRiskPct: number }
interface StabilityMetric { hasTarget: boolean; currentPct: number; pending: number; projectedPct: number; atRiskPct: number }

export interface BucketsSectionProps {
  categories: CategorySummary[]
  isCurrentCycle: boolean
  /** The cycle has not started: its balances hold only what is already recorded for it. */
  isUpcomingCycle?: boolean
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
const wholePct = (value: number) => `${Math.round(value * 100)}%`

interface BucketMeasure {
  label: string
  /** Current share, 0-1. */
  current: number
  /** Share after pending bills, 0-1. */
  projected?: number
  atRisk?: number
  format?: (share: number) => string
  /** Said instead of the bar when there is no share left to measure. */
  note?: string
  isBelowZero?: boolean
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
  isUpcomingCycle = false,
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

  const hasEnded = !isCurrentCycle && !isUpcomingCycle
  const shareShifts = incomeShareShifts(categories)
  const today = formatDateForApi(useFinancialToday())

  const measureOf = (bucket: CategorySummary, freeToSpend: number): BucketMeasure | null => {
    const isBelowZero = bucket.remaining < 0
    // Below zero there is no share left to measure, and the line says so instead of 0% -> 0%.
    const belowZero = !isBelowZero ? undefined
      : hasEnded ? 'Ended the cycle below zero.'
      : bucket.name === 'Stability' ? 'Below zero, so nothing is set aside for emergencies.'
      : 'Below zero, so nothing is left to spend this cycle.'
    if (bucket.name === 'Essentials') {
      const { currentPct, projectedPct, atRiskPct } = essentialsMetric
      return { label: 'Remaining', current: currentPct, projected: projectedPct, atRisk: atRiskPct, note: belowZero, isBelowZero }
    }
    if (bucket.name === 'Growth') {
      const { currentPct, safePct, atRiskPct, target } = growthMetric
      const noPlan = target > 0 ? undefined
        : bucket.allocation <= 0 ? 'The plan gives Growth no share of income.'
        : hasEnded ? 'No income came in, so there was no plan to reach.'
        : 'No income yet, so there is no plan to reach.'
      return { label: 'Plan achieved', current: currentPct, projected: safePct, atRisk: atRiskPct, note: noPlan }
    }
    if (bucket.name === 'Stability') {
      const { currentPct, projectedPct, atRiskPct, hasTarget } = stabilityMetric
      // Without a limit there is nothing to measure, hidden or not, so that note may always show.
      if (!hasTarget && (amountsMasked || !isBelowZero)) return { label: '', current: 0, note: 'No Stability limit is set.' }
      return { label: 'Progress to target', current: currentPct, projected: projectedPct, atRisk: atRiskPct, note: belowZero, isBelowZero }
    }
    // What is free depends on today's commitments, so only the current cycle has a share of it.
    if (!isCurrentCycle) return belowZero && !amountsMasked ? { label: '', current: 0, note: belowZero, isBelowZero } : null
    return {
      label: 'Share free to spend',
      current: bucket.remaining > 0 ? Math.min(1, freeToSpend / bucket.remaining) : 0,
      format: wholePct,
      note: belowZero ?? (bucket.remaining === 0 ? 'Nothing is left to spend.' : undefined),
      isBelowZero,
    }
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
          // Today's commitments and unpaid bills describe today's balances, so another cycle shows none.
          const tied = isCurrentCycle ? getBucketTiedMoney(bucket.remaining, savingsGoals, pending, bucket.name) : null
          const isRewards = bucket.name === 'Rewards'
          // Rewards folds its commitments into "Reserved"; every other bucket names them here.
          const held = tied && !isRewards ? tied.goals : 0
          const short = tied?.short ?? 0
          const claims = [
            pending > 0 && 'bills',
            (tied?.goals ?? 0) > 0 && (isRewards ? 'goals' : 'commitments'),
          ].filter(Boolean).join(' and ')
          const accountCount = bucket.accounts?.length ?? 0
          const open = openBuckets.has(bucket.name)
          const detailsId = `bucket-details-${key}`
          const color = getCategoryChartColor(bucket.name)
          const measure = measureOf(bucket, tied?.free ?? 0)
          const projected = Math.round((bucket.remaining - pending) * 100) / 100
          const income = bucket.incomeAllocated
          // Whatever income and spending do not explain: transfers, refunds, interest, corrections.
          const moves = splitBucketMoves(bucket, cycleTransactions)
          const ahead = isCurrentCycle ? datedAfter(bucket.name, cycleTransactions ?? [], today) : 0
          const shareShift = shareShifts[bucket.name] ?? 0
          const recovery = bucket.name === 'Stability' ? stabilityRecovery : undefined
          const hasChanged = Math.abs(bucket.netChange) >= 0.005
          // Money that came in and went out again is not the same as a bucket nobody touched.
          const wasUsed = income >= 0.005 || (bucket.spent ?? 0) >= 0.005 || moves.length > 0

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
                    <p className="truncate text-caption text-muted-foreground tabular-nums">{sharePercent(bucket.allocation)} of income</p>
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
                      ) : wasUsed ? 'No net change' : 'No change'}
                    </p>
                  </div>
                  <ChevronDown
                    aria-hidden="true"
                    className={cn('size-4 text-muted-foreground transition-transform duration-(--duration-enter) ease-fluid', open && 'rotate-180')}
                  />
                  {/* Under the name on a phone; between the name and the balance once a row has room. */}
                  <div className="col-span-full min-w-0 empty:hidden @2xl:col-span-1 @2xl:col-start-3 @2xl:row-start-1 @2xl:pl-3">
                    {measure && <BucketMeasureLine bucket={bucket.name} color={color} measure={measure} isMasked={amountsMasked} />}
                    {/* A bucket that holds less than it promised says by how much, not "0 free". */}
                    {!amountsMasked && short > 0 && bucket.remaining >= 0 && (
                      <p className={cn('mt-1 text-caption', PENDING_AMOUNT)}>{formatCurrency(short)} short for its {claims}.</p>
                    )}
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
                      label={isCurrentCycle ? 'Balance now' : hasEnded ? 'Balance at close' : 'Balance so far'}
                      value={amount(bucket.remaining)}
                      className={cn('font-semibold', balanceTone(bucket.remaining))}
                    />
                    {ahead !== 0 && <DetailRow label="Of which dated after today" value={signed(ahead)} className="text-muted-foreground" />}
                  </dl>

                  {((tied && isRewards) || pending > 0 || held > 0 || shareShift !== 0 || bucket.name === 'Growth' || bucket.name === 'Stability') && (
                    <dl className={DETAIL_LIST}>
                      {tied && isRewards ? (
                        <>
                          <DetailRow label="Reserved for bills and goals" value={amount(Math.round((tied.goals + tied.bills) * 100) / 100)} />
                          <FreeRow label="Free to spend" claims={claims} free={tied.free} short={short} isMasked={amountsMasked} format={amount} />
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
                          <FreeRow label={`Free after ${claims}`} claims={claims} free={tied?.free ?? 0} short={short} isMasked={amountsMasked} format={amount} />
                        </>
                      )}
                      {bucket.name === 'Growth' && (
                        <DetailRow
                          label={`Plan target · ${sharePercent(bucket.allocation)} of income`}
                          value={formatSensitive(growthMetric.target)}
                        />
                      )}
                      {bucket.name === 'Stability' && (
                        <DetailRow label="Fund target" value={stabilityMetric.hasTarget ? formatSensitive(targetStabilityFund) : 'No limit set'} />
                      )}
                      {shareShift !== 0 && (
                        <DetailRow label={shareShiftLabel(bucket.name, shareShift)} value={signed(shareShift)} />
                      )}
                      {recovery && recovery.putBackThisCycle > 0 && (
                        <DetailRow label="Put back this cycle" value={signed(recovery.putBackThisCycle)} />
                      )}
                      {recovery && isCurrentCycle && recovery.dueThisCycle > 0 && (
                        <DetailRow label="Still due this cycle" value={amount(recovery.dueThisCycle)} className={!amountsMasked ? PENDING_AMOUNT : undefined} />
                      )}
                      {recovery && isCurrentCycle && recovery.isDeferred && recovery.paymentNextCycle > 0 && (
                        <DetailRow label="First due next cycle" value={amount(recovery.paymentNextCycle)} />
                      )}
                      {recovery && recovery.outstandingShortfall > 0 && (
                        <DetailRow label="Still to put back" value={amount(recovery.outstandingShortfall)} className={!amountsMasked ? PENDING_AMOUNT : undefined} />
                      )}
                    </dl>
                  )}

                  <div className="col-span-full flex flex-wrap items-center justify-end gap-1.5">
                    {bucket.name === 'Growth' && onNavigate && (
                      <Button variant="secondary" size="sm" onClick={() => onNavigate('investments')} aria-label="View Growth Investments">
                        Investments
                        <ChevronRight className="size-3.5" aria-hidden="true" />
                      </Button>
                    )}
                    {bucket.name === 'Stability' && onNavigate && (
                      <Button variant="secondary" size="sm" onClick={() => onNavigate('stability')} aria-label="View Stability fund plan">
                        Fund plan
                        <ChevronRight className="size-3.5" aria-hidden="true" />
                      </Button>
                    )}
                    {onNavigateToLedger && (
                      <Button
                        variant="secondary"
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
        isUpcomingCycle={isUpcomingCycle}
        cycleLabel={cycleLabel}
        amountsMasked={amountsMasked}
        formatCurrency={formatCurrency}
        onNavigateToAccounts={onNavigateToAccounts}
      />
    </section>
  )
}

/** Which way a share went. Stability is always one end of it: see `incomeShareShifts`. */
function shareShiftLabel(bucket: string, shift: number) {
  if (bucket === 'Stability') return shift > 0 ? 'Extra from other buckets\' shares' : 'Share passed to other buckets'
  return shift > 0 ? 'Extra from Stability\'s share' : 'Share passed to Stability'
}

/**
 * The bar and its caption. A bar's length and a percentage give the balance away beside a target or
 * an income that is still shown, and a line about being below zero gives its sign away, so while
 * amounts are hidden every bucket draws the same empty bar.
 */
function BucketMeasureLine({ bucket, color, measure, isMasked }: {
  bucket: string
  color: string
  measure: BucketMeasure
  isMasked: boolean
}) {
  const { label, current, projected, atRisk = 0, format = pct, note, isBelowZero } = measure
  if (note && (!isMasked || !label)) {
    return <p className={cn('text-caption', isBelowZero ? NEGATIVE_BALANCE : 'text-muted-foreground')}>{note}</p>
  }
  // An arrow from a figure to itself says nothing.
  const after = !isMasked && projected !== undefined && format(projected) !== format(current) ? format(projected) : null
  return (
    <>
      <SegmentedMeter
        size="sm"
        total={1}
        label={`${bucket} ${label.toLowerCase()}: ${isMasked ? 'hidden' : `${format(current)}${after ? `, ${after} after pending bills` : ''}`}`}
        segments={isMasked ? [] : [
          { label, value: projected ?? current, color },
          { label: 'Pending', value: atRisk, color: PENDING_COLOR },
        ]}
      />
      <p className={MEASURE_CAPTION}>
        <span className="text-muted-foreground">{label}</span>
        {isMasked ? <SensitiveMask /> : (
          <span className="tabular-nums text-foreground">
            {format(current)}
            {after && <span className="ml-1 text-amber-700 dark:text-amber-300">→ {after}</span>}
          </span>
        )}
      </p>
    </>
  )
}

/** What is left after everything a bucket has promised, or how much of that it cannot cover. */
function FreeRow({ label, claims, free, short, isMasked, format }: {
  label: string
  claims: string
  free: number
  short: number
  isMasked: boolean
  format: (value: number) => string
}) {
  // Hidden amounts keep the one label: "Short" would tell what the mask is there to hide.
  if (isMasked || short <= 0) {
    return <DetailRow label={label} value={format(free)} className={cn('font-semibold', !isMasked && free > 0 && POSITIVE_AMOUNT)} />
  }
  return <DetailRow label={`Short for ${claims}`} value={format(short)} className={cn('font-semibold', NEGATIVE_BALANCE)} />
}

function DetailRow({ label, value, className }: { label: string; value: ReactNode; className?: string }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3 text-caption">
      <dt className="min-w-0 truncate text-muted-foreground">{label}</dt>
      <dd className={cn('shrink-0 font-medium tabular-nums text-foreground', className)}>{value}</dd>
    </div>
  )
}
