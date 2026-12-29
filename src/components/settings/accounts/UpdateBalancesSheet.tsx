import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import type { LedgerAccountReconcileInput } from '../../../lib/api/accounts'
import { buildBucketCorrection } from '../../../lib/accountBalanceCorrection'
import type { BalanceUpdateLine, BucketUpdatePlan } from '../../../lib/balanceUpdate'
import { getCategoryChartColor } from '../../../lib/categoryColors'
import { describeCardBalance, isCreditCard } from '../../../lib/creditCards'
import { formatCurrencyVal } from '../../../lib/utils'
import { BeforeAfter } from '../../ui/BeforeAfter'
import { BottomSheet } from '../../ui/BottomSheet'
import { Button } from '../../ui/Button'
import { ModalActions } from '../../ui/ModalActions'
import { SmartAmountInput } from '../../ui/SmartAmountInput'
import { BalanceChangeText } from './BalanceChangeText'
import { BucketHoldPreview } from './BucketHoldPreview'
import { useUpdateBalancesView, type UpdateBalancesBucket } from './view/useUpdateBalancesView'

interface UpdateBalancesSheetProps {
  isOpen: boolean
  buckets: UpdateBalancesBucket[]
  currency: string
  onClose: () => void
  /** Queues one bucket's correction; false when it could not be, so what was typed is kept. */
  onReconcileAccounts: (input: LedgerAccountReconcileInput) => boolean | void
}

/**
 * Every account's balance on one page. The user reads their bank and types what it shows; the sheet
 * works out each difference, its bucket and what stays free as they go, so nothing is left to
 * confirm on a second screen. Each changed bucket is saved as one correction with its own Undo.
 */
export function UpdateBalancesSheet({ isOpen, buckets, currency, onClose, onReconcileAccounts }: UpdateBalancesSheetProps) {
  const view = useUpdateBalancesView(isOpen, buckets, currency)
  const formId = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const money = (value: number) => formatCurrencyVal(value, currency)
  const onlyBucket = buckets.length === 1 ? buckets[0].bucket : null
  const fundIsRaised = view.plans.some(plan => plan.bucket === 'Stability' && plan.after > plan.before)

  const save = () => {
    if (!view.canSave) return
    for (const plan of view.changedPlans) {
      const queued = onReconcileAccounts(buildBucketCorrection({
        bucket: plan.bucket,
        accounts: buckets.find(item => item.bucket === plan.bucket)?.accounts ?? [],
        corrections: Object.fromEntries(plan.lines.filter(line => line.changed).map(line => [line.account.id, { target: line.target }])),
        // Money going in never touches what is held, so only a change that takes some out has to
        // match the held amount the user was shown.
        expectedCommitted: plan.diff < 0 ? plan.hold?.committed : undefined,
      }))
      if (queued === false) return
    }
    onClose()
  }

  // Enter works a column of balances the way a spreadsheet does, instead of saving half of it.
  const focusNext = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return
    const fields = [...formRef.current?.querySelectorAll<HTMLInputElement>('input[data-balance-field]') ?? []]
    const next = fields[fields.indexOf(event.currentTarget) + 1]
    if (next) next.focus()
    else event.currentTarget.blur()
  }

  return (
    <BottomSheet
      isOpen={isOpen}
      title={onlyBucket ? `Update ${onlyBucket} balances` : 'Update balances'}
      description="Type what each account shows today. Anything you leave alone stays as it is."
      onClose={onClose}
      maxWidthClassName="max-w-2xl"
      stickyFooter
      footer={(
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-label" aria-live="polite">
            <span className="text-muted-foreground">
              {view.changedCount === 0 ? 'No changes yet' : `${view.changedCount} ${view.changedCount === 1 ? 'balance' : 'balances'} changed`}
            </span>
            {view.changedCount > 0 && (
              <span className="flex items-baseline gap-1.5">
                <span className="text-muted-foreground">Total</span>
                <BeforeAfter before={money(view.before)} after={money(view.after)} changed={view.before !== view.after} />
              </span>
            )}
          </div>
          {/* One row on a phone too: the bar shares the screen with the keyboard. */}
          <ModalActions className="max-sm:flex-row max-sm:[&>*]:w-auto max-sm:[&>*:last-child]:flex-1 [&>button]:min-h-11">
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" form={formId} disabled={!view.canSave}>
              {view.changedCount > 1 ? `Save ${view.changedCount} balances` : 'Save balance'}
            </Button>
          </ModalActions>
        </div>
      )}
    >
      <form ref={formRef} id={formId} noValidate className="space-y-6" onSubmit={event => { event.preventDefault(); save() }}>
        {view.plans.map(plan => (
          <BucketBalances key={plan.bucket} plan={plan} currency={currency}>
            {plan.lines.map(line => (
              <BalanceRow
                key={line.account.id}
                line={line}
                value={view.valueOf(line.account)}
                hasMoved={view.movedSinceTyped(line.account)}
                money={money}
                onChange={raw => view.change(line.account, raw)}
                onSettle={() => view.settle(line.account)}
                onKeyDown={focusNext}
              />
            ))}
          </BucketBalances>
        ))}
        <p className="text-caption text-muted-foreground">
          Each difference is recorded as a balance adjustment, so it never counts as spending or income. If money moved between two of your accounts, record a transfer instead.
          {fundIsRaised && ' Raising your Stability fund also counts towards anything you still have to put back.'}
        </p>
      </form>
    </BottomSheet>
  )
}

function BucketBalances({ plan, currency, children }: { plan: BucketUpdatePlan; currency: string; children: ReactNode }) {
  const titleId = useId()
  const money = (value: number) => formatCurrencyVal(value, currency)
  return (
    <section aria-labelledby={titleId} className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 id={titleId} className="flex items-center gap-2 text-subsection text-foreground">
          <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: getCategoryChartColor(plan.bucket) }} />
          {plan.bucket}
        </h3>
        <BeforeAfter before={money(plan.before)} after={money(plan.after)} changed={plan.changedCount > 0 && plan.before !== plan.after} className="text-label" />
      </div>
      <div className="rounded-control inset-group px-3.5">
        <ul className="divide-y divide-foreground/10">{children}</ul>
        {plan.hold && plan.hold.committed > 0 && (
          <div className="border-t border-foreground/10 py-3">
            <BucketHoldPreview bucket={plan.bucket} before={plan.before} after={plan.after} hold={plan.hold} currency={currency} error={plan.error} />
          </div>
        )}
      </div>
    </section>
  )
}

function BalanceRow({ line, value, hasMoved, money, onChange, onSettle, onKeyDown }: {
  line: BalanceUpdateLine
  value: string
  hasMoved: boolean
  money: (value: number) => string
  onChange: (raw: string) => void
  onSettle: () => void
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
}) {
  const noteId = useId()
  const { account } = line
  const isCard = isCreditCard(account)
  const recorded = isCard ? describeCardBalance(line.current, money) : money(line.current)
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_8.25rem] items-center gap-x-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_11rem]">
      <div className="min-w-0">
        <p className="break-words text-body font-medium text-foreground">{account.name}</p>
        <p id={noteId} className="text-caption text-muted-foreground">
          {line.changed
            ? <BalanceChangeText kind={account.kind} current={line.current} change={line.diff} money={money} />
            : isCard && line.current < 0 ? `You owe ${money(-line.current)}` : `Recorded as ${recorded}`}
        </p>
      </div>
      <SmartAmountInput
        data-balance-field
        align="end"
        value={value}
        aria-label={`${isCard ? 'Amount owed' : 'Current balance'} for ${account.name}`}
        aria-describedby={noteId}
        aria-invalid={line.error ? true : undefined}
        enterKeyHint="next"
        autoComplete="off"
        onChange={event => onChange(event.target.value)}
        // The whole figure is replaced, not edited, so the first digit typed starts a new one.
        onFocus={event => event.currentTarget.select()}
        onBlur={onSettle}
        onKeyDown={onKeyDown}
      />
      {(line.error || (hasMoved && line.changed)) && (
        <p role={line.error ? 'alert' : 'status'} className={line.error
          ? 'col-span-2 mt-1.5 text-caption font-medium text-destructive'
          : 'col-span-2 mt-1.5 text-caption text-amber-700 dark:text-amber-300'}
        >
          {line.error ?? `This balance changed to ${recorded} while you were typing. Check the figure before saving.`}
        </p>
      )}
    </li>
  )
}
