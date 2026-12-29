import { ChevronDown } from 'lucide-react'
import {
  canPayPartially, describeDueDistance, hasPartPayment, isVariableBill, type BillDraft, type BillPlan,
} from '../../lib/billReview'
import { cn, formatCurrencyVal } from '../../lib/utils'
import type { PendingNotification, RecurringPayment } from '../../types'
import { formatBillDate, formatSensitiveAmount } from '../recurring/formatters'
import { Button } from '../ui/Button'
import { CategoryIcon } from '../ui/CategoryIcon'
import { Checkbox } from '../ui/Checkbox'
import { CollapsibleBody } from '../ui/CollapsibleBody'
import { BillReviewDetails } from './BillReviewDetails'

export interface BillReviewRowProps {
  notification: PendingNotification
  bill: RecurringPayment | undefined
  accountName?: string
  draft: BillDraft
  plan: BillPlan
  currency: string
  cycleDay: number
  today: string
  hideSensitive: boolean
  /** The only bill there is: nothing to tick or open, so its details simply show. */
  standalone: boolean
  isOpen: boolean
  showError: boolean
  /** Sent and about to leave the list. */
  isSent: boolean
  onToggleOpen: () => void
  onChange: (patch: BillDraft) => void
  onSkip: () => void
  onRemove: () => void
}

export function BillReviewRow(props: BillReviewRowProps) {
  const { notification, bill, accountName, draft, plan, currency, today, hideSensitive, standalone, isOpen, isSent, onToggleOpen, onChange } = props
  const detailsId = `bill-review-${notification.id}`
  const overdue = notification.billingDate < today
  const paidBefore = notification.paidAmount ?? 0
  const trailingNote = draft.partial && canPayPartially(notification) && plan.errorField !== 'amount' && !hideSensitive
    ? `Paying ${formatCurrencyVal(plan.paying, currency)}`
    : hasPartPayment(notification)
      ? paidBefore > 0 && !hideSensitive ? `${formatCurrencyVal(paidBefore, currency)} paid` : 'Part paid'
      : isVariableBill(bill) ? 'Estimate' : null

  const summary = (
    <>
      <CategoryIcon category={notification.category} size="sm" />
      <span className="min-w-0 flex-1">
        <span className={cn('block text-body font-medium text-foreground', standalone ? 'break-words' : 'truncate')}>{notification.name}</span>
        <span className="mt-0.5 block truncate text-caption font-normal text-muted-foreground">
          <span className={overdue ? 'text-amber-700 dark:text-amber-300' : undefined}>
            {describeDueDistance(notification.billingDate, today)}
          </span>
          {' · '}{formatBillDate(notification.billingDate)}
          {accountName && <span className="max-sm:hidden">{` · ${accountName}`}</span>}
        </span>
      </span>
      <span className="shrink-0 text-right">
        <span className="block text-body font-medium tabular-nums text-foreground">
          {formatSensitiveAmount(Math.abs(notification.amount), hideSensitive, currency)}
        </span>
        {trailingNote && <span className="mt-0.5 block text-caption font-normal tabular-nums text-muted-foreground">{trailingNote}</span>}
      </span>
    </>
  )

  return (
    <article
      aria-label={notification.name}
      aria-busy={isSent || undefined}
      inert={isSent}
      className={cn('transition duration-150', draft.selected && !standalone && 'bg-primary/6', isSent && 'opacity-60')}
    >
      {standalone
        ? <div className="flex items-center gap-3 px-3 pt-3">{summary}</div>
        : (
          <div className="flex items-stretch">
            <label className="flex w-11 shrink-0 cursor-pointer items-center justify-center pl-1">
              <Checkbox
                checked={Boolean(draft.selected)}
                disabled={hideSensitive}
                onChange={event => onChange({ selected: event.target.checked })}
                aria-label={`Select ${notification.name}, ${formatBillDate(notification.billingDate)}`}
              />
            </label>
            <Button
              variant="tertiary"
              aria-expanded={isOpen}
              aria-controls={detailsId}
              onClick={onToggleOpen}
              className="h-auto min-h-15 min-w-0 flex-1 justify-start gap-2.5 rounded-none py-2.5 pl-0.5 pr-3 text-left sm:gap-3 hover:bg-foreground/4 active:scale-100"
            >
              {summary}
              <ChevronDown
                aria-hidden="true"
                className={cn('size-4 shrink-0 text-muted-foreground transition-transform duration-200', isOpen && 'rotate-180')}
              />
            </Button>
          </div>
        )}
      <CollapsibleBody open={standalone || isOpen} id={detailsId}>
        <BillReviewDetails {...props} />
      </CollapsibleBody>
    </article>
  )
}
