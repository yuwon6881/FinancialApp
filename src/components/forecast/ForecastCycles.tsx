import { ChevronRight } from 'lucide-react'
import type { CashFlowForecast, ForecastCycle } from '../../types'
import { closingFor, FORECAST_FOCUSES, type ForecastFocus } from '../../lib/forecastOutlook'
import { cycleShortfalls } from '../../lib/forecastCycleLines'
import { formatForecastDay, formatForecastSpan } from '../../lib/forecastScenario'
import { cn } from '../../lib/utils'
import { AmountText } from '../ui/AmountText'
import { InteractiveCard } from '../ui/InteractiveCard'
import { Panel } from '../ui/Panel'
import { ForecastCycleSheet } from './ForecastCycleSheet'

/** The four buckets, then what they come to. */
const COLUMNS: readonly ForecastFocus[] = [...FORECAST_FOCUSES.slice(1), FORECAST_FOCUSES[0]]
/** A phone has room for the chosen balance; wider lists line up all five. */
const ROW = 'grid grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-x-3 px-3 @xl:grid-cols-[minmax(7.5rem,1.4fr)_repeat(5,minmax(0,1fr))_1rem]'

function CycleRow({ cycle, currency, masked, focus }: { cycle: ForecastCycle; currency: string; masked: boolean; focus: ForecastFocus }) {
  const { below, starts, dips } = cycleShortfalls(cycle)
  const recovered = [...starts.map(bucket => `${bucket} starts below zero`), ...dips.map(bucket => `${bucket} dips below zero`)]
  return (
    <>
      <span className="min-w-0">
        <span className="block text-label font-medium text-foreground">
          {cycle.isCurrent ? 'Rest of this cycle' : formatForecastSpan(cycle.start, cycle.end)}
        </span>
        {cycle.isCurrent && <span className="block text-caption text-muted-foreground">Until {formatForecastDay(cycle.end)}</span>}
        {/* A total can look healthy while one category inside it has run out. */}
        {!masked && focus === 'Total' && below.map(bucket => (
          <span key={bucket} className="block text-caption text-destructive @xl:hidden">
            {bucket} <AmountText value={cycle.closing[bucket]} currency={currency} hideCents />
          </span>
        ))}
        {!masked && recovered.map(text => <span key={text} className="block text-caption text-destructive">{text}</span>)}
      </span>
      {COLUMNS.map(column => {
        const closing = closingFor(cycle, column)
        return (
          <span key={column} className={cn('text-right', column !== focus && 'hidden @xl:block')}>
            <span className="sr-only">{column} </span>
            <AmountText value={closing} currency={currency} isMasked={masked} hideCents
              className={cn('text-label', column === 'Total' ? 'font-semibold' : 'font-medium', !masked && closing < 0 ? 'text-destructive' : 'text-foreground')} />
          </span>
        )
      })}
    </>
  )
}

/** What each cycle ends with. A row opens the rest: every category, what comes and goes, and changes. */
export function ForecastCycles({
  forecast, currency, masked, focus, isUpdating, openStart, onOpenChange, skippedBills, changeIds, onToggleBill, onEditChange, onAdjust,
}: {
  forecast: CashFlowForecast
  currency: string
  masked: boolean
  focus: ForecastFocus
  isUpdating: boolean
  /** The first day of the cycle whose sheet is open. */
  openStart: string | null
  onOpenChange: (start: string | null) => void
  skippedBills: string[]
  /** What-ifs that can still be edited, by the id their lines carry. */
  changeIds: ReadonlySet<string>
  onToggleBill: (billKey: string) => void
  onEditChange: (id: string, cycle: ForecastCycle) => void
  /** Opens a what-if limited to one cycle's dates; omitted while no more what-ifs fit. */
  onAdjust?: (cycle: ForecastCycle) => void
}) {
  const { cycles } = forecast.forecast
  const open = masked ? undefined : cycles.find(cycle => cycle.start === openStart)

  return (
    <Panel padding="none" className="@container overflow-hidden p-1.5 sm:p-2">
      <div aria-hidden="true" className={cn(ROW, 'border-b border-border/60 pb-2 pt-1.5 text-caption text-muted-foreground')}>
        <span>Cycle</span>
        {COLUMNS.map(column => <span key={column} className={cn('text-right', column !== focus && 'hidden @xl:block')}>{column}</span>)}
        <span />
      </div>
      <ol aria-label="Forecast by cycle" className="divide-y divide-border/60">
        {cycles.map(cycle => (
          <li key={cycle.start} className="py-0.5">
            {masked
              ? <div className={cn(ROW, 'min-h-13 py-2')}><CycleRow cycle={cycle} currency={currency} masked focus={focus} /></div>
              : (
                <InteractiveCard surface="plain" aria-haspopup="dialog" onClick={() => onOpenChange(cycle.start)}
                  className={cn(ROW, 'min-h-13 rounded-control py-2 hover:bg-surface-2 focus-visible:outline-offset-[-2px]')}>
                  <CycleRow cycle={cycle} currency={currency} masked={false} focus={focus} />
                  <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                </InteractiveCard>
              )}
          </li>
        ))}
      </ol>
      {open && (
        <ForecastCycleSheet cycle={open} forecast={forecast} currency={currency} isUpdating={isUpdating} skippedBills={skippedBills} onToggleBill={onToggleBill}
          changeIds={changeIds} onEditChange={id => onEditChange(id, open)}
          onClose={() => onOpenChange(null)} onAdjust={onAdjust && (() => onAdjust(open))} />
      )}
    </Panel>
  )
}
