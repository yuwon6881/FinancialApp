import type { ReactNode } from 'react'
import { financialCalendarDate } from '../../lib/financialDate'
import { getBillTimelineAmount, type BillTimelineModel } from '../../lib/billTimeline'
import { formatOccurrenceDate } from './formatters'
import { panelClass } from '../ui/panelStyles'

const labels = {
  Paid: 'Paid', PartiallyPaid: 'Part paid', Pending: 'Outstanding',
  Discarded: 'Skipped', SettledByLoanPayoff: 'Closed by loan settlement',
}

export function HistoricalBills({ model, day, money }: {
  model: BillTimelineModel
  day: string | null
  money: (amount: number) => ReactNode
}) {
  if (model.endTime >= financialCalendarDate().getTime()) return null
  const rows = model.timelineNodes.filter(node => !day || node.dueDate === day).flatMap(node => node.bills)
  return <>
    <section className={panelClass + ' p-4 sm:p-5'} aria-label="Historical bills">
      <h2 className="mb-1 text-subsection font-semibold">Bills in this cycle</h2>
      {rows.length === 0 && <p className="py-3 text-label text-muted-foreground">No bills recorded for these dates.</p>}
      <ul className="divide-y divide-border/50">
        {rows.map(row => {
          const fallback = row.reconstructed && !row.isDiscarded
          const amount = fallback ? row.paidAmount ?? row.amount : getBillTimelineAmount(row)
          return (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-label">
              <div className="min-w-0 break-words">
                <p className="font-medium">{row.name}</p>
                <p className="text-caption text-muted-foreground">
                  {formatOccurrenceDate(row.dueDate)} · {fallback ? 'Payment recorded · Original bill and settlement status unavailable' : labels[row.status]}
                  {row.paidDate && ' · Paid ' + formatOccurrenceDate(row.paidDate)}
                </p>
              </div>
              <span className="tabular-nums">{fallback && 'Recorded '}{amount == null ? 'Unavailable' : money(amount)}</span>
            </li>
          )
        })}
      </ul>
    </section>
    <h2 className="text-subsection font-semibold">Manage bill schedules</h2>
  </>
}
