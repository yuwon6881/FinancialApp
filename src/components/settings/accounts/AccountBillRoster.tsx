import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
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
    <div
      data-testid={`bill-roster-item-${payment.id}`}
      className={`flex items-start justify-between gap-3 rounded-control inset-group p-2.5 sm:items-center ${
        isPaused ? 'opacity-70' : ''
      }`}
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
    </div>
  )
}

export function AccountBillRoster({
  roster,
  currency,
  hideSensitive,
  onNavigateToRecurring,
}: AccountBillRosterProps) {
  const [isOpen, setIsOpen] = useState(false)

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

  // An account that pays no bills has nothing to disclose; a "· 0" row under every such account
  // only made the list longer.
  if (totalCount === 0) return null

  return (
    <details
      // Aligned under the account name from 640px up; on a phone the 50px gutter under the icon cost
      // every bill row a third of its width, so the list runs the row's full width there.
      className="group/roster mt-1 rounded-control sm:ml-[3.125rem]"
      open={isOpen}
      onToggle={event => setIsOpen(event.currentTarget.open)}
    >
      <summary className="-mx-2 flex min-h-11 cursor-pointer select-none items-center justify-between gap-2 rounded-control px-2 text-caption text-muted-foreground outline-none transition-colors hover:bg-surface-2/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 lg:min-h-9">
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span>{totalCount} {totalCount === 1 ? 'bill' : 'bills'} paid from here</span>
          {monthlyTotal > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="flex items-center gap-1">
                <span>about</span>
                <SensitiveAmount
                  value={monthlyTotal}
                  isMasked={hideSensitive}
                  formatFn={val => formatCurrencyVal(val, currency)}
                  className="font-semibold text-foreground"
                />
                <span>/mo</span>
              </span>
            </>
          )}
        </div>

        <ChevronDown
          className="size-3.5 shrink-0 transition-transform duration-200 group-open/roster:rotate-180"
          aria-hidden="true"
        />
      </summary>

      <div className="mt-1 space-y-3 pb-2">
            {/* Said here rather than from a hint in the summary: a control inside a summary is not
                reliably reachable by keyboard or screen reader. */}
            {activeBills.some(({ payment }) => payment.frequency === 'Annually') && <p className="text-caption text-muted-foreground">Annual bills count as a twelfth of their amount each month.</p>}
            {activeBills.length > 0 && (
              <div className="space-y-1.5">
                {activeBills.map(summary => (
                  <BillItemRow
                    key={summary.payment.id}
                    summary={summary}
                    currency={currency}
                    hideSensitive={hideSensitive}
                    onNavigate={handleNavigate}
                  />
                ))}
              </div>
            )}

            {pausedBills.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <p className="text-label font-medium text-muted-foreground">
                  Paused or ended bills ({pausedBills.length})
                </p>
                {pausedBills.map(summary => (
                  <BillItemRow
                    key={summary.payment.id}
                    summary={summary}
                    currency={currency}
                    hideSensitive={hideSensitive}
                    onNavigate={handleNavigate}
                    isPaused
                  />
                ))}
              </div>
            )}
      </div>
    </details>
  )
}
