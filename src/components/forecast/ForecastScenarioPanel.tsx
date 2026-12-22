import { useState, type ReactNode } from 'react'
import { Info, Plus, Trash2 } from 'lucide-react'
import type { ForecastScenario, ForecastScenarioItem, ForecastSkippedBill } from '../../types'
import {
  FORECAST_MAX_ITEMS,
  formatForecastDate,
  scenarioChangeRows,
  parseOptionalAmount,
} from '../../lib/forecastScenario'
import { Button } from '../ui/Button'
import { FormField } from '../ui/FormField'
import { IconButton } from '../ui/IconButton'
import { SmartAmountInput } from '../ui/SmartAmountInput'
import { AmountText } from '../ui/AmountText'
import { Panel } from '../ui/Panel'
import { FORECAST_INCOME_FIELD, FORECAST_SPENDING_FIELD } from './forecastFields'
import { ForecastWhatIfSheet } from './ForecastWhatIfSheet'

interface AmountSuggestion {
  label: string
  value: number
}

function ScenarioAmount({ id, label, hint, value, suggestion, currency, onChange }: {
  id: string
  label: string
  hint?: string
  value: number | null
  /** A figure from the user's own records, offered while the field is blank and never filled in alone. */
  suggestion?: AmountSuggestion | null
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
      {suggestion && !text.trim() && (
        <Button type="button" variant="secondary" size="sm" className="mt-2" aria-label={`${label}: use ${suggestion.label.toLowerCase()}`}
          onClick={() => { setText(suggestion.value.toFixed(2)); onChange(suggestion.value) }}>
          {suggestion.label} · <AmountText value={suggestion.value} currency={currency} />
        </Button>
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
  /** Everyday Essentials spending over a whole cycle at this cycle's pace. */
  everydaySpendingPace: number | null
  onIncomeChange: (value: number | null) => void
  onEverydaySpendingChange: (value: number | null) => void
  onAddItems: (items: ForecastScenarioItem[]) => void
  onRemoveItem: (id: string) => void
  /** Bills left out of this forecast: a change like any other, so it is listed with them. */
  skippedBills: ForecastSkippedBill[]
  onToggleBill: (billKey: string) => void
  onClear: () => void
  /** Omitted until there is a forecast to explain. */
  onShowIncluded?: () => void
}

/** One change to the forecast, with the button that takes it out again. */
function ChangeRow({ label, detail, amount, removeLabel, onRemove }: {
  label: string
  detail: string
  amount: ReactNode
  removeLabel: string
  onRemove: () => void
}) {
  return (
    <li className="flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1 py-1.5">
      <span className="mr-auto min-w-0 flex-[1_1_8rem]">
        <span className="block wrap-anywhere text-body text-foreground">{label}</span>
        <span className="block text-caption text-muted-foreground">{detail}</span>
      </span>
      {amount}
      <IconButton type="button" label={removeLabel} onClick={onRemove}>
        <Trash2 className="size-4" />
      </IconButton>
    </li>
  )
}

export function ForecastScenarioPanel({
  scenario, today, horizonEnd, currency, masked, incomeThisCycle, everydaySpendingPace,
  onIncomeChange, onEverydaySpendingChange, onAddItems, onRemoveItem, skippedBills, onToggleBill, onClear, onShowIncluded,
}: ForecastScenarioPanelProps) {
  const [adding, setAdding] = useState(false)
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

      <div className="grid items-start gap-4 @lg:grid-cols-2">
        <ScenarioAmount id={FORECAST_INCOME_FIELD} label="Income per cycle" value={scenario.incomePerCycle} currency={currency} onChange={onIncomeChange}
          suggestion={incomeThisCycle ? { label: 'This cycle', value: incomeThisCycle } : null} />
        <ScenarioAmount id={FORECAST_SPENDING_FIELD} label="Everyday spending per cycle" value={scenario.everydaySpendingPerCycle} currency={currency}
          hint="Essentials only, without bills or loan instalments."
          onChange={onEverydaySpendingChange}
          suggestion={everydaySpendingPace ? { label: 'This cycle’s pace', value: everydaySpendingPace } : null} />
      </div>

      <section aria-labelledby="forecast-what-ifs-title" className="border-t border-border pt-2">
        <div className="flex min-h-11 items-center justify-between gap-3 lg:min-h-9">
          <h3 id="forecast-what-ifs-title" className="text-subsection text-foreground">What-ifs</h3>
          {hasChanges && <Button type="button" variant="tertiary" size="sm" className="-mr-3.5" onClick={onClear}>Clear all</Button>}
        </div>
        {hasChanges ? (
          <ul aria-label="What-if items" className="divide-y divide-border/60">
            {scenarioChangeRows(scenario.items).map(row => {
              const outsideForecast = row.date < today || (horizonEnd !== undefined && row.date > horizonEnd)
              return (
                <ChangeRow key={row.id} label={row.label} removeLabel={`Remove ${row.label}`} onRemove={() => onRemoveItem(row.id)}
                  detail={`${formatForecastDate(row.date)} · ${row.detail}${outsideForecast ? ' · Outside forecast dates' : ''}`}
                  amount={<AmountText value={row.amount} currency={currency} signDisplay={row.isMove ? 'auto' : 'always'}
                    tone={!row.isMove && row.amount > 0 ? 'positive' : 'neutral'} className="text-body" />} />
              )
            })}
            {skippedBills.map(({ sourceId, label, date, amount }) => sourceId && (
              <ChangeRow key={sourceId} label={label} detail={`${formatForecastDate(date)} · Skipped`} removeLabel={`Include ${label} on ${date} again`}
                onRemove={() => onToggleBill(sourceId)}
                amount={<AmountText value={amount} currency={currency} signDisplay="always" tone="muted" className="text-body line-through" />} />
            ))}
          </ul>
        ) : (
          <p className="text-body text-muted-foreground">Try a big purchase, extra income or moving money between categories.</p>
        )}
        {atLimit && <p className="mt-2 text-caption text-muted-foreground">Limit reached ({FORECAST_MAX_ITEMS} items).</p>}
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="tertiary" size="sm" aria-haspopup="dialog" onClick={onShowIncluded} disabled={!onShowIncluded} className="-ml-3.5 mr-auto text-muted-foreground">
            <Info className="size-4" aria-hidden="true" /> What’s included
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => setAdding(true)} disabled={atLimit}>
            <Plus className="size-4" aria-hidden="true" /> Add what-if
          </Button>
        </div>
      </section>
      {adding && (
        <ForecastWhatIfSheet remainingSlots={FORECAST_MAX_ITEMS - scenario.items.length} range={{ title: 'Add a what-if', min: today, max: horizonEnd }} currency={currency}
          onClose={() => setAdding(false)} onAddItems={items => { onAddItems(items); setAdding(false) }} />
      )}
    </Panel>
  )
}
