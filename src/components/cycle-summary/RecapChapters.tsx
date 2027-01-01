import type { ReactNode } from 'react'
import { ArrowDownRight, ArrowUpRight, LoaderCircle, TrendingDown, TrendingUp, Wallet } from 'lucide-react'
import { getCategoryBadgeClass } from '../../lib/categoryColors'
import { formatRate, savingsRatePointChange, type CycleSummary } from '../../lib/cycleSummary'
import { changeTone } from '../../lib/cycleSummaryTone'
import { formatOccurrenceDate } from '../../lib/formatOccurrenceDate'
import { percentReached } from '../../lib/stabilityIouLabels'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Meter } from '../ui/Meter'
import { InsightCard, StatTile } from './CycleSummaryCards'

interface ChapterProps {
  summary: CycleSummary
  formatSensitive: (value: number) => ReactNode
}

const shortDate = (value: string) => formatOccurrenceDate(value, { month: 'short', day: 'numeric' })
const daysLabel = (days: number) => `${days} ${days === 1 ? 'day' : 'days'}`

const NET_STATES = {
  ahead: { card: 'border-emerald-500/20 bg-emerald-500/5', amount: 'text-emerald-600 dark:text-emerald-400', sign: '+', line: 'Left after spending' },
  behind: { card: 'border-orange-500/20 bg-orange-500/5', amount: 'text-foreground', sign: '−', line: 'Spent beyond inflow' },
  even: { card: 'border-border bg-transparent', amount: 'text-foreground', sign: '', line: 'Broke even' },
} as const

export function NetChapter({ summary, formatSensitive }: ChapterProps) {
  const state = NET_STATES[summary.net > 0 ? 'ahead' : summary.net < 0 ? 'behind' : 'even']
  return (
    <div className="grid gap-3 sm:grid-cols-[1.25fr_1fr]">
      <div className={`rounded-2xl border p-4 sm:p-5 ${state.card}`}>
        <div className="flex items-center gap-1.5 text-label font-medium text-muted-foreground">
          {summary.net > 0 && <TrendingUp className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />}
          {summary.net < 0 && <TrendingDown className="size-3.5 text-muted-foreground" aria-hidden />}
          Net cash flow
        </div>
        <div className={`mt-2 text-display tabular-nums sm:text-hero ${state.amount}`}>
          {state.sign}{formatSensitive(Math.abs(summary.net))}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{state.line}</p>
        {/* Money set aside earlier still counts as spending, so say where it came from. */}
        {summary.stability.spent > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">{formatSensitive(summary.stability.spent)} of what went out came from your Stability fund.</p>
        )}
        {summary.completedCommitmentsTotal > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">{formatSensitive(summary.completedCommitmentsTotal)} of what went out paid for completed commitments.</p>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-1">
        <StatTile icon={<ArrowDownRight className="size-3.5 text-emerald-500" />} label="In" value={formatSensitive(summary.inflow)} />
        <StatTile icon={<ArrowUpRight className="size-3.5 text-muted-foreground" />} label="Out" value={formatSensitive(summary.expenses)} />
        {/* Only when it differs from total inflow: the savings rate divides by income, not by
            everything that came in, and a refund or a deposit straight into a bucket makes the two
            differ. Transfers are in neither. Showing just "In" left that rate impossible to reconcile. */}
        {Math.abs(summary.income - summary.inflow) > 0.005 && (
          <StatTile className="col-span-2 sm:col-span-1" icon={<Wallet className="size-3.5 text-muted-foreground" />} label="Income" value={formatSensitive(summary.income)} />
        )}
      </div>
    </div>
  )
}

export function GuidesChapter({ summary, formatSensitive, hideSensitive }: ChapterProps & { hideSensitive: boolean }) {
  const overCount = summary.categoryLimits.length - summary.categoryLimitsMet
  return (
    <div className="rounded-control inset-group p-3.5">
      <div className="mb-3 flex items-center justify-between gap-3 border-b border-border/60 pb-3">
        <p className="text-caption font-semibold text-foreground">
          {summary.categoryLimitsMet} of {summary.categoryLimits.length} within guide
        </p>
        <Badge tone={overCount === 0 ? 'success' : 'danger'}>{overCount === 0 ? 'All met' : `${overCount} over`}</Badge>
      </div>
      <div className="space-y-3">
        {summary.categoryLimits.map(limit => (
          <div key={limit.category}>
            <div className="flex items-center justify-between gap-2">
              <span className={`min-w-0 truncate rounded border px-1.5 py-0.5 text-caption font-semibold ${getCategoryBadgeClass(limit.category)}`}>
                {limit.category}
              </span>
              <span className={`shrink-0 text-caption font-semibold ${
                limit.exceeded ? 'text-red-600 dark:text-red-400' : limit.reached ? 'text-amber-700 dark:text-amber-300' : 'text-foreground'
              }`}>
                {limit.exceeded
                  ? <>{formatSensitive(Math.abs(limit.remaining))} over</>
                  : limit.reached ? 'Limit reached' : <>{formatSensitive(limit.remaining)} left</>}
              </span>
            </div>
            <Meter
              className="mt-1.5"
              percent={limit.percentUsed * 100}
              tone={limit.exceeded ? 'bg-red-500' : limit.reached ? 'bg-amber-500' : 'bg-primary'}
              valueHidden={hideSensitive}
              label={`${limit.category} limit used`}
            />
            <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
              <span>{formatSensitive(limit.spent)} spent</span>
              <span>{formatSensitive(limit.limit)} guide</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export type ComparisonStatus = 'loading' | 'ready' | 'failed'

/**
 * Always a chapter of its own, whatever last cycle turns out to hold: one that appeared only once
 * the figures arrived renumbered the chapters under the reader.
 */
export function CompareChapter({ summary, formatSensitive, hideSensitive, status, onRetry }: ChapterProps & {
  hideSensitive: boolean
  status: ComparisonStatus
  onRetry?: () => void
}) {
  const rateChange = savingsRatePointChange(summary.savingsRate, summary.previousSavingsRate)
  const compares = status === 'ready' && summary.previousHasActivity
  const { growthDelta, growthPreviousDelta } = summary
  return (
    <>
      {!compares && (
        <div role="status" className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-control inset-group px-3.5 py-3 text-caption text-muted-foreground">
          {status === 'loading' ? <><LoaderCircle className="size-3.5 animate-spin" aria-hidden /> Loading last cycle…</>
            : status === 'failed' ? <>
              <span className="min-w-0 flex-1">Last cycle could not be loaded, so there is nothing to compare with yet.</span>
              {onRetry && <Button variant="secondary" size="sm" onClick={onRetry}>Retry</Button>}
            </>
              : 'Nothing was recorded last cycle, so there is nothing to compare with.'}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {compares && summary.spendingDelta !== null && (
          <InsightCard
            title="Spending"
            value={summary.spendingDelta === 0 ? 'No change' : formatSensitive(Math.abs(summary.spendingDelta))}
            tone={changeTone(summary.spendingDelta, false)}
            trendUp={summary.spendingDelta === 0 ? undefined : summary.spendingDelta > 0}
            detail={summary.spendingDelta === 0
              ? 'Same as last cycle'
              : summary.spendingDelta < 0 ? 'Less than last cycle' : 'More than last cycle'}
          />
        )}
        {!hideSensitive && summary.savingsRate !== null && (
          <InsightCard
            title="Savings rate"
            value={formatRate(summary.savingsRate)}
            // With a previous rate the card reports a change, so its direction decides the colour: a
            // rate that fell from 40% to 20% is not good news for still clearing 10%. The threshold
            // is only the fallback when there is nothing to have moved from.
            tone={rateChange === null
              ? (summary.savingsRate >= 0.1 ? 'good' : 'warn')
              : changeTone(rateChange, true)}
            trendUp={rateChange === null || rateChange === 0 ? undefined : rateChange > 0}
            detail={<>
              {rateChange === null
                ? `${formatRate(summary.savingsRate)} of income saved this cycle`
                : rateChange === 0
                  ? `Same as last cycle (${formatRate(summary.savingsRate)})`
                  : `Was ${formatRate(summary.previousSavingsRate ?? 0)} last cycle`}
              {summary.stability.spent > 0 && <>. Spending includes {formatSensitive(summary.stability.spent)} from your Stability fund.</>}
            </>}
            tooltipHint="Savings rate = (Income − Spending) ÷ Income"
          />
        )}
        {compares && summary.biggestCategoryShift && (
          <InsightCard
            title="Biggest shift"
            value={summary.biggestCategoryShift.category}
            tone={changeTone(summary.biggestCategoryShift.delta, false)}
            trendUp={summary.biggestCategoryShift.delta > 0}
            detail={<>{formatSensitive(Math.abs(summary.biggestCategoryShift.delta))} {summary.biggestCategoryShift.delta < 0 ? 'less' : 'more'} spent</>}
          />
        )}
        {growthDelta !== null && summary.growthEnding !== null && (
          <InsightCard
            title="Growth fund"
            value={growthDelta === 0 ? 'No change' : <>{growthDelta < 0 ? '−' : '+'}{formatSensitive(Math.abs(growthDelta))}</>}
            tone={changeTone(growthDelta, true)}
            trendUp={growthDelta === 0 ? undefined : growthDelta > 0}
            // The value is how far the fund moved since the last cycle closed. The line under it
            // names the balance that left, and how far it moved the cycle before.
            detail={<>
              Ended at {formatSensitive(summary.growthEnding)}
              {compares && growthPreviousDelta !== null && growthPreviousDelta !== 0 && (
                <>. Last cycle it went {growthPreviousDelta < 0 ? 'down' : 'up'} {formatSensitive(Math.abs(growthPreviousDelta))}</>
              )}
            </>}
          />
        )}
      </div>
    </>
  )
}

const SOURCE_COLORS: Record<string, string> = {
  'Linked to bills': 'bg-primary',
  'Completed commitments': 'bg-purple-500',
  'From the Stability fund': 'bg-emerald-500',
}
const MOMENT = 'rounded-control inset-group p-3.5'
const MOMENT_LABEL = 'text-label font-medium text-muted-foreground'
const MOMENT_VALUE = 'mt-1 text-caption font-semibold text-foreground'

export function MomentsChapter({ summary, formatSensitive, hideSensitive }: ChapterProps & { hideSensitive: boolean }) {
  const sourcesTotal = summary.spendingSources.reduce((sum, source) => sum + source.amount, 0)
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {summary.largestTxn && (
        <div className={MOMENT}>
          <p className={MOMENT_LABEL}>Largest single expense</p>
          <p className={`${MOMENT_VALUE} truncate`} title={summary.largestTxn.description}>{summary.largestTxn.description}</p>
          <p className="mt-0.5 text-caption font-semibold text-foreground">{formatSensitive(Math.abs(summary.largestTxn.amount))}</p>
        </div>
      )}
      {summary.biggestDay && (
        <div className={MOMENT}>
          <p className={MOMENT_LABEL}>Highest spending day</p>
          <p className={MOMENT_VALUE}>{shortDate(summary.biggestDay.date)}</p>
          <p className="mt-0.5 text-caption font-semibold text-foreground">{formatSensitive(summary.biggestDay.total)}</p>
        </div>
      )}
      {summary.avgDailySpend !== null && (
        <div className={MOMENT}>
          <p className={MOMENT_LABEL}>Average daily spend</p>
          <p className={MOMENT_VALUE}>{formatSensitive(summary.avgDailySpend)} / day</p>
        </div>
      )}
      <div className={MOMENT}>
        <p className={MOMENT_LABEL}>No-spend days</p>
        <p className={MOMENT_VALUE}>{daysLabel(summary.noSpendDays)}</p>
      </div>
      <div className={MOMENT}>
        <p className={MOMENT_LABEL}>Expense entries</p>
        <p className="mt-1 text-display font-semibold tabular-nums text-foreground">{summary.transactionCount}</p>
      </div>
      {sourcesTotal > 0 && (
        <div className={MOMENT}>
          <p className={MOMENT_LABEL}>What the spending was for</p>
          <dl className="mt-2 space-y-1.5">
            {summary.spendingSources.map(source => (
              <div key={source.label} className="flex items-center justify-between gap-3 text-xs">
                <dt className="text-muted-foreground">{source.label}</dt>
                <dd className="font-semibold text-foreground">{formatSensitive(source.amount)}</dd>
              </div>
            ))}
          </dl>
          {!hideSensitive && <div aria-hidden className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
            {summary.spendingSources.map(source => (
              <div key={source.label} className={SOURCE_COLORS[source.label] ?? 'bg-foreground/40'} style={{ width: `${source.amount / sourcesTotal * 100}%` }} />
            ))}
          </div>}
        </div>
      )}
      {summary.spendingHalves.length > 0 && (
        <div className={`${MOMENT} sm:col-span-2`}>
          <p className={MOMENT_LABEL}>Spending by half</p>
          <dl className="mt-2 space-y-1.5">
            {summary.spendingHalves.map(half => (
              <div key={half.label} className="flex items-center justify-between gap-3 text-xs">
                <dt className="text-muted-foreground">
                  {half.label} · {shortDate(half.from)} to {shortDate(half.to)} ({daysLabel(half.days)})
                </dt>
                <dd className="shrink-0 font-semibold text-foreground">{formatSensitive(half.amount)}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  )
}

export function SpendingBreakdown({ summary, formatSensitive, hideSensitive }: ChapterProps & { hideSensitive: boolean }) {
  // Rounded down, so the shares never add up to more than the whole; a sliver still says it is one.
  const share = (amount: number) => {
    const percent = percentReached(amount, summary.categoriesTotal)
    return percent === 0 ? 'under 1%' : `${percent}%`
  }
  return (
    <dl className="divide-y divide-border/60 rounded-control inset-group px-3.5 sm:px-4">
      {summary.topCategories.map(category => (
        <div key={category.category} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(8rem,auto)]">
          <dt className="min-w-0">
            <span className={`inline-block max-w-full wrap-anywhere rounded border px-1.5 py-0.5 text-caption font-semibold ${getCategoryBadgeClass(category.category)}`}>
              {category.category}
            </span>
          </dt>
          <dd className="contents">
            <span className="text-right text-label tabular-nums sm:col-start-3 sm:row-start-1">
              <span className="font-semibold text-foreground">{formatSensitive(category.amount)}</span>
              {!hideSensitive && <span className="ml-2 text-caption text-muted-foreground">{share(category.amount)}</span>}
            </span>
            {!hideSensitive && (
              <span aria-hidden className="col-span-2 block h-1.5 overflow-hidden rounded-full bg-foreground/8 sm:col-span-1 sm:col-start-2 sm:row-start-1">
                <span className="block h-full rounded-full bg-foreground/40" style={{ width: `${category.amount / summary.topMax * 100}%` }} />
              </span>
            )}
          </dd>
        </div>
      ))}
      {summary.otherCategoriesCount > 0 && (
        <div className="flex items-center justify-between gap-3 py-2.5 text-label text-muted-foreground">
          <dt>{summary.otherCategoriesCount} smaller {summary.otherCategoriesCount === 1 ? 'category' : 'categories'}</dt>
          <dd className="shrink-0 tabular-nums">
            <span className="font-semibold text-foreground">{formatSensitive(summary.otherCategoriesTotal)}</span>
            {!hideSensitive && <span className="ml-2 text-caption">{share(summary.otherCategoriesTotal)}</span>}
          </dd>
        </div>
      )}
      <div className="flex items-center justify-between gap-3 py-2.5 text-label font-semibold text-foreground">
        <dt>Total spent</dt>
        <dd className="shrink-0 tabular-nums">{formatSensitive(summary.categoriesTotal)}</dd>
      </div>
    </dl>
  )
}
