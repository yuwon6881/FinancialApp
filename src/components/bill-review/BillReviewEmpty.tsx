import type { ReactNode } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { describeDueDistance, isVariableBill, upcomingBills } from '../../lib/billReview'
import { formatDateForApi } from '../../lib/cycle'
import { useFinancialToday } from '../../lib/useFinancialToday'
import type { RecurringPayment } from '../../types'
import { CategoryIcon } from '../ui/CategoryIcon'
import { Button } from '../ui/Button'
import { ListRow } from '../ui/ListRow'
import { formatBillDate, formatSensitiveAmount } from '../recurring/formatters'

interface BillReviewEmptyProps {
  bills: RecurringPayment[]
  currency: string
  hideSensitive: boolean
  onClose: () => void
  onViewBills: () => void
  onAddBill: () => void
  /** Shown above what is coming up. */
  children?: ReactNode
}

/** Nothing is waiting: say so, then show what will be waiting next. */
export function BillReviewEmpty({ bills, currency, hideSensitive, onClose, onViewBills, onAddBill, children }: BillReviewEmptyProps) {
  const today = formatDateForApi(useFinancialToday())
  const upcoming = upcomingBills(bills, today)
  const hasBills = bills.length > 0

  return (
    <>
      <div className="flex flex-col items-center px-4 py-4 text-center">
        <span aria-hidden="true" className="grid size-12 place-items-center rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="size-6" />
        </span>
        <h3 className="mt-3 text-subsection text-foreground">{hasBills ? 'All caught up' : 'No bills yet'}</h3>
        <p className="mt-1 max-w-xs text-body text-muted-foreground">
          {hasBills
            ? 'No bill is waiting to be confirmed.'
            : 'Add a bill and it will wait here on the day it is due, so you can confirm what was paid.'}
        </p>
      </div>

      {children}

      {upcoming.length > 0 && (
        <section aria-labelledby="bill-review-upcoming">
          <h3 id="bill-review-upcoming" className="mb-2 text-label text-muted-foreground">Coming up</h3>
          <ul className="divide-y divide-foreground/10 rounded-control inset-group px-3">
            {upcoming.map(bill => (
              <li key={bill.id}>
                <ListRow
                  leading={<CategoryIcon category={bill.category} size="sm" />}
                  title={bill.name}
                  subtitle={`${describeDueDistance(bill.nextDueDate!, today)} · ${formatBillDate(bill.nextDueDate!)}`}
                  trailing={formatSensitiveAmount(Math.abs(bill.nextScheduledAmount ?? bill.amount), hideSensitive, currency)}
                  trailingSubtitle={isVariableBill(bill) ? 'Estimate' : undefined}
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex items-center justify-end gap-2 border-t border-border/60 pt-4 max-sm:[&>*]:flex-1">
        <Button variant="secondary" onClick={onClose}>Close</Button>
        {hasBills
          ? <Button variant="primary" onClick={onViewBills}>View all bills</Button>
          : <Button variant="primary" onClick={onAddBill}>Add a bill</Button>}
      </div>
    </>
  )
}
