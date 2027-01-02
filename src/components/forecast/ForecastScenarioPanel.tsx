import { useState } from 'react'
import { Info, Plus, Undo2 } from 'lucide-react'
import type { CashFlowForecast, ForecastScenario, ForecastSkippedBill } from '../../types'
import {
  FORECAST_MAX_ITEMS,
  formatForecastDay,
  parseOptionalAmount,
  scenarioChangeRows,
  type ScenarioChangeRow,
} from '../../lib/forecastScenario'
import { cn } from '../../lib/utils'
import { Button } from '../ui/Button'
import { FormField } from '../ui/FormField'
import { IconButton } from '../ui/IconButton'
import { InteractiveCard } from '../ui/InteractiveCard'
import { SmartAmountInput } from '../ui/SmartAmountInput'
import { AmountText } from '../ui/AmountText'
import { Panel } from '../ui/Panel'
import { PillSwitch } from '../ui/PillSwitch'
import { FORECAST_INCOME_FIELD, FORECAST_SPENDING_FIELD } from './forecastFields'

interface AmountSuggestion {
  label: string
  value: number
}

function ScenarioAmount({ id, label, hint, value, suggestions, currency, onChange }: {
  id: string
  label: string
  hint?: string
  value: number | null
  /** Figures from the user's own records, offered while the field is blank and never filled in alone. */
  suggestions: AmountSuggestion[]
  currency: string
  onChange: (value: number | null) => void
}) {
  const [text, setText] = useState(value === null ? '' : String(value))
  const [focused, setFocused] = useState(false)
  const parsed = parseOptionalAmount(text)
  const isPendingExpression = focused && /[+\-×÷*/(]\s*$/.test(text.trim())
  const error = !isPendingExpression && text.trim() && parsed === null
    ? 'Enter an amount from 0 to 100,000,000.'
    : undefined

  return (
    <div className="min-w-0">
      <FormField id={id} label={label} hint={hint} error={error}>
        <SmartAmountInput
          value={text}
          placeholder="Optional"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={event => {
            const next = event.target.value
            setText(next)
            const amount = parseOptionalAmount(next)
            if (amount !== null || !next.trim()) onChange(amount)
          }}
        />
      </FormField>
      {suggestions.length > 0 && !text.trim() && (
        <div className="mt-2 flex flex-wrap gap-2">
          {suggestions.map(suggestion => (
            <Button key={suggestion.label} type="button" variant="secondary" size="sm" aria-label={`${label}: use ${suggestion.label.toLowerCase()}`}
              onClick={() => { setText(suggestion.value.toFixed(2)); onChange(suggestion.value) }}>
              {suggestion.label} · <AmountText value={suggestion.value} currency={currency} />
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}

interface ForecastScenarioPanelProps {
  scenario: ForecastScenario
  today: string
  horizonEnd: string | undefined
  currency: string
  masked: boolean
  /** Income recorded so far this cycle, when there is any. */
  incomeThisCycle: number | undefined
  /** What the cycle before this one came to. */
  lastCycle: CashFlowForecast['lastCycle']
  /** Everyday Essentials spending over a whole cycle at this cycle's pace. */
  everydaySpendingPace: number | null
  onIncomeChange: (value: number | null) => void
  onEverydaySpendingChange: (value: number | null) => void
  onAdd: () => void
  onEditItem: (id: string) => void
  onToggleItem: (id: string) => void
  /** Bills left out of this forecast: a change like any other, so it is listed with them. */
  skippedBills: ForecastSkippedBill[]
  onToggleBill: (billKey: string) => void
  onClear: () => void
  /** Omitted until there is a forecast to explain. */
  onShowIncluded?: () => void
}

/** One change: a tap opens it to edit or delete, and the switch leaves it out without losing it. */
function ChangeRow({ row, outside, currency, onEdit, onToggle }: {
  row: ScenarioChangeRow
  outside: boolean
  currency: string
  onEdit: () => void
  onToggle: () => void
}) {
  const detail = [formatForecastDay(row.date), row.detail, row.everyCycle && 'Every cycle', outside && 'Outside forecast dates']
  return (
    <li className="flex min-w-0 items-center gap-1 py-0.5">
      <InteractiveCard surface="plain" aria-haspopup="dialog" onClick={onEdit}
        className={cn('-ml-2 flex min-h-12 min-w-0 flex-1 flex-wrap items-center justify-end gap-x-3 rounded-control px-2 py-1.5 hover:bg-surface-2', row.off && 'opacity-60')}>
        <span className="mr-auto min-w-0 flex-[1_1_7rem]">
          <span className="block wrap-anywhere text-body text-foreground"><span className="sr-only">Edit </span>{row.label}</span>
          <span className="block text-caption text-muted-foreground">{detail.filter(Boolean).join(' · ')}</span>
        </span>
        <AmountText value={row.amount} currency={currency} signDisplay={row.isMove ? 'auto' : 'always'} hideCents={Number.isInteger(row.amount)}
          tone={row.off ? 'muted' : !row.isMove && row.amount > 0 ? 'positive' : 'neutral'} className="text-body" />
      </InteractiveCard>
      <PillSwitch checked={!row.off} ariaLabel={`Count ${row.label}`} onChange={onToggle} />
    </li>
  )
}

/** A bill left out of the forecast, with the button that counts it again. */
function SkippedRow({ bill, currency, onInclude }: { bill: ForecastSkippedBill; currency: string; onInclude: () => void }) {
  return (
    <li className="flex min-w-0 items-center gap-1 py-0.5">
      <span className="flex min-h-12 min-w-0 flex-1 flex-wrap items-center justify-end gap-x-3 py-1.5 pr-2">
        <span className="mr-auto min-w-0 flex-[1_1_7rem]">
          <span className="block wrap-anywhere text-body text-foreground">{bill.label}</span>
          <span className="block text-caption text-muted-foreground">{formatForecastDay(bill.date)} · Bill skipped</span>
        </span>
        <AmountText value={bill.amount} currency={currency} signDisplay="always" hideCents={Number.isInteger(bill.amount)} tone="muted" className="text-body line-through" />
      </span>
      <IconButton type="button" label={`Include ${bill.label} on ${bill.date} again`} tooltip="Count this bill again" onClick={onInclude}>
        <Undo2 className="size-4" aria-hidden="true" />
      </IconButton>
    </li>
  )
}

const suggest = (...options: [label: string, value: number | null | undefined][]): AmountSuggestion[] =>
  options.flatMap(([label, value]) => value ? [{ label, value }] : [])

export function ForecastScenarioPanel({
  scenario, today, horizonEnd, currency, masked, incomeThisCycle, lastCycle, everydaySpendingPace,
  onIncomeChange, onEverydaySpendingChange, onAdd, onEditItem, onToggleItem, skippedBills, onToggleBill, onClear, onShowIncluded,
}: ForecastScenarioPanelProps) {
  const atLimit = scenario.items.length >= FORECAST_MAX_ITEMS
  const hasChanges = scenario.items.length > 0 || skippedBills.length > 0

  if (masked) {
    return <Panel className="text-body text-muted-foreground">Amounts are hidden. Turn off Hide Sensitive to edit your assumptions.</Panel>
  }

  return (
    <Panel as="section" aria-labelledby="forecast-scenario-title" className="@container space-y-4">
      <div>
        <h2 id="forecast-scenario-title" className="text-section text-foreground">Assumptions</h2>
        <p className="mt-0.5 text-caption text-muted-foreground">Both count once a cycle, from the next one.</p>
      </div>

      <div className="grid items-start gap-4 @xl:grid-cols-2">
        <ScenarioAmount id={FORECAST_INCOME_FIELD} label="Income per cycle" value={scenario.incomePerCycle} currency={currency} onChange={onIncomeChange}
          suggestions={suggest(['This cycle', incomeThisCycle], ['Last cycle', lastCycle?.income])} />
        <ScenarioAmount id={FORECAST_SPENDING_FIELD} label="Everyday spending per cycle" value={scenario.everydaySpendingPerCycle} currency={currency}
          hint="Essentials only, without bills or loan instalments."
          onChange={onEverydaySpendingChange}
          suggestions={suggest(['This cycle’s pace', everydaySpendingPace], ['Last cycle', lastCycle?.everydaySpending])} />
      </div>

      <section aria-labelledby="forecast-what-ifs-title" className="border-t border-border pt-2">
        <div className="flex min-h-11 items-center justify-between gap-3 lg:min-h-9">
          <h3 id="forecast-what-ifs-title" className="text-subsection text-foreground">What-ifs</h3>
          {hasChanges && <Button type="button" variant="secondary" size="sm" onClick={onClear}>Clear all</Button>}
        </div>
        {hasChanges ? (
          <ul aria-label="What-if items" className="mt-1 divide-y divide-border/60">
            {scenarioChangeRows(scenario.items).map(row => (
              <ChangeRow key={row.id} row={row} currency={currency} onEdit={() => onEditItem(row.id)} onToggle={() => onToggleItem(row.id)}
                // One that repeats carries on from a first date that has passed.
                outside={(row.date < today && !row.everyCycle) || (horizonEnd !== undefined && row.date > horizonEnd)} />
            ))}
            {skippedBills.map(bill => bill.sourceId && (
              <SkippedRow key={bill.sourceId} bill={bill} currency={currency} onInclude={() => onToggleBill(bill.sourceId!)} />
            ))}
          </ul>
        ) : (
          <p className="text-body text-muted-foreground">Try a big purchase, extra income or moving money between categories.</p>
        )}
        {atLimit && <p className="mt-2 text-caption text-muted-foreground">Limit reached ({FORECAST_MAX_ITEMS} items).</p>}
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="secondary" size="sm" aria-haspopup="dialog" onClick={onShowIncluded} disabled={!onShowIncluded} className="mr-auto">
            <Info className="size-4" aria-hidden="true" /> What’s included
          </Button>
          <Button type="button" variant="primary" size="sm" aria-haspopup="dialog" onClick={onAdd} disabled={atLimit}>
            <Plus className="size-4" aria-hidden="true" /> Add what-if
          </Button>
        </div>
      </section>
    </Panel>
  )
}
