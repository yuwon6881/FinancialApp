import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import {
  billAmountFieldId, billReloadId, groupBillsByCycle, hasPartPayment, isPaidFromFund, isVariableBill, planBillPayment, type BillDraft,
} from '../../lib/billReview'
import { settlementAccountId } from '../../lib/recurringPayments'
import { formatDateForApi } from '../../lib/cycle'
import { useFinancialToday } from '../../lib/useFinancialToday'
import { formatCurrencyVal } from '../../lib/utils'
import type { LedgerAccount, PendingNotification, RecurringPayment, StabilityReloadAnswer } from '../../types'
import { AlertBanner } from '../ui/AlertBanner'
import { Button } from '../ui/Button'
import { Checkbox } from '../ui/Checkbox'
import { ToggleButton } from '../ui/ToggleButton'
import { BillReviewRow } from './BillReviewRow'

interface BillReviewListProps {
  bills: RecurringPayment[]
  accounts: LedgerAccount[]
  pendingNotifications: PendingNotification[]
  currency: string
  cycleDay: number
  hideSensitive: boolean
  headingRef: RefObject<HTMLElement | null>
  onClose: () => void
  onRevealSensitive?: () => void
  onConfirm: (notification: PendingNotification, paidDate: string, amount?: number, confirmVariable?: boolean, reload?: StabilityReloadAnswer) => void
  /** Asks before it skips, and calls back once they are skipped. */
  onSkip: (notifications: PendingNotification[], onSkipped: () => void) => void
  onRemove: (recurringPaymentId: string) => void
  /** Shown after the bills, inside the part that scrolls. */
  children?: ReactNode
}

interface StoredDraft extends BillDraft {
  /** The amount owed when it was typed. Anything else settling the bill makes the draft stale. */
  forAmount: number
  /** Already sent. The row leaves with the next render; until then it takes no second press. */
  sent?: boolean
}

const NO_DRAFT: Omit<StoredDraft, 'forAmount'> = {}

/**
 * Due bills as a checklist: tick the ones that were paid and record them together. Rows stay put
 * while they are ticked, so a long list can be worked through without it moving under the finger.
 */
export function BillReviewList({
  bills, accounts, pendingNotifications, currency, cycleDay, hideSensitive, headingRef,
  onClose, onRevealSensitive, onConfirm, onSkip, onRemove, children,
}: BillReviewListProps) {
  // Decided once: working a list down to its last bill must not turn that bill into one a repeated
  // press on the same button would confirm.
  const [standalone] = useState(() => pendingNotifications.length === 1)
  const [drafts, setDrafts] = useState<Record<string, StoredDraft>>({})
  const [openId, setOpenId] = useState<string | null>(null)
  const [paidToday, setPaidToday] = useState(false)
  const [errorId, setErrorId] = useState<string | null>(null)
  const selectAllRef = useRef<HTMLInputElement>(null)

  // A figure typed before the amounts were hidden must not wait behind the mask.
  useEffect(() => { if (hideSensitive) setDrafts({}) }, [hideSensitive])

  // A bill that left and came back (its payment was refused or undone) starts afresh.
  useEffect(() => {
    const waiting = new Set(pendingNotifications.map(notification => notification.id))
    setDrafts(current => Object.keys(current).every(id => waiting.has(id))
      ? current
      : Object.fromEntries(Object.entries(current).filter(([id]) => waiting.has(id))))
  }, [pendingNotifications])

  const today = formatDateForApi(useFinancialToday())
  const isStandalone = standalone && pendingNotifications.length === 1
  const billById = new Map(bills.map(bill => [bill.id, bill]))
  const accountNameById = new Map(accounts.map(account => [account.id, account.name]))

  const entries = pendingNotifications.map(notification => {
    const bill = billById.get(notification.recurringPaymentId)
    const stored = drafts[notification.id]
    const draft = stored?.forAmount === notification.amount ? stored : NO_DRAFT
    const plan = planBillPayment(notification, bill, draft, { currency, defaultPaidDate: paidToday ? today : undefined })
    return { notification, bill, draft, plan }
  })
  const entryById = new Map(entries.map(entry => [entry.notification.id, entry]))
  const selected = entries.filter(entry => !entry.draft.sent && (isStandalone || entry.draft.selected))
  const selectedTotal = selected.reduce((sum, entry) => sum + entry.plan.paying, 0)

  // A varying bill is only known once its amount has been read, so it is never ticked in bulk.
  const fixed = entries.filter(entry => !isVariableBill(entry.bill))
  const hasVariable = fixed.length < entries.length
  const fixedSelected = fixed.filter(entry => entry.draft.selected).length
  const allFixedSelected = fixed.length > 0 && fixedSelected === fixed.length
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = fixedSelected > 0 && !allFixedSelected
  }, [fixedSelected, allFixedSelected])

  const patchDraft = (notification: PendingNotification, patch: BillDraft) => {
    setErrorId(null)
    setDrafts(current => {
      const stored = current[notification.id]
      const kept = stored?.forAmount === notification.amount ? stored : undefined
      return { ...current, [notification.id]: { ...kept, ...patch, forAmount: notification.amount } }
    })
    // A varying amount has to be checked and money from the fund answered for, so ticking brings the row up.
    if (patch.selected && (isVariableBill(billById.get(notification.recurringPaymentId)) || isPaidFromFund(notification))) {
      setOpenId(notification.id)
    }
  }

  const markSent = (settled: typeof entries) => {
    setDrafts(current => ({
      ...current,
      ...Object.fromEntries(settled.map(({ notification: { id, amount } }) => [id, { forAmount: amount, sent: true }])),
    }))
    setOpenId(null)
    // The rows that held focus are gone; keep the keyboard inside the sheet.
    headingRef.current?.focus({ preventScroll: true })
  }

  const confirmSelected = () => {
    const blocked = selected.find(entry => entry.plan.error)
    if (blocked) {
      const { id } = blocked.notification
      setOpenId(id)
      setErrorId(id)
      // The field cannot take focus until its row has opened.
      window.requestAnimationFrame(() => (blocked.plan.errorField === 'reload'
        ? document.getElementById(billReloadId(id))?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')
        : document.getElementById(billAmountFieldId(id)))?.focus())
      return
    }
    for (const { notification, plan } of selected) {
      onConfirm(notification, plan.paidDate, plan.amount, plan.confirmVariable, ...(plan.reload ? [plan.reload] : []))
    }
    markSent(selected)
  }

  const requestSkip = (skipping: typeof entries) =>
    onSkip(skipping.map(entry => entry.notification), () => markSent(skipping))

  const canSkipSelected = selected.every(entry => !hasPartPayment(entry.notification))

  return (
    <>
      {hideSensitive && (
        <AlertBanner variant="info" role="note" className="[&>div]:flex-1">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <p className="min-w-0 flex-1">Amounts are hidden. Unhide balances to confirm, skip, or remove bills.</p>
            {onRevealSensitive && (
              <Button variant="secondary" size="sm" onClick={onRevealSensitive} className="shrink-0">Unhide</Button>
            )}
          </div>
        </AlertBanner>
      )}

      <div className="space-y-4">
        {!isStandalone && !hideSensitive && (
          <div className="flex min-h-11 items-center justify-between gap-3">
            {fixed.length > 1 ? (
              <label className="flex min-h-11 cursor-pointer items-center gap-2.5 pl-3.5 text-label text-foreground">
                <Checkbox
                  ref={selectAllRef}
                  checked={allFixedSelected}
                  onChange={() => {
                    for (const entry of fixed) patchDraft(entry.notification, { selected: !allFixedSelected })
                  }}
                />
                {hasVariable ? `Select all fixed (${fixed.length})` : `Select all (${fixed.length})`}
              </label>
            ) : <span />}
            <div className="flex items-center gap-1.5">
              <span className="text-label text-foreground">Paid today</span>
              <ToggleButton
                active={paidToday}
                label="Record as paid today instead of on each due date"
                onClick={() => setPaidToday(value => !value)}
              />
            </div>
          </div>
        )}

        {groupBillsByCycle(pendingNotifications).map(group => (
          <section key={group.label ?? 'bills'} aria-label={group.label ?? 'Bills'}>
            {group.label && <h3 className="mb-2 text-label text-muted-foreground">{group.label}</h3>}
            <div className="divide-y divide-foreground/10 overflow-hidden rounded-control inset-group">
              {group.bills.map(notification => {
                const entry = entryById.get(notification.id)!
                const { bill, draft, plan } = entry
                const accountId = settlementAccountId(accounts, notification.ledgerCategory, notification.accountId, bill?.accountId)
                return (
                  <BillReviewRow
                    key={notification.id}
                    notification={notification}
                    bill={bill}
                    accountName={accountId ? accountNameById.get(accountId) : undefined}
                    draft={draft}
                    plan={plan}
                    currency={currency}
                    cycleDay={cycleDay}
                    today={today}
                    hideSensitive={hideSensitive}
                    standalone={isStandalone}
                    isOpen={openId === notification.id}
                    showError={errorId === notification.id}
                    onToggleOpen={() => setOpenId(current => current === notification.id ? null : notification.id)}
                    onChange={patch => patchDraft(notification, patch)}
                    isSent={Boolean(draft.sent)}
                    onSkip={() => requestSkip([entry])}
                    onRemove={() => onRemove(notification.recurringPaymentId)}
                  />
                )
              })}
            </div>
          </section>
        ))}
        {children}
      </div>

      {/* Pulled out over the sheet's own padding, so no strip of the list shows beneath it. */}
      <div className="sticky z-10 -mx-4 flex flex-col gap-3 border-t border-border bg-popover px-4 pt-3 max-sm:-bottom-[calc(1.25rem+env(safe-area-inset-bottom,0px))] max-sm:-mb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] max-sm:pb-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:flex-row sm:items-center sm:px-6 sm:py-4">
        {!isStandalone && !hideSensitive && (
          <div role="status" className="min-w-0 flex-1">
            <p className="truncate text-label font-medium tabular-nums text-foreground">
              {selected.length > 0
                ? `${selected.length} selected · ${formatCurrencyVal(selectedTotal, currency)}`
                : 'Tick the bills you have paid'}
            </p>
            {selected.length > 0 && (
              <p className="truncate text-caption text-muted-foreground">
                {paidToday ? 'Recorded as paid today' : 'Recorded on each due date'}
              </p>
            )}
          </div>
        )}
        <div className="flex items-center justify-end gap-2 sm:ml-auto">
          {selected.length > 1 && !hideSensitive && (
            <Button
              variant="secondary"
              onClick={() => requestSkip(selected)}
              disabled={!canSkipSelected}
              title={canSkipSelected ? 'Skip the selected bills without recording a payment' : 'A selected bill is already part paid, so it cannot be skipped.'}
            >
              Skip {selected.length}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>Close</Button>
          <Button
            variant="primary"
            onClick={confirmSelected}
            disabled={hideSensitive || selected.length === 0}
            className="max-sm:flex-1 sm:min-w-36"
          >
            {isStandalone || selected.length === 0 ? 'Confirm paid' : `Confirm ${selected.length} paid`}
          </Button>
        </div>
      </div>
    </>
  )
}
