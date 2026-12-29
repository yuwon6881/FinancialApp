import React from 'react'
import { ChartPie, ChevronRight } from 'lucide-react'
import type { RecurringPayment } from '../../types'
import type { BillTimelineModel } from '../../lib/billTimeline'
import { describeBillProgress, summarizeBillCycle } from '../../lib/billCycleSummary'
import { describeBillDue, getBillCycleState } from '../../lib/billGroups'
import { useFinancialToday } from '../../lib/useFinancialToday'
import { cn } from '../../lib/utils'
import { AmountText } from '../ui/AmountText'
import { Button } from '../ui/Button'
import { Meter } from '../ui/Meter'
import { panelClass } from '../ui/panelStyles'
import { BillDayStrip } from './BillDayStrip'
import { billDueTone, formatBillDate } from './formatters'

interface BillCycleCardProps {
  model: BillTimelineModel
  payments: RecurringPayment[]
  currency: string
  isMasked: boolean
  selectedDay: string | null
  onSelectDay: (day: string | null) => void
  onOpenBill: (paymentId: string) => void
  onOpenAverages: () => void
}

/**
 * The page's answer: what is left to pay this cycle, how far along it is, and which bill is next.
 * The days of the cycle sit under it, so a due date is one tap from the bills that fall on it.
 */
export function BillCycleCard({
  model, payments, currency, isMasked, selectedDay, onSelectDay, onOpenBill, onOpenAverages,
}: BillCycleCardProps) {
  const summary = React.useMemo(() => summarizeBillCycle(model.processedPayments, payments), [model.processedPayments, payments])
  const nextPayment = summary.next ? payments.find(payment => payment.id === summary.next!.recurringPaymentId) : undefined
  const today = useFinancialToday()
  const nextState = nextPayment ? getBillCycleState(nextPayment, model.processedPayments, today) : null
  const notes = [
    summary.leftToPay == null && 'One or more amounts are not known yet',
    summary.leftToPay != null && summary.includesEstimates && 'Includes estimates',
    summary.unknownCount > 0 && 'Some payment statuses are unknown',
  ].filter(Boolean)

  return (
    <section aria-label="Bills this cycle" className={cn(panelClass, '@container p-4 sm:p-5')}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-label font-medium text-muted-foreground">{summary.billCount > 0 ? 'Left to pay' : 'This cycle'}</h2>
        <Button variant="tertiary" size="sm" aria-haspopup="dialog" onClick={onOpenAverages} className="-my-2.5 -mr-2 gap-1.5 text-accent-ink">
          <ChartPie className="size-3.5" aria-hidden="true" />
          Averages
        </Button>
      </div>

      {summary.billCount === 0 ? (
        <p className="mt-1 text-subsection text-foreground">No bills due</p>
      ) : (
        <div className="grid items-end gap-x-8 gap-y-3 @2xl:grid-cols-2">
          <div className="min-w-0">
            <p data-figure="left-to-pay" className="mt-0.5 text-display text-foreground">
              {summary.leftToPay == null
                ? 'Unavailable'
                : <AmountText value={summary.leftToPay} currency={currency} isMasked={isMasked} animate />}
            </p>
            <Meter
              size="sm"
              tone="bg-emerald-500"
              percent={(summary.paidCount / summary.billCount) * 100}
              label={`${summary.paidCount} of ${summary.billCount} bills paid`}
              className="mt-2.5"
            />
            <p className="mt-1.5 text-caption text-muted-foreground">{[describeBillProgress(summary), ...notes].join(' · ')}</p>
          </div>

          {nextPayment && nextState && (
            <Button
              variant="tertiary"
              aria-haspopup="dialog"
              onClick={() => onOpenBill(nextPayment.id)}
              className="w-full min-w-0 justify-start gap-2 rounded-control inset-group px-3 font-normal"
            >
              <span className="shrink-0 text-muted-foreground">Next</span>
              <span className="min-w-0 truncate font-medium text-foreground">{nextPayment.name}</span>
              <span className={cn('ml-auto shrink-0 text-caption', billDueTone(nextState))}>{describeBillDue(nextState, formatBillDate)}</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground/70" aria-hidden="true" />
            </Button>
          )}
        </div>
      )}

      {model.timelineNodes.length > 0 && <BillDayStrip model={model} selectedDay={selectedDay} onSelectDay={onSelectDay} />}
    </section>
  )
}
