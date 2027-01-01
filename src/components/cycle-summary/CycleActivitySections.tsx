import type { ReactNode } from 'react'
import { FastForward, Landmark, LoaderCircle, Receipt } from 'lucide-react'
import { CommitmentIcon, RewardIcon } from '../semanticIcons'
import type { LoanLoadStatus } from '../../app/financialData/useLoanData'
import type { CycleSummary } from '../../lib/cycleSummary'
import { awaitsLoans, showsBills, showsStability } from '../../lib/cycleSummaryActivity'
import { percentReached } from '../../lib/stabilityIouLabels'
import { Button } from '../ui/Button'
import { Meter } from '../ui/Meter'
import { cn } from '../../lib/utils'
import { FigureRow } from './CycleSummaryCards'

interface CycleActivityProps {
  summary: CycleSummary
  formatSensitive: (value: number) => ReactNode
  hideSensitive: boolean
  loanStatus: LoanLoadStatus
  onRetryLoans?: () => void
}

/** Everything the cycle did besides everyday spending: the reserve, bills, loans, commitments and rewards. */
export function CycleActivityChapter({ summary, formatSensitive, hideSensitive, loanStatus, onRetryLoans }: CycleActivityProps) {
  const stability = showsStability(summary)
  const bills = showsBills(summary)
  // The two share a row, so one on its own takes all of it rather than leaving a blank half.
  const aloneClass = stability && bills ? undefined : 'sm:col-span-2'
  return (
    <div className="grid items-start gap-4 sm:grid-cols-2">
      {stability && <StabilityFundSection className={aloneClass} summary={summary} formatSensitive={formatSensitive} hideSensitive={hideSensitive} />}
      {bills && <BillsSection className={aloneClass} summary={summary} formatSensitive={formatSensitive} />}
      {awaitsLoans(summary, loanStatus) && (
        <Section title="Loan progress" className="sm:col-span-2">
          <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-control inset-group px-3.5 py-3 text-caption text-muted-foreground">
            {loanStatus === 'error' ? <>
              <span className="min-w-0 flex-1">Your loans could not be loaded, so payments toward them are not shown.</span>
              {onRetryLoans && <Button variant="secondary" size="sm" onClick={onRetryLoans}>Retry</Button>}
            </> : <><LoaderCircle className="size-3.5 animate-spin" aria-hidden /> Loading loans…</>}
          </div>
        </Section>
      )}
      <LoanAndRewardSections summary={summary} formatSensitive={formatSensitive} />
      {(summary.completedCommitments.length > 0 || summary.commitmentInterest > 0) && (
        <CommitmentsSection summary={summary} formatSensitive={formatSensitive} />
      )}
    </div>
  )
}

function CommitmentsSection({ summary, formatSensitive }: Pick<CycleActivityProps, 'summary' | 'formatSensitive'>) {
  const { completedCommitments: completed } = summary
  return (
    <Section title="Commitments" className="sm:col-span-2">
      <div className="space-y-3 rounded-control inset-group p-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <CommitmentIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <span className="text-caption font-semibold text-foreground">
              {completed.length === 0 ? 'Interest earned' : `${completed.length} ${completed.length === 1 ? 'commitment' : 'commitments'} completed`}
            </span>
          </div>
          <span className="shrink-0 text-xs font-semibold text-foreground">
            {formatSensitive(completed.length === 0 ? summary.commitmentInterest : summary.completedCommitmentsTotal)}
          </span>
        </div>
        {completed.length > 0 && (
          <dl className="space-y-1.5">
            {completed.map(item => <FigureRow key={item.id} label={item.name} value={formatSensitive(item.amount)} />)}
            {summary.commitmentInterest > 0 && (
              <FigureRow label="Interest earned on commitments" value={<>+{formatSensitive(summary.commitmentInterest)}</>} />
            )}
          </dl>
        )}
      </div>
    </Section>
  )
}

function BillsSection({ summary, formatSensitive, className }: Pick<CycleActivityProps, 'summary' | 'formatSensitive'> & { className?: string }) {
  return (
    <Section title="Bills" className={className}>
      <div className="rounded-control inset-group p-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Receipt className="size-3.5 shrink-0 text-amber-500" />
              <span className="text-caption font-semibold text-foreground">
                {summary.outstandingCount === 0
                  ? 'No bills left open'
                  : `${summary.outstandingCount} ${summary.outstandingCount === 1 ? 'bill' : 'bills'} still open`}
              </span>
            </div>
            <p className="mt-0.5 text-caption text-muted-foreground">
              {summary.outstandingCount === 0
                ? `${summary.clearedBillsCount} cleared${summary.discardedCount > 0 ? ` · ${summary.discardedCount} skipped` : ''}${summary.pausedCount > 0 ? ` · ${summary.pausedCount} paused` : ''}`
                : summary.outstandingTotal == null
                  ? 'Amounts still to be set'
                  : <>{formatSensitive(summary.outstandingTotal)} {summary.unknownOutstandingCount > 0 ? 'known remaining' : 'left to pay'}</>}
            </p>
            {/* The pills describe the bill counts above, so they sit with them rather than in a
                separate ruled row where a single pill dangled under a full-width border. */}
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs empty:hidden">
              {summary.paidBillsCount > 0 && <StatusPill tone="emerald">{summary.paidBillsCount} Paid</StatusPill>}
              {summary.partPaidCount > 0 && <StatusPill tone="blue">{summary.partPaidCount} Part paid</StatusPill>}
              {summary.outstandingCount - summary.partPaidCount > 0 && <StatusPill tone="amber">{summary.outstandingCount - summary.partPaidCount} Pending</StatusPill>}
              {summary.paidOffBillsCount > 0 && <StatusPill tone="emerald">{summary.paidOffBillsCount} Paid off</StatusPill>}
              {summary.discardedCount > 0 && <StatusPill tone="muted">{summary.discardedCount} Skipped</StatusPill>}
              {summary.pausedCount > 0 && <StatusPill tone="muted">{summary.pausedCount} Paused</StatusPill>}
              {summary.unknownBillsCount > 0 && <StatusPill tone="muted">{summary.unknownBillsCount} Status unknown</StatusPill>}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <span className="block text-xs font-semibold text-foreground">{formatSensitive(summary.paidTotal)}</span>
            <span className="block text-label font-medium text-muted-foreground">Paid toward these bills</span>
          </div>
        </div>
      </div>
    </Section>
  )
}

function LoanAndRewardSections({ summary, formatSensitive }: Pick<CycleActivityProps, 'summary' | 'formatSensitive'>) {
  const loans = summary.loanActivity
  const rewards = summary.purchasedThisCycle
  const shareRow = loans.length > 0 && loans.length <= 2 && rewards.length > 0 && rewards.length <= 2
  const detailSectionClass = shareRow ? undefined : 'sm:col-span-2'

  return (
    <>
      {summary.loanActivity.length > 0 && (
        <Section title="Loan progress" className={detailSectionClass}>
          <div className="space-y-3 rounded-control inset-group p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Landmark className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="text-caption font-semibold text-foreground">Paid toward loans</span>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {summary.loanPaymentCount} ledger {summary.loanPaymentCount === 1 ? 'payment' : 'payments'} across {summary.loanActivity.length} {summary.loanActivity.length === 1 ? 'loan' : 'loans'}
                  {summary.loanPaymentsAreAlsoBills && ', also counted in Bills'}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <span className="block text-xs font-semibold text-foreground">{formatSensitive(summary.loanPaymentTotal)}</span>
                <span className="block text-label font-medium text-muted-foreground">Total paid</span>
              </div>
            </div>

            {(summary.loanPaidAheadCount > 0 || summary.loansPaidOffCount > 0) && (
              <div className="flex flex-wrap gap-1.5 border-t border-border/40 pt-2">
                {summary.loanPaidAheadCount > 0 && (
                  <StatusPill tone="blue">
                    <FastForward className="size-3" aria-hidden />
                    {summary.loanPaidAheadCount} paid ahead ({formatSensitive(summary.loanPaidAheadTotal)})
                  </StatusPill>
                )}
                {summary.loansPaidOffCount > 0 && (
                  <StatusPill tone="emerald">{summary.loansPaidOffCount} paid off</StatusPill>
                )}
              </div>
            )}

            <div className={cn('grid gap-1.5', !shareRow && loans.length > 1 && 'sm:grid-cols-2')}>
              {loans.map(loan => (
                <div key={loan.id} className="flex items-center justify-between gap-3 rounded-lg border border-border/40 bg-background/50 px-3 py-2">
                  <div className="min-w-0">
                    <p className="wrap-anywhere text-caption font-semibold text-foreground">{loan.name}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {loan.paymentCount} {loan.paymentCount === 1 ? 'payment' : 'payments'}
                      {loan.paidAheadCount > 0 ? ` · ${loan.paidAheadCount} ahead of schedule` : ''}
                      {loan.paidOffThisCycle ? ' · Paid off' : ''}
                    </p>
                  </div>
                  <span className="shrink-0 text-caption font-semibold text-foreground">{formatSensitive(loan.total)}</span>
                </div>
              ))}
            </div>
          </div>
        </Section>
      )}

      {summary.purchasedThisCycle.length > 0 && (
        <Section title="Claimed rewards" className={detailSectionClass}>
          <div className="rounded-control inset-group p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <RewardIcon className="size-3.5 shrink-0 text-pink-500" aria-hidden />
                  <span className="text-caption font-semibold text-foreground">
                    {summary.purchasedThisCycle.length} {summary.purchasedThisCycle.length === 1 ? 'reward claimed' : 'rewards claimed'}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">Rewards claimed during this cycle</p>
              </div>
              <div className="text-right shrink-0">
                <span className="text-xs font-semibold text-foreground block">{formatSensitive(summary.purchasedTotal)}</span>
                <span className="text-label font-medium text-muted-foreground block">Total value</span>
              </div>
            </div>
            <div className={cn('grid gap-1.5', !shareRow && rewards.length > 1 && 'sm:grid-cols-2')}>
              {rewards.map(item => (
                <div key={item.id} className="flex items-center justify-between gap-3 rounded-lg border border-border/40 bg-background/50 px-3 py-2 text-xs">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-foreground wrap-anywhere">{item.name}</span>
                    {item.priority && <span className={`shrink-0 rounded px-1.5 py-0.5 text-label font-medium ${priorityClass(item.priority)}`}>{item.priority}</span>}
                  </div>
                  <span className="shrink-0 font-semibold text-foreground">{formatSensitive(item.price)}</span>
                </div>
              ))}
            </div>
          </div>
        </Section>
      )}
    </>
  )
}

/** How full the fund is, then what left it this cycle, what went back and what is still owed to it. */
function StabilityFundSection({ summary, formatSensitive, hideSensitive, className }: Omit<CycleActivityProps, 'loanStatus' | 'onRetryLoans'> & { className?: string }) {
  const { stability, stabilityBalance, stabilityTarget } = summary
  const percent = percentReached(summary.stabilityTargetReached ? stabilityTarget : stabilityBalance, stabilityTarget)
  return (
    <Section title="Stability fund" className={className}>
      <div className="rounded-control inset-group p-3.5">
        {stabilityTarget > 0 ? <>
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-foreground">Funded</span>
            {!hideSensitive && <span className="font-semibold text-foreground">{percent}%</span>}
          </div>
          {!hideSensitive && <Meter className="mt-2" percent={percent} tone="bg-emerald-500" label="Stability fund funded against its target" />}
          {/* The percentage on its own never said how much money that was, nor how much of the
              target is still to go -- the two figures the fund is actually about. */}
          <div className="mt-2 flex items-center justify-between gap-2 flex-wrap text-caption text-muted-foreground">
            <span className="min-w-0">{formatSensitive(stabilityBalance)} of {formatSensitive(stabilityTarget)}</span>
            <span className="shrink-0 font-semibold">
              {summary.stabilityTargetReached
                ? 'Target reached'
                : <>{formatSensitive(stabilityTarget - stabilityBalance)} to go</>}
            </span>
          </div>
        </> : (
          <div className="flex items-center justify-between gap-3 text-caption">
            <span className="text-muted-foreground">Balance at cycle close</span>
            <span className="font-semibold tabular-nums text-foreground">{formatSensitive(stabilityBalance)}</span>
          </div>
        )}
        {stability.hasDetail && (
          <dl className="mt-3 space-y-1.5 border-t border-border/60 pt-3">
            {stability.spent > 0 && <FigureRow label="Spent from the fund" value={<>−{formatSensitive(stability.spent)}</>} />}
            {stability.movedOut > 0 && <FigureRow label="Moved to other buckets" value={<>−{formatSensitive(stability.movedOut)}</>} />}
            {stability.putBack > 0 && <FigureRow label="Put back this cycle" value={<>+{formatSensitive(stability.putBack)}</>} />}
            {stability.owed > 0 && (
              <FigureRow label="Still to put back" value={formatSensitive(stability.owed)} className="font-semibold text-amber-700 dark:text-amber-300" />
            )}
            {stability.owed > 0 && stability.nextPayment > 0 && (
              <FigureRow label={stability.isDeferred ? 'First payment, next cycle' : 'Next cycle’s payment'} value={formatSensitive(stability.nextPayment)} />
            )}
          </dl>
        )}
        {stability.clearedAtTarget > 0 && (
          <p className="mt-2 text-caption text-muted-foreground">
            The fund reached its target, which cleared the {formatSensitive(stability.clearedAtTarget)} you still had to put back.
          </p>
        )}
      </div>
    </Section>
  )
}

function Section({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
  return <section className={className}><h3 className="mb-3 text-label font-medium text-muted-foreground">{title}</h3>{children}</section>
}

function StatusPill({ tone, children }: { tone: 'emerald' | 'amber' | 'blue' | 'muted'; children: ReactNode }) {
  const classes = tone === 'emerald'
    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
    : tone === 'amber'
      ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
      : tone === 'blue'
        ? 'bg-primary/10 text-accent-ink'
        : 'bg-muted text-muted-foreground'
  const dot = tone === 'emerald'
    ? 'bg-emerald-500'
    : tone === 'amber'
      ? 'bg-amber-500'
      : tone === 'blue'
        ? 'bg-primary'
        : 'bg-muted-foreground'
  return <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold text-xs ${classes}`}><span className={`w-1.5 h-1.5 rounded-full ${dot}`} />{children}</span>
}

function priorityClass(priority: string) {
  return priority.toLowerCase() === 'high'
    ? 'bg-pink-500/10 text-pink-500'
    : priority.toLowerCase() === 'medium'
      ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
      : 'bg-muted text-muted-foreground'
}
