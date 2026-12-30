import { AlertTriangle, ChevronDown } from 'lucide-react'
import { describeOutflowWarning, outflowWarningRows, type BucketImpact, type BucketOutflowWarning, type OutflowWarningRow } from '../../../lib/transactionBucketWarnings'
import { getCategoryChartColor } from '../../../lib/categoryColors'
import { cn, formatCurrencyVal } from '../../../lib/utils'
import { AmountText } from '../../ui/AmountText'
import { BeforeAfter } from '../../ui/BeforeAfter'
import { Checkbox } from '../../ui/Checkbox'

/**
 * The effect before the commit: what the bucket this comes out of has left this cycle, what it will
 * have once this is saved, and, when that is not enough, how short it leaves what the bucket still
 * has to cover. One object, so the figure and the reason for the caution are read together. The
 * amber stays in the icon's well; red is kept for a bucket this takes below zero.
 */
export function BucketImpactCard({ impact, warning, currency, masked, commitmentTransfer }: {
  impact: BucketImpact
  warning?: BucketOutflowWarning | null
  currency: string
  masked: boolean
  /**
   * A transfer that takes money set aside for commitments. It is a choice rather than a record of
   * money already spent, so it waits for this tick; an expense only warns.
   */
  commitmentTransfer?: { required: boolean; confirmed: boolean; setConfirmed: (confirmed: boolean) => void }
}) {
  const overdrawn = !masked && impact.after < 0
  const money = (value: number) => formatCurrencyVal(value, currency)
  const notice = !masked && warning ? describeOutflowWarning(warning, money, { mustConfirm: commitmentTransfer?.required }) : null
  const rows = notice && warning ? outflowWarningRows(warning) : []
  // The checkbox says what to do on a transfer that waits for it; anything else can still be saved.
  const note = !warning || commitmentTransfer?.required
    ? rows.length === 0 && warning ? `${warning.bucket} will go below zero.` : null
    : rows.length === 0 ? `${warning.bucket} will go below zero. You can still save it.` : 'You can still save it.'
  return (
    <div className="rounded-control inset-group">
      <div role="status" aria-live="polite" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3.5 py-3 text-label">
        <span className="flex items-center gap-2 text-muted-foreground">
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: getCategoryChartColor(impact.bucket) }} />
          <span><span className="font-medium text-foreground">{impact.bucket}</span> left this cycle</span>
        </span>
        <BeforeAfter
          changed
          before={<AmountText value={impact.before} currency={currency} isMasked={masked} />}
          after={<AmountText value={impact.after} currency={currency} isMasked={masked} />}
          afterClassName={cn(overdrawn && 'text-red-600 dark:text-red-400')}
        />
      </div>
      {notice && (
        <div role="alert" className="mx-3.5 flex items-start gap-3 border-t border-foreground/10 py-3">
          <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-amber-500/12 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400">
            <AlertTriangle className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-body font-semibold tabular-nums text-balance text-foreground">{notice.title}</p>
            {rows.length > 0 && (
              <div aria-label={`What ${warning?.bucket} still has to cover`} className="mt-1.5 space-y-0.5 text-caption text-muted-foreground">
                {rows.map(row => <WarningRow key={row.kind} row={row} money={money} />)}
              </div>
            )}
            {note && <p className="mt-1 text-caption text-muted-foreground">{note}</p>}
            {commitmentTransfer?.required && (
              <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-2.5 text-label text-foreground lg:min-h-9">
                <Checkbox
                  checked={commitmentTransfer.confirmed}
                  onChange={event => commitmentTransfer.setConfirmed(event.target.checked)}
                />
                Move it anyway
              </label>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

const ROW = 'flex min-h-6 items-baseline justify-between gap-3'

/** One thing the bucket still has to cover: its label gives way, its amount never does. */
function WarningRow({ row, money }: { row: OutflowWarningRow; money: (value: number) => string }) {
  const figure = <span className="shrink-0 whitespace-nowrap font-medium tabular-nums text-foreground">{money(row.amount)}</span>
  if (row.kind !== 'commitments') {
    return <div className={ROW}><span className="min-w-0 truncate">{row.kind === 'target' ? 'Stability target' : 'Bills still due'}</span>{figure}</div>
  }
  const names = row.names ?? []
  if (names.length === 0) {
    return <div className={ROW}><span className="min-w-0 truncate">Set aside for commitments</span>{figure}</div>
  }
  // The row opens to every name in full, each wrapping rather than cut; several read as a count.
  return (
    <div>
      <details className="group/held">
        <summary className={cn(ROW, 'cursor-pointer list-none [&::-webkit-details-marker]:hidden')}>
          <span className="flex min-w-0 items-center gap-1">
            <span className="truncate">{names.length === 1 ? `Set aside for ${names[0]}` : `Set aside for ${names.length} commitments`}</span>
            <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 transition-transform group-open/held:rotate-180" />
          </span>
          {figure}
        </summary>
        <ul className="mt-1 mb-1 space-y-0.5 border-l border-border/70 pl-3">
          {names.map((name, index) => <li key={`${name}-${index}`} className="[overflow-wrap:anywhere]">{name}</li>)}
        </ul>
      </details>
    </div>
  )
}
