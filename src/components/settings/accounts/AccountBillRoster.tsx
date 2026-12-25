import type { AccountBillRoster as AccountBillRosterType, AccountBillSummary } from '../../../lib/accountBillRoster'
import { formatBillDueDate, isBillDueSoon } from '../../../lib/accountBillRoster'
import { hasBillingEnded, RECURRING_PAYMENT_MODE_LABELS } from '../../../lib/recurringPayments'
import { formatCurrencyVal } from '../../../lib/utils'
import { navigateToAppTab } from '../../../lib/appLocation'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { SensitiveAmount } from '../../ui/SensitiveAmount'

/**
 * The geometry the `Badge` primitive uses, on a squared-off chip. Every chip on a bill row shares
 * it so the row has one chip height rather than one per label.
 */
const CHIP_CLASS = 'inline-flex min-h-5 shrink-0 items-center rounded border px-1.5 text-xs leading-none'

export interface AccountBillRosterProps {
  roster?: AccountBillRosterType
  currency: string
  hideSensitive: boolean
  onNavigateToRecurring?: (recurringId: string) => void
}

function BillItemRow({
  summary,
  currency,
  hideSensitive,
  onNavigate,
  isPaused = false,
}: {
  summary: AccountBillSummary
  currency: string
  hideSensitive: boolean
  onNavigate: (id: string) => void
  isPaused?: boolean
}) {
  const { payment, nextDueDate } = summary
  const dueFormatted = formatBillDueDate(nextDueDate)
  const isEnded = hasBillingEnded(payment)
  const isDueSoon = !isPaused && isBillDueSoon(nextDueDate)
  const modeLabel = RECURRING_PAYMENT_MODE_LABELS[payment.paymentMode] ?? payment.paymentMode

  return (
    <li
      data-testid={`bill-roster-item-${payment.id}`}
      className={`flex items-start justify-between gap-3 p-2.5 sm:items-center ${isPaused ? 'opacity-70' : ''}`}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
          {/* `leading-5` matches the chips' `min-h-5`, so the name and any chip beside it share one
              line box; `min-w-0` lets a long name truncate instead of pushing a chip off the row. */}
          <span className="min-w-0 max-w-full truncate text-xs font-semibold leading-5 text-foreground">
            {payment.name}
          </span>
          {/* Under an account the row answers only "which bill, how it is paid, when, how much";
              category and loan details live on the bill itself. Annual stays because it changes
              what the amount means. */}
          {payment.frequency === 'Annually' && (
            <span className={`${CHIP_CLASS} border-border/60 bg-muted/40 font-medium text-muted-foreground`}>
              Annual
            </span>
          )}
          {isPaused && (
            <span className={`${CHIP_CLASS} border-border/60 bg-muted/60 font-semibold text-muted-foreground`}>
              {isEnded ? 'Ended' : 'Paused'}
            </span>
          )}
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-xs leading-5 text-muted-foreground">
          {/* Both modes are the same fact about the bill -- how it gets paid -- so both wear the
              same badge in the same tone, and the words carry the distinction. Colouring only
              auto-deduct made the manual rows read as unstyled leftovers rather than a stated
              mode. A paused bill has no active mode, so it drops back to neutral. */}
          <Badge tone={isPaused ? 'neutral' : 'info'}>
            {modeLabel}
          </Badge>
          {dueFormatted && (
            <>
              <span aria-hidden="true">·</span>
              {/* Amber is the app's needs-attention colour, so it is spent only on a bill that is
                  actually near, not on every date in the list. */}
              <span className={isDueSoon ? 'font-semibold text-amber-600 dark:text-amber-400' : ''}>
                Next {dueFormatted}
              </span>
            </>
          )}
        </div>
      </div>

      {/* The amount and its link hold the trailing edge on every width; stacked under the chips on a
          phone they used to take a third row of their own. */}
      <div className="flex shrink-0 flex-col items-end gap-0.5 sm:flex-row sm:items-center sm:gap-3">
        <SensitiveAmount
          value={Math.abs(payment.amount)}
          isMasked={hideSensitive}
          formatFn={val => formatCurrencyVal(val, currency)}
          className="text-caption font-semibold text-foreground"
        />

        <Button
          type="button"
          variant="tertiary"
          size="sm"
          onClick={() => onNavigate(payment.id)}
          aria-label={`View ${payment.name} in recurring bills`}
          className="-mr-1 h-7 px-2 text-xs"
        >
          View bill
        </Button>
      </div>
    </li>
  )
}

/** The bills an account pays, inside its opened line. */
export function AccountBillRoster({
  roster,
  currency,
  hideSensitive,
  onNavigateToRecurring,
}: AccountBillRosterProps) {
  const activeBills = roster?.active ?? []
  const pausedBills = roster?.paused ?? []
  const totalCount = activeBills.length + pausedBills.length
  const monthlyTotal = roster?.monthlyTotal ?? 0

  const handleNavigate = (recurringId: string) => {
    if (onNavigateToRecurring) {
      onNavigateToRecurring(recurringId)
    } else {
      navigateToAppTab('recurring', { search: { subscription: recurringId } })
      window.dispatchEvent(new PopStateEvent('popstate'))
    }
  }

  // An account that pays no bills has nothing to say; a "0 bills" line only made the list longer.
  if (totalCount === 0) return null

  const billList = (bills: AccountBillSummary[], isPaused: boolean) => (
    <ul className="divide-y divide-foreground/10 rounded-control inset-group">
      {bills.map(summary => (
        <BillItemRow
          key={summary.payment.id}
          summary={summary}
          currency={currency}
          hideSensitive={hideSensitive}
          onNavigate={handleNavigate}
          isPaused={isPaused}
        />
      ))}
    </ul>
  )

  return (
    <div className="space-y-2">
      <p className="text-caption text-muted-foreground">
        {totalCount} {totalCount === 1 ? 'bill' : 'bills'} paid from here
        {monthlyTotal > 0 && (
          <>
            {' · about '}
            <SensitiveAmount
              value={monthlyTotal}
              isMasked={hideSensitive}
              formatFn={val => formatCurrencyVal(val, currency)}
              className="font-semibold text-foreground"
            />
            {' a month'}
          </>
        )}
        {activeBills.some(({ payment }) => payment.frequency === 'Annually') && '. Annual bills count as a twelfth of their amount each month.'}
      </p>
      {activeBills.length > 0 && billList(activeBills, false)}
      {pausedBills.length > 0 && (
        <>
          <p className="pt-1 text-caption text-muted-foreground">Paused or ended bills ({pausedBills.length})</p>
          {billList(pausedBills, true)}
        </>
      )}
    </div>
  )
}
