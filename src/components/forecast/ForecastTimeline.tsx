import { useMemo, useState } from 'react'
import { ChevronRight, SlidersHorizontal } from 'lucide-react'
import type { ForecastCycle, ForecastLine, ForecastSkippedBill } from '../../types'
import { FORECAST_BUCKETS } from '../../types'
import { forecastIndicator } from '../../lib/forecastIndicators'
import { closingFor, committedFor } from '../../lib/forecastOutlook'
import { formatForecastRange } from '../../lib/forecastScenario'
import { cn } from '../../lib/utils'
import { ForecastActivitySheet } from './ForecastActivitySheet'
import { ForecastIndicatorIcon } from './ForecastIndicatorIcon'
import { AmountText } from '../ui/AmountText'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Panel } from '../ui/Panel'

/** Show split income as one total and keep each scheduled payment or expense visible. */
function toTimelineLines(lines: readonly ForecastLine[]): ForecastLine[] {
  // Income split by the allocation settings arrives as one line per bucket, tagged by the server
  // with a shared income group. Only those combine: a name and date cannot tell a split from two
  // moves, so money moved or added into a single bucket keeps its bucket.
  const result: ForecastLine[] = []
  const income = new Map<string, ForecastLine>()
  for (const line of lines) {
    const group = line.incomeGroup
    if (!group) {
      result.push(line)
      continue
    }
    const existing = income.get(group)
    if (existing) {
      existing.amount = Math.round((existing.amount + line.amount) * 100) / 100
      if (existing.bucket !== line.bucket) existing.bucket = null
    } else {
      const total = { ...line }
      income.set(group, total)
      result.push(total)
    }
  }
  return result
}

/**
 * One cycle: its total beside the four buckets it is made of. The figures sit in equal columns on
 * wide screens, so a bucket reads straight down the list; a phone gets the total over two pairs.
 */
function ForecastCycleRow({ cycle, currency, masked, targetReachedOn, showIndicators, lines, selectedSkippedBills, onToggleBill, onAdjust }: {
  cycle: ForecastCycle
  currency: string
  masked: boolean
  targetReachedOn: string | null
  showIndicators: boolean
  lines: ForecastLine[]
  selectedSkippedBills: ReadonlySet<string>
  onToggleBill: (billKey: string) => void
  onAdjust?: () => void
}) {
  const [open, setOpen] = useState(false)
  const skippedCount = lines.filter(line =>
    line.kind === 'Bill' && line.sourceId !== null && selectedSkippedBills.has(line.sourceId)).length
  const range = formatForecastRange(cycle.start, cycle.end)
  const owed = cycle.stabilityOwed ?? 0

  return (
    <li className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-3 px-4 py-4 sm:px-5">
      <div className="min-w-0">
        <h3 className="text-subsection text-foreground">{cycle.label}</h3>
        <p className="text-caption text-muted-foreground">{range}</p>
      </div>

      <dl className="col-span-2 grid grid-cols-2 gap-x-3 gap-y-3 @2xl:grid-cols-5">
        <div className="col-span-2 flex items-baseline justify-between gap-3 @2xl:col-span-1 @2xl:block">
          <dt className="text-caption text-muted-foreground">Total</dt>
          <dd className="text-subsection">
            <AmountText value={closingFor(cycle, 'Total')} currency={currency} isMasked={masked} />
          </dd>
        </div>
        {FORECAST_BUCKETS.map(bucket => {
          const indicator = masked ? null : forecastIndicator(cycle, bucket, targetReachedOn)
          const committed = committedFor(cycle, bucket)
          const free = Math.round((cycle.closing[bucket] - committed) * 100) / 100
          return (
            <div key={bucket} className="min-w-0">
              <dt className="flex items-center gap-1 text-caption text-muted-foreground">
                {bucket}
                {indicator && <ForecastIndicatorIcon indicator={indicator} showIcon={showIndicators} />}
              </dt>
              <dd className="text-subsection">
                <AmountText value={cycle.closing[bucket]} currency={currency} isMasked={masked} />
                {!masked && committed > 0 && (
                  <span className={cn('block text-caption font-normal', free < 0 ? 'text-destructive' : 'text-muted-foreground')}>
                    <AmountText value={Math.abs(free)} currency={currency} /> {free < 0 ? 'short' : 'free'}
                  </span>
                )}
                {!masked && bucket === 'Stability' && owed > 0 && (
                  <span className="block text-caption font-normal text-muted-foreground"><AmountText value={owed} currency={currency} /> owed</span>
                )}
              </dd>
            </div>
          )
        })}
      </dl>

      {!masked && (
        <div className="col-span-2 -mx-2 -mb-1 flex items-center justify-end gap-1 @2xl:col-span-1 @2xl:col-start-2 @2xl:row-start-1 @2xl:my-0 @2xl:-mr-2 @2xl:ml-0">
          {lines.length === 0 ? (
            <p className="mr-auto flex min-h-11 items-center px-2 text-caption text-muted-foreground lg:min-h-9">No activity projected.</p>
          ) : (
            <Button variant="tertiary" size="sm" aria-haspopup="dialog" onClick={() => setOpen(true)} className="mr-auto px-2 text-muted-foreground">
              Activity · {lines.length}<span className="sr-only"> for {cycle.label}</span>
              {skippedCount > 0 && <Badge>{skippedCount} skipped</Badge>}
              <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
            </Button>
          )}
          {onAdjust && (
            <Button variant="tertiary" size="sm" onClick={onAdjust} aria-label={`Adjust ${cycle.label}`} className="px-2">
              <SlidersHorizontal className="size-4" aria-hidden="true" /> Adjust
            </Button>
          )}
        </div>
      )}
      {!masked && open && (
        <ForecastActivitySheet range={range} lines={lines} currency={currency} skippedBills={selectedSkippedBills}
          onToggleBill={onToggleBill} onClose={() => setOpen(false)} />
      )}
    </li>
  )
}

export function ForecastTimeline({
  cycles, currency, masked, targetReachedOn, showIndicators, skippedBills, selectedSkippedBills, onToggleBill, onAdjustCycle,
}: {
  cycles: ForecastCycle[]
  currency: string
  masked: boolean
  targetReachedOn: string | null
  showIndicators: boolean
  skippedBills: ForecastSkippedBill[]
  selectedSkippedBills: string[]
  onToggleBill: (billKey: string) => void
  /** Opens a what-if limited to one cycle's dates; omitted while no more what-ifs fit. */
  onAdjustCycle?: (cycle: ForecastCycle) => void
}) {
  const linesByCycle = useMemo(() => cycles.map(cycle => {
    if (masked) return []
    const lines = toTimelineLines(cycle.lines)
    for (const bill of skippedBills) {
      if (bill.date >= cycle.start && bill.date <= cycle.end) lines.push({ ...bill, kind: 'Bill' })
    }
    // Included and skipped bills arrive in separate arrays. Order ties by identity so
    // moving a bill between those arrays preserves its position and keyboard focus.
    return lines.sort((left, right) =>
      left.date.localeCompare(right.date) ||
      right.kind.localeCompare(left.kind) ||
      left.label.localeCompare(right.label) ||
      (left.sourceId ?? '').localeCompare(right.sourceId ?? ''))
  }), [cycles, masked, skippedBills])
  const skippedKeys = new Set(selectedSkippedBills)

  return (
    <Panel padding="none" className="@container overflow-hidden">
      <ol aria-label="Forecast by cycle" className="divide-y divide-border/60">
        {cycles.map((cycle, index) => (
          <ForecastCycleRow key={cycle.start} cycle={cycle} currency={currency} masked={masked}
            targetReachedOn={targetReachedOn} showIndicators={showIndicators} selectedSkippedBills={skippedKeys} onToggleBill={onToggleBill}
            lines={linesByCycle[index]} onAdjust={onAdjustCycle && (() => onAdjustCycle(cycle))} />
        ))}
      </ol>
    </Panel>
  )
}
