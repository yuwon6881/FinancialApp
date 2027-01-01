import { useState } from 'react'
import type { SkippedBill } from '../../types'
import { formatBillDate, formatSensitiveAmount } from '../recurring/formatters'
import { UndoSkipButton } from '../recurring/UndoSkipButton'
import { CategoryIcon } from '../ui/CategoryIcon'
import { DetailDisclosure } from '../ui/DetailDisclosure'
import { ListRow } from '../ui/ListRow'

interface BillReviewSkippedProps {
  skippedBills: SkippedBill[]
  currency: string
  hideSensitive: boolean
  /** Open from the start, where nothing else is waiting. */
  startsOpen?: boolean
  onUndoSkip: (bill: SkippedBill) => void
}

/** Bills skipped lately, each one press from being asked for again. */
export function BillReviewSkipped({ skippedBills, currency, hideSensitive, startsOpen = false, onUndoSkip }: BillReviewSkippedProps) {
  const [isOpen, setIsOpen] = useState(startsOpen)
  if (skippedBills.length === 0) return null

  return (
    <DetailDisclosure
      label={`Skipped in the last 30 days (${skippedBills.length})`}
      open={isOpen}
      onOpenChange={setIsOpen}
      bodyClassName="pt-1"
    >
      <ul className="divide-y divide-foreground/10 rounded-control inset-group px-3">
        {skippedBills.map(bill => (
          <li key={bill.transactionId} className="flex items-center gap-2">
            <ListRow
              className="flex-1"
              leading={<CategoryIcon category={bill.category} size="sm" />}
              title={bill.name}
              subtitle={<>{formatBillDate(bill.billingDate)} · {formatSensitiveAmount(Math.abs(bill.amount), hideSensitive, currency)}</>}
            />
            <UndoSkipButton name={bill.name} dueDate={bill.billingDate} disabled={hideSensitive} onClick={() => onUndoSkip(bill)} />
          </li>
        ))}
      </ul>
    </DetailDisclosure>
  )
}
