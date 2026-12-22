import type { CashFlowForecast } from '../../types'
import { balanceNote, buildForecastOutlook, FORECAST_FOCUSES, type BalanceNote, type ForecastFocus } from '../../lib/forecastOutlook'
import { formatForecastDay } from '../../lib/forecastScenario'
import { cn } from '../../lib/utils'
import { AmountText } from '../ui/AmountText'
import { InteractiveCard } from '../ui/InteractiveCard'
import { focusColor } from './forecastColors'

function NoteText({ note, currency }: { note: BalanceNote; currency: string }) {
  switch (note.kind) {
    case 'below-zero': return note.on ? <>Goes below zero on {formatForecastDay(note.on)}</> : <>Still below zero</>
    case 'dips': return <>Dips below zero on {formatForecastDay(note.on)}</>
    case 'recovers': return <>Below zero until {formatForecastDay(note.on)}</>
    case 'short': return <><AmountText value={note.amount} currency={currency} hideCents /> short of commitments</>
    case 'target': return note.on ? <>Reaches target on {formatForecastDay(note.on)}</> : <>At its target</>
    case 'put-back': return <>All put back by {formatForecastDay(note.on)}</>
    case 'owed': return <><AmountText value={note.amount} currency={currency} hideCents /> still to put back</>
    case 'free': return <><AmountText value={note.amount} currency={currency} hideCents /> not committed</>
    case 'change': return note.amount === 0
      ? <>No change from today</>
      : <><AmountText value={note.amount} currency={currency} signDisplay="always" hideCents /> from today</>
  }
}

const PROBLEMS: readonly BalanceNote['kind'][] = ['below-zero', 'dips', 'recovers', 'short']

/** Where each balance ends up. Choosing one also puts it on the chart and in the list of cycles. */
export function ForecastBalanceList({ forecast, currency, masked, focus, onFocusChange }: {
  forecast: CashFlowForecast
  currency: string
  masked: boolean
  focus: ForecastFocus
  onFocusChange: (focus: ForecastFocus) => void
}) {
  return (
    <ul aria-label="Balances at the end" className="min-w-0 space-y-0.5">
      {FORECAST_FOCUSES.map(value => {
        const outlook = buildForecastOutlook(forecast.forecast.cycles, value)
        const note = masked ? null : balanceNote(forecast, value)
        if (!outlook) return null
        return (
          <li key={value}>
            <InteractiveCard surface="plain" aria-pressed={focus === value} onClick={() => onFocusChange(value)}
              className={cn('flex min-h-13 items-center gap-3 rounded-control px-3 py-1.5 hover:bg-surface-2 focus-visible:outline-offset-[-2px]',
                focus === value && 'bg-surface-2 ring-1 ring-inset ring-border dark:bg-surface-3')}>
              <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: focusColor(value) }} />
              <span className="min-w-0 flex-1">
                <span className="block text-label font-medium text-foreground">{value}</span>
                {note && (
                  <span className={cn('block text-caption', PROBLEMS.includes(note.kind) ? 'text-destructive' : 'text-muted-foreground')}>
                    <NoteText note={note} currency={currency} />
                  </span>
                )}
              </span>
              <AmountText value={outlook.closing} currency={currency} isMasked={masked} hideCents
                className={cn('shrink-0 text-subsection', !masked && outlook.closing < 0 ? 'text-destructive' : 'text-foreground')} />
            </InteractiveCard>
          </li>
        )
      })}
    </ul>
  )
}
