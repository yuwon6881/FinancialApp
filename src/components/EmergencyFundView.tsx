import { useCallback, type ReactNode } from 'react'
import { cn } from '../lib/utils'
import { ArrowDownToLine, ListFilter } from 'lucide-react'
import type { StabilityIouWithdrawal, StabilityRecovery } from '../types'
import { formatSensitiveAmount } from './dashboard/formatters'
import { EmergencyFundWithdrawals } from './emergency-fund/EmergencyFundWithdrawals'
import { Badge } from './ui/Badge'
import { Button } from './ui/Button'
import { CycleSkeleton } from './ui/CycleSkeleton'
import { InfoHint } from './ui/InfoHint'
import { Meter } from './ui/Meter'
import { PageHeader } from './ui/PageHeader'
import { Panel } from './ui/Panel'
import { SectionHeader } from './ui/SectionHeader'
import {
  cycleMonthLabel,
  cyclePaymentPercent,
  cyclesLabel,
  overflowRedirectLabel,
} from '../lib/stabilityIouLabels'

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
 * Plan → Emergency fund: the fund against its target and the IOU for money taken out of it. One
 * amount owed, one fixed payment per cycle, and the withdrawals it is made of. Every figure comes
 * from the shared IOU plan, so this page, Today and the income form never disagree.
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

  if (isLoading || !recovery) return <CycleSkeleton variant="emergency-fund" />

  const target = recovery.target
  const balance = recovery.currentBalance
  const fundPercent = target > 0 ? Math.round(Math.min(1, Math.max(0, balance / target)) * 100) : null
  const toTarget = Math.max(0, target - balance)
  const sharePercent = Math.round(Math.max(0, stabilityAlloc) * 1000) / 10
  const owes = recovery.outstandingShortfall > 0
  const paymentPercent = cyclePaymentPercent(recovery.paymentThisCycle, recovery.putBackThisCycle)
  const ahead = Math.max(0, recovery.putBackThisCycle - recovery.paymentThisCycle)
  const clearMonth = cycleMonthLabel(recovery.estimatedClearCycleKey)
  const cleared = recovery.clearedAtTargetThisCycle ?? 0

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 pb-8">
      <PageHeader
        title={(
          <span className="flex items-center gap-1">
            Emergency fund
            <InfoHint
              label="this page"
              text="Your Stability fund against its target, and the money you've taken out and marked to put back."
            />
          </span>
        )}
      />

      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Panel as="section" aria-labelledby="emergency-fund-balance" className="space-y-3 lg:sticky lg:top-6 lg:col-start-2 lg:row-start-1">
          <SectionHeader titleId="emergency-fund-balance" title="Fund" />
          <Figure label="Balance" value={formatSensitive(balance)} />
          {target > 0 ? (
            <>
              <Meter
                percent={fundPercent ?? 0}
                tone={fundPercent === 100 ? 'bg-emerald-500' : 'bg-primary'}
                label={hideSensitive ? 'Emergency fund progress to target' : `${fundPercent}% of target`}
                valueHidden={hideSensitive}
              />
              <p className="text-sm text-muted-foreground">
                {toTarget > 0
                  ? <>{formatSensitive(toTarget)} to your {formatSensitive(target)} target.</>
                  : <>At its {formatSensitive(target)} target.</>}
              </p>
              <p className="text-sm text-muted-foreground">
                Once full, your {sharePercent}% share goes to {overflowRedirectLabel(overflowRedirect)}, and anything still owed is cleared.
              </p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">No target set, so the fund keeps its full share.</p>
          )}
          {onEditRules && (
            <div className="flex justify-end">
              <Button variant="tertiary" size="sm" type="button" onClick={onEditRules}>Edit target and share</Button>
            </div>
          )}
        </Panel>

        <div className="min-w-0 space-y-5 lg:col-start-1 lg:row-start-1">
          <Panel as="section" aria-labelledby="emergency-fund-iou" className="space-y-4">
            <SectionHeader
              titleId="emergency-fund-iou"
              title="Putting money back"
              meta={owes ? STATUS_BADGE[recovery.status] : null}
            />
            {owes ? (
              <>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                  <Figure label="Still owed" value={formatSensitive(recovery.outstandingShortfall)} />
                  <Figure
                    label="Per cycle"
                    value={formatSensitive(recovery.isDeferred ? recovery.paymentNextCycle : recovery.paymentThisCycle)}
                    hint={recovery.isDeferred ? `From ${cycleMonthLabel(recovery.cycleKey, 1)}` : undefined}
                  />
                  <Figure
                    className="col-span-2 sm:col-span-1"
                    label="Cycles left"
                    value={recovery.estimatedCyclesLeft > 0 ? cyclesLabel(recovery.estimatedCyclesLeft) : '—'}
                    hint={clearMonth ? `Clear by ${clearMonth} at this pace` : undefined}
                  />
                </div>

                {recovery.isDeferred ? (
                  <p className="text-sm text-muted-foreground">
                    The money left this cycle, so the first payment is next cycle.
                    {recovery.putBackThisCycle > 0 && <> {formatSensitive(recovery.putBackThisCycle)} already went back early.</>}
                  </p>
                ) : (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <span className="text-label text-muted-foreground">This cycle</span>
                      <span className="text-label font-semibold tabular-nums text-foreground">
                        {formatSensitive(Math.min(recovery.putBackThisCycle, recovery.paymentThisCycle))} of {formatSensitive(recovery.paymentThisCycle)} put back
                      </span>
                    </div>
                    {paymentPercent !== null && (
                      <Meter
                        percent={paymentPercent}
                        tone={recovery.status === 'covered' ? 'bg-emerald-500' : 'bg-amber-500'}
                        label={hideSensitive ? "This cycle's payment progress" : `${paymentPercent}% of this cycle's payment put back`}
                        valueHidden={hideSensitive}
                      />
                    )}
                    <p className="text-sm text-muted-foreground">
                      {recovery.status === 'covered'
                        ? ahead > 0
                          ? <>Covered, with {formatSensitive(ahead)} extra that shortens the plan.</>
                          : <>Covered for this cycle.</>
                        : <>{formatSensitive(recovery.dueThisCycle)} still due this cycle. A missed payment isn't added to the next one.</>}
                    </p>
                  </div>
                )}

                <p className="rounded-control bg-surface-2 px-3 py-2.5 text-sm text-muted-foreground">
                  Everything going into your emergency fund counts, including your {sharePercent}% salary share.
                </p>

                {(onPutBack || onViewMovements) && (
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {onViewMovements && recovery.recoveryFromDate && (
                      <Button variant="secondary" size="md" type="button" onClick={() => onViewMovements(recovery.recoveryFromDate!)}>
                        <ListFilter className="size-4" aria-hidden />
                        View movements
                      </Button>
                    )}
                    {onPutBack && (
                      <Button
                        variant="primary"
                        size="md"
                        type="button"
                        onClick={() => onPutBack(recovery.dueThisCycle > 0 ? recovery.dueThisCycle : recovery.outstandingShortfall)}
                      >
                        <ArrowDownToLine className="size-4" aria-hidden />
                        Put back now
                      </Button>
                    )}
                  </div>
                )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                {cleared > 0
                  ? <>Nothing owed. The fund reached its target this cycle, so the {formatSensitive(cleared)} left to put back was cleared.</>
                  : <>Nothing owed. When you take money out and choose &ldquo;I&rsquo;ll put this back&rdquo;, it shows up here with a payment per cycle.</>}
              </p>
            )}
          </Panel>

          <EmergencyFundWithdrawals
            withdrawals={recovery.withdrawals}
            cycleKey={recovery.cycleKey}
            hideSensitive={hideSensitive}
            formatSensitive={formatSensitive}
            onOpenTransaction={onOpenTransaction}
          />
        </div>

      </div>
    </div>
  )
}

function Figure({ label, value, hint, className }: { label: string; value: ReactNode; hint?: string; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <p className="text-label text-muted-foreground">{label}</p>
      <p className="mt-1 truncate text-section tabular-nums text-foreground">{value}</p>
      {hint && <p className="mt-0.5 text-caption text-muted-foreground">{hint}</p>}
    </div>
  )
}
