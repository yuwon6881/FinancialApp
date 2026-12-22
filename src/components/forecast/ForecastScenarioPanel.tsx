import { useState, type ReactNode } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { ForecastScenario, ForecastScenarioItem } from '../../types'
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
import { ForecastWhatIfSheet } from './ForecastWhatIfSheet'

interface AmountSuggestion {
  label: string
  value: number
}

function ScenarioAmount({ label, hint, value, suggestion, currency, onChange }: {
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
      <FormField label={label} hint={hint} error={error}>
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
  resetAction: ReactNode
}

export function ForecastScenarioPanel({
  scenario, today, horizonEnd, currency, masked, incomeThisCycle, everydaySpendingPace,
  onIncomeChange, onEverydaySpendingChange, onAddItems, onRemoveItem, resetAction,
}: ForecastScenarioPanelProps) {
  const [adding, setAdding] = useState(false)
  const atLimit = scenario.items.length >= FORECAST_MAX_ITEMS

  if (masked) {
    return <Panel className="text-body text-muted-foreground">Amounts are hidden. Turn off Hide Sensitive to edit your scenario.</Panel>
  }

  return (
    <Panel as="section" aria-labelledby="forecast-scenario-title" className="@container space-y-4">
      <div>
        <h2 id="forecast-scenario-title" className="text-section text-foreground">Scenario</h2>
        <p className="mt-1 text-caption text-muted-foreground">Both amounts apply once per cycle, starting next cycle.</p>
      </div>

      <div className="grid items-start gap-4 @lg:grid-cols-2">
        <ScenarioAmount label="Income per cycle" value={scenario.incomePerCycle} currency={currency} onChange={onIncomeChange}
          suggestion={incomeThisCycle ? { label: 'This cycle', value: incomeThisCycle } : null} />
        <ScenarioAmount label="Everyday spending per cycle" value={scenario.everydaySpendingPerCycle} currency={currency}
          hint="Enter your total Essentials spending for one budgeting cycle, excluding bills and loan instalments."
          onChange={onEverydaySpendingChange}
          suggestion={everydaySpendingPace ? { label: 'This cycle’s pace', value: everydaySpendingPace } : null} />
      </div>

      {scenario.items.length > 0 && (
        <ul aria-label="What-if items" className="divide-y divide-border/60 border-t border-border/60">
          {scenarioChangeRows(scenario.items).map(row => {
            const outsideForecast = row.date < today || (horizonEnd !== undefined && row.date > horizonEnd)
            return (
              <li key={row.id} className="flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1 py-1.5">
                <span className="mr-auto min-w-0 flex-[1_1_8rem]">
                  <span className="block wrap-anywhere text-body text-foreground">{row.label}</span>
                  <span className="block text-caption text-muted-foreground">
                    {formatForecastDate(row.date)} · {row.detail}{row.isAdjustment && ' · Adjustment'}{outsideForecast && ' · Outside forecast dates'}
                  </span>
                </span>
                <AmountText value={row.amount} currency={currency} signDisplay={row.isMove ? 'auto' : 'always'}
                  tone={!row.isMove && row.amount > 0 ? 'positive' : 'neutral'} className="text-body" />
                <IconButton type="button" label={`Remove ${row.label}`} onClick={() => onRemoveItem(row.id)}>
                  <Trash2 className="size-4" />
                </IconButton>
              </li>
            )
          })}
        </ul>
      )}

      <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1 border-t border-border/60 pt-3">
        {atLimit && <p className="mr-auto text-caption text-muted-foreground">Limit reached ({FORECAST_MAX_ITEMS} items).</p>}
        {resetAction}
        <Button type="button" variant="secondary" size="sm" onClick={() => setAdding(true)} disabled={atLimit}>
          <Plus className="size-4" aria-hidden="true" /> Add what-if
        </Button>
      </div>
      {adding && (
        <ForecastWhatIfSheet remainingSlots={FORECAST_MAX_ITEMS - scenario.items.length} range={{ title: 'Add a what-if', min: today, max: horizonEnd }} currency={currency}
          onClose={() => setAdding(false)} onAddItems={items => { onAddItems(items); setAdding(false) }} />
      )}
    </Panel>
  )
}
