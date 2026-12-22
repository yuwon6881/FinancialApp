import { X } from 'lucide-react'
import type { ForecastLine } from '../../types'
import { formatForecastDate } from '../../lib/forecastScenario'
import { AmountText } from '../ui/AmountText'
import { BottomSheet } from '../ui/BottomSheet'
import { Button } from '../ui/Button'
import { IconButton } from '../ui/IconButton'

interface ForecastActivitySheetProps {
  range: string
  lines: ForecastLine[]
  currency: string
  skippedBills: ReadonlySet<string>
  onToggleBill: (billKey: string) => void
  onClose: () => void
}

/** Everything dated inside one cycle, with bills that can be left out of this forecast. */
export function ForecastActivitySheet({ range, lines, currency, skippedBills, onToggleBill, onClose }: ForecastActivitySheetProps) {
  return (
    <BottomSheet isOpen title="Cycle activity" description={range} onClose={onClose} maxWidthClassName="max-w-xl"
      headerActions={(
        <IconButton label="Close cycle activity" onClick={onClose}>
          <X className="size-4" aria-hidden="true" />
        </IconButton>
      )}>
      {lines.length === 0 ? (
        <p className="text-body text-muted-foreground">No activity projected.</p>
      ) : (
        <ul className="divide-y divide-border/60">
          {lines.map((line, index) => {
            const billKey = line.kind === 'Bill' ? line.sourceId : null
            const skipped = billKey !== null && skippedBills.has(billKey)
            return (
              <li key={billKey ?? index} className="flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1 py-1.5">
                <span className="mr-auto min-w-0 flex-[1_1_7rem]">
                  <span className="block wrap-anywhere text-body text-foreground">{line.label}</span>
                  <span className="block text-caption text-muted-foreground">
                    {formatForecastDate(line.date)} · {line.bucket ?? 'Split across buckets'}{skipped && ' · Skipped'}
                  </span>
                </span>
                <AmountText value={line.amount} currency={currency} signDisplay="always"
                  tone={skipped ? 'muted' : line.amount > 0 ? 'positive' : 'neutral'} className="text-body" />
                {billKey && (
                  <Button type="button" variant="tertiary" size="sm" className="min-w-28" onClick={() => onToggleBill(billKey)}
                    aria-label={`${skipped ? 'Include again:' : 'Skip'} ${line.label} on ${line.date} in this forecast`}>
                    {skipped ? 'Include again' : 'Skip'}
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </BottomSheet>
  )
}
