import { useCallback, useMemo, type ReactNode } from 'react'
import { ArrowDownToLine, CheckCircle2 } from 'lucide-react'
import type { StabilityIouWithdrawal, StabilityRecovery } from '../types'
import { formatSensitiveAmount } from './dashboard/formatters'
import { EmergencyFundBalancePanel } from './emergency-fund/EmergencyFundBalancePanel'
import { EmergencyFundSchedule } from './emergency-fund/EmergencyFundSchedule'
import { EmergencyFundWithdrawals } from './emergency-fund/EmergencyFundWithdrawals'
import { Badge } from './ui/Badge'
import { Button } from './ui/Button'
import { CycleSkeleton } from './ui/CycleSkeleton'
import { InfoHint } from './ui/InfoHint'
import { Meter } from './ui/Meter'
import { PageHeader } from './ui/PageHeader'
import { Panel } from './ui/Panel'
import { SectionHeader } from './ui/SectionHeader'
import { cycleMonthLabel, cyclePaymentPercent, cyclesLabel } from '../lib/stabilityIouLabels'
import { buildStabilitySchedule, targetClearsAfter } from '../lib/stabilitySchedule'

interface EmergencyFundViewProps {
  recovery: StabilityRecovery | undefined
  /** The fund's share of income, as a fraction of 1. */
  stabilityAlloc: number
  overflowRedirect: string | null | undefined
  currency: string
  hideSensitive: boolean
  isLoading: boolean
  /** Opens the transfer form preset to put money into the fund. */
  onPutBack?: (amount: number) => void
  onOpenTransaction?: (withdrawal: StabilityIouWithdrawal) => void
  onViewMovements?: (fromDate: string) => void
  onEditRules?: () => void
}

const STATUS_BADGE = {
  deferred: <Badge tone="neutral">Starts next cycle</Badge>,
  covered: <Badge tone="success">This cycle covered</Badge>,
  due: <Badge tone="warning">Payment due</Badge>,
  clear: null,
} as const

/**
 * Plan → Stability fund: what is owed back, what this cycle asks for, how the rest runs down, and
 * the fund it is refilling. Every figure comes from the shared IOU plan, so this page, Today and
 * the income form never disagree.
 */
export function EmergencyFundView({
  recovery,
  stabilityAlloc,
  overflowRedirect,
  currency,
  hideSensitive,
  isLoading,
  onPutBack,
  onOpenTransaction,
  onViewMovements,
  onEditRules,
}: EmergencyFundViewProps) {
  const formatSensitive = useCallback(
    (value: number): ReactNode => formatSensitiveAmount(value, hideSensitive, currency),
    [hideSensitive, currency],
  )

  const schedule = useMemo(() => recovery ? buildStabilitySchedule(recovery) : null, [recovery])

  if (isLoading) return <CycleSkeleton variant="emergency-fund" />
  if (!recovery || !schedule) {
    return (
      <div className="mx-auto w-full max-w-5xl space-y-5 pb-8">
        <PageHeader title="Stability fund" />
        <p className="py-12 text-center text-body text-muted-foreground">Stability fund details unavailable.</p>
      </div>
    )
  }

  const sharePercent = Math.round(Math.max(0, stabilityAlloc) * 1000) / 10
  const owes = recovery.outstandingShortfall > 0
  const clearMonth = cycleMonthLabel(recovery.estimatedClearCycleKey)
  const cleared = recovery.clearedAtTargetThisCycle ?? 0
  const fullAfter = targetClearsAfter(recovery)
  // Never more than fills the fund: reaching the target clears whatever is left.
  const putBackAmount = Math.min(
    recovery.dueThisCycle > 0 ? recovery.dueThisCycle : recovery.outstandingShortfall,
    fullAfter ?? Number.POSITIVE_INFINITY,
  )

  const fundPanel = (
    <EmergencyFundBalancePanel
      className="min-w-0 @4xl:sticky @4xl:top-6 @4xl:col-start-2 @4xl:row-start-1"
      recovery={recovery}
      sharePercent={sharePercent}
      overflowRedirect={overflowRedirect}
      hideSensitive={hideSensitive}
      formatSensitive={formatSensitive}
      onEditRules={onEditRules}
    />
  )

  return (
    <div className="@container space-y-5 pb-8">
      <PageHeader
        title={(
          <span className="flex items-center gap-1">
            Stability fund
            <InfoHint
              label="this page"
              text="Your Stability fund against its target, and the money you've taken out and marked to put back."
            />
          </span>
        )}
      />

      {/* Stacked, the page leads with whichever has something to say: the money owed, or the fund. */}
      <div className="grid min-w-0 items-start gap-5 @4xl:grid-cols-[minmax(0,1fr)_20rem]">
        {!owes && fundPanel}
        <div className="min-w-0 space-y-5 @4xl:col-start-1 @4xl:row-start-1">
          <Panel as="section" aria-labelledby="emergency-fund-iou" className="@container">
            <SectionHeader
              titleId="emergency-fund-iou"
              title="Putting money back"
              meta={owes ? STATUS_BADGE[recovery.status] : null}
            />
            {owes ? (
              <div className="mt-4 grid items-start gap-x-8 gap-y-6 @2xl:grid-cols-2">
                <div className="min-w-0 space-y-4">
                  <div>
                    <p className="text-label text-muted-foreground">Still owed</p>
                    <p className="mt-0.5 text-title tabular-nums text-foreground">{formatSensitive(recovery.outstandingShortfall)}</p>
                    <p className="text-label text-muted-foreground">
                      {formatSensitive(recovery.repaidTotal)} of {formatSensitive(recovery.markedTotal)} back
                    </p>
                    {clearMonth && recovery.estimatedCyclesLeft > 0 && (
                      <p className="text-label text-muted-foreground">Clear by {clearMonth}, {cyclesLabel(recovery.estimatedCyclesLeft)} at this pace</p>
                    )}
                  </div>

                  <ThisCycle recovery={recovery} hideSensitive={hideSensitive} formatSensitive={formatSensitive} />

                  {onPutBack && (
                    <div className="flex justify-end">
                      <Button
                        variant="primary"
                        size="md"
                        type="button"
                        onClick={() => onPutBack(hideSensitive ? 0 : putBackAmount)}
                      >
                        <ArrowDownToLine className="size-4" aria-hidden />
                        Put back now
                      </Button>
                    </div>
                  )}
                  <p className="text-label text-muted-foreground">
                    Everything going into your Stability fund counts, including your {sharePercent}% salary share.
                    {fullAfter !== null && <> The fund is full after {formatSensitive(fullAfter)} more, which clears the rest.</>}
                  </p>
                </div>

                <EmergencyFundSchedule cycles={schedule.cycles} cycleKey={recovery.cycleKey} owed={recovery.outstandingShortfall} endsAtTarget={fullAfter !== null} formatSensitive={formatSensitive} />
              </div>
            ) : (
              <p className="mt-3 flex items-start gap-2 text-body text-muted-foreground">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                <span>
                  {cleared > 0
                    ? <>Nothing owed. The fund reached its target this cycle, so the {formatSensitive(cleared)} left to put back was cleared.</>
                    : <>Nothing owed. When you take money out and choose &ldquo;I&rsquo;ll put this back&rdquo;, it shows up here with a payment per cycle.</>}
                </span>
              </p>
            )}
          </Panel>

          <EmergencyFundWithdrawals
            withdrawals={recovery.withdrawals}
            clearsIn={schedule.clearsIn}
            hideSensitive={hideSensitive}
            formatSensitive={formatSensitive}
            onOpenTransaction={onOpenTransaction}
            onViewMovements={onViewMovements && recovery.recoveryFromDate ? () => onViewMovements(recovery.recoveryFromDate!) : undefined}
          />
        </div>
        {owes && fundPanel}
      </div>
    </div>
  )
}

/** What this cycle asks for and how much of it is in. */
function ThisCycle({ recovery, hideSensitive, formatSensitive }: {
  recovery: StabilityRecovery
  hideSensitive: boolean
  formatSensitive: (value: number) => ReactNode
}) {
  if (recovery.isDeferred) {
    return (
      <div className="rounded-control inset-group p-4">
        <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-label">
          <span className="text-muted-foreground">First payment, {cycleMonthLabel(recovery.cycleKey, 1)}</span>
          <span className="font-semibold tabular-nums text-foreground">{formatSensitive(recovery.paymentNextCycle)}</span>
        </p>
        <p className="mt-1 text-label text-muted-foreground">
          The money left this cycle, so the first payment is next cycle.
          {recovery.putBackThisCycle > 0 && <> {formatSensitive(recovery.putBackThisCycle)} already went back early.</>}
        </p>
      </div>
    )
  }
  const percent = cyclePaymentPercent(recovery.paymentThisCycle, recovery.putBackThisCycle)
  const ahead = Math.max(0, recovery.putBackThisCycle - recovery.paymentThisCycle)
  const covered = recovery.status === 'covered'
  return (
    <div className="space-y-2 rounded-control inset-group p-4">
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-label">
        <span className="text-muted-foreground">This cycle</span>
        <span className="font-semibold tabular-nums text-foreground">
          {formatSensitive(Math.min(recovery.putBackThisCycle, recovery.paymentThisCycle))} of {formatSensitive(recovery.paymentThisCycle)} put back
        </span>
      </p>
      {percent !== null && (
        <Meter
          percent={percent}
          tone="bg-emerald-500"
          label={hideSensitive ? "This cycle's payment progress" : `${percent}% of this cycle's payment put back`}
          valueHidden={hideSensitive}
        />
      )}
      <p className="text-label text-muted-foreground">
        {covered
          ? ahead > 0
            ? <>Covered, with {formatSensitive(ahead)} extra that shortens the plan.</>
            : <>Covered for this cycle.</>
          : <>{formatSensitive(recovery.dueThisCycle)} still due this cycle. A missed payment isn&rsquo;t added to the next one.</>}
      </p>
    </div>
  )
}
