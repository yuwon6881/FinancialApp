import { CalendarClock, ChevronRight } from 'lucide-react'
import type { ActiveRecurringPayment } from '../../types'
import { describeBillProgress, summarizeBillCycle } from '../../lib/billCycleSummary'
import { InteractiveCard } from '../ui/InteractiveCard'

/** The cycle's bills in one line. The bills themselves are one tap away, on their own page. */
export function CycleBillsLine({ bills, onOpen }: { bills: readonly ActiveRecurringPayment[]; onOpen: () => void }) {
  const summary = summarizeBillCycle(bills)
  return (
    <InteractiveCard
      id="report-section-subscriptions"
      onClick={onOpen}
      className="group flex min-h-14 items-center gap-3 px-5 py-2.5 sm:px-6"
    >
      <CalendarClock className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="shrink-0 text-body font-medium text-foreground">Bills</span>{' '}
      <span className="min-w-0 flex-1 text-right text-label tabular-nums text-muted-foreground">
        {describeBillProgress(summary)}
        {summary.unknownCount > 0 && <span className="block text-caption">Some payment statuses are unknown</span>}
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
    </InteractiveCard>
  )
}
