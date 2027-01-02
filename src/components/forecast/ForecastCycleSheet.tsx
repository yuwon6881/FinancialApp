import { SlidersHorizontal, X } from 'lucide-react'
import type { CashFlowForecast, ForecastCycle, ForecastLine } from '../../types'
import { FORECAST_BUCKETS } from '../../types'
import { forecastCycleLines } from '../../lib/forecastCycleLines'
import { closingFor, committedFor } from '../../lib/forecastOutlook'
import { formatForecastDay, formatForecastRange } from '../../lib/forecastScenario'
import { cn } from '../../lib/utils'
import { AmountText } from '../ui/AmountText'
import { BottomSheet } from '../ui/BottomSheet'
import { Button } from '../ui/Button'
import { IconButton } from '../ui/IconButton'
import { ModalActions } from '../ui/ModalActions'
import { focusColor } from './forecastColors'

const cents = (value: number) => Math.round(value * 100) / 100

/** Each category's exact close, with what moved it and what commitments leave free. */
function CycleBalances({ cycle, currency }: { cycle: ForecastCycle; currency: string }) {
  const owed = cycle.stabilityOwed ?? 0
  return (
    <ul className="divide-y divide-border/60">
      {FORECAST_BUCKETS.map(bucket => {
        const closing = cycle.closing[bucket]
        const change = cents(closing - cycle.opening[bucket])
        const committed = committedFor(cycle, bucket)
        const free = cents(closing - committed)
        return (
          <li key={bucket} className="flex min-w-0 items-start gap-3 py-2.5">
            <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full" style={{ backgroundColor: focusColor(bucket) }} />
            <span className="min-w-0 flex-1 text-body text-foreground">
              {bucket}
              {committed > 0 && (
                <span className={cn('block text-caption', free < 0 ? 'text-destructive' : 'text-muted-foreground')}>
                  <AmountText value={Math.abs(free)} currency={currency} /> {free < 0 ? 'short of commitments' : 'not committed'}
                </span>
              )}
              {bucket === 'Stability' && owed > 0 && (
                <span className="block text-caption text-muted-foreground"><AmountText value={owed} currency={currency} /> still to put back</span>
              )}
            </span>
            <span className="shrink-0 text-right">
              <AmountText value={closing} currency={currency} className={cn('text-body font-medium', closing < 0 ? 'text-destructive' : 'text-foreground')} />
              <span className="block text-caption text-muted-foreground">
                {change === 0 ? 'No change' : <AmountText value={change} currency={currency} signDisplay="always" />}
              </span>
            </span>
          </li>
        )
      })}
    </ul>
  )
}

function CycleLine({ line, currency, skipped, onToggle, onEdit, reserveAction }: {
  line: ForecastLine
  currency: string
  skipped: boolean
  /** Skips a bill, or counts it again. */
  onToggle?: () => void
  /** Opens the what-if behind this line. */
  onEdit?: () => void
  /** Keeps a line with nothing to skip in step with the amounts of those that can be. */
  reserveAction: boolean
}) {
  return (
    <li className="flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1 py-1.5">
      <span className="mr-auto min-w-0 flex-[1_1_7rem]">
        <span className="block wrap-anywhere text-body text-foreground">{line.label}</span>
        <span className="block text-caption text-muted-foreground">
          {formatForecastDay(line.date)} · {line.bucket ?? 'Split across buckets'}{skipped && ' · Skipped'}{line.kind === 'Recorded' && ' · Already recorded'}
        </span>
      </span>
      <AmountText value={line.amount} currency={currency} signDisplay="always"
        tone={skipped ? 'muted' : line.amount > 0 ? 'positive' : 'neutral'} className="text-body" />
      {onToggle && (
        <Button type="button" variant="secondary" size="sm" className="min-w-28" onClick={onToggle}
          aria-label={`${skipped ? 'Include again:' : 'Skip'} ${line.label} on ${line.date} in this forecast`}>
          {skipped ? 'Include again' : 'Skip'}
        </Button>
      )}
      {onEdit && (
        <Button type="button" variant="secondary" size="sm" className="min-w-28" aria-haspopup="dialog" onClick={onEdit} aria-label={`Edit ${line.label}`}>Edit</Button>
      )}
      {!onToggle && !onEdit && reserveAction && <span aria-hidden="true" className="w-28" />}
    </li>
  )
}

/** One cycle in full: where each category ends, and everything dated inside it. */
export function ForecastCycleSheet({
  cycle, forecast, currency, isUpdating, skippedBills, onToggleBill, changeIds, onEditChange, onClose, onAdjust,
}: {
  cycle: ForecastCycle
  forecast: CashFlowForecast
  currency: string
  isUpdating: boolean
  skippedBills: string[]
  onToggleBill: (billKey: string) => void
  changeIds: ReadonlySet<string>
  onEditChange: (id: string) => void
  onClose: () => void
  onAdjust?: () => void
}) {
  const lines = forecastCycleLines(cycle, forecast.skippedBills)
  const isChange = (line: ForecastLine) => line.kind === 'Scenario' && line.sourceId !== null && changeIds.has(line.sourceId)
  const hasActions = lines.some(line => (line.kind === 'Bill' && line.sourceId !== null) || isChange(line))
  const range = formatForecastRange(cycle.start, cycle.end)
  return (
    <BottomSheet isOpen title={cycle.isCurrent ? 'Rest of this cycle' : range} description={cycle.isCurrent ? range : undefined}
      onClose={onClose} maxWidthClassName="max-w-xl"
      headerActions={(
        <IconButton label="Close cycle" onClick={onClose}>
          <X className="size-4" aria-hidden="true" />
        </IconButton>
      )}
      footer={onAdjust && (
        <ModalActions>
          <Button type="button" variant="secondary" size="md" onClick={onAdjust}>
            <SlidersHorizontal className="size-4" aria-hidden="true" /> Adjust this cycle
          </Button>
        </ModalActions>
      )}>
      <div className="space-y-5">
        <section aria-labelledby="forecast-cycle-balances">
          <div className="flex items-baseline justify-between gap-3 pb-1">
            <h3 id="forecast-cycle-balances" className="text-label text-muted-foreground">Ends with<span role="status" className="font-normal">{isUpdating ? ' · Updating…' : ''}</span></h3>
            <AmountText value={closingFor(cycle, 'Total')} currency={currency} className="text-section text-foreground" />
          </div>
          <CycleBalances cycle={cycle} currency={currency} />
        </section>
        <section aria-labelledby="forecast-cycle-lines">
          <h3 id="forecast-cycle-lines" className="text-label text-muted-foreground">Coming in and going out</h3>
          {lines.length === 0 ? <p className="py-2.5 text-body text-muted-foreground">Nothing is expected in this cycle.</p> : (
            <ul className="divide-y divide-border/60">
              {lines.map((line, index) => {
                const billKey = line.kind === 'Bill' ? line.sourceId : null
                return <CycleLine key={billKey ?? index} line={line} reserveAction={hasActions} currency={currency} skipped={billKey !== null && skippedBills.includes(billKey)}
                  onToggle={billKey ? () => onToggleBill(billKey) : undefined}
                  onEdit={isChange(line) ? () => onEditChange(line.sourceId!) : undefined} />
              })}
            </ul>
          )}
        </section>
      </div>
    </BottomSheet>
  )
}
