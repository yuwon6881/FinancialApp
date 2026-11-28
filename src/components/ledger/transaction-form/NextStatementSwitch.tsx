import { CalendarClock } from 'lucide-react'
import { formatBillDueDate } from '../../../lib/accountBillRoster'
import { PillSwitch } from '../../ui/PillSwitch'

/**
 * Offered on a card purchase dated in the last few days before its statement closes. Banks post
 * by their own date, so such a purchase can land on the next statement; the user says which, and
 * the statement figures follow it.
 */
export function NextStatementSwitch({ closeDate, checked, onChange }: {
  /** yyyy-MM-dd of the statement close the purchase sits just before. */
  closeDate: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const close = formatBillDueDate(closeDate) ?? closeDate
  return (
    <div className="flex items-center gap-3 rounded-control inset-group p-3 sm:col-span-2">
      <CalendarClock className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-caption font-semibold text-foreground">On the next statement</p>
        <p className="text-caption text-muted-foreground">
          {checked
            ? `Posted after the ${close} statement closed, so it counts toward the next one.`
            : `Made close to the ${close} statement close. Switch on if your bank posted it on the next statement.`}
        </p>
      </div>
      <PillSwitch checked={checked} onChange={onChange} ariaLabel="Purchase is on the next card statement" />
    </div>
  )
}
