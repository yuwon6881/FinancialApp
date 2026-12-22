import { useState } from 'react'
import { X } from 'lucide-react'
import type { ForecastCycle, TodayPlanInsights } from '../types'
import { useAppPrefs } from '../contexts/AppContext'
import { clampCycles, FORECAST_CYCLE_OPTIONS, FORECAST_MAX_ITEMS, formatForecastRange } from '../lib/forecastScenario'
import { financialDate } from '../lib/financialDate'
import { everydaySpendingPace, isWaitingForPay, type ForecastFocus } from '../lib/forecastOutlook'
import { motionSafeScrollBehavior } from '../lib/motionPreference'
import { useForecastView } from './forecast/view/useForecastView'
import { ForecastCycles } from './forecast/ForecastCycles'
import { FORECAST_INCOME_FIELD, FORECAST_SPENDING_FIELD } from './forecast/forecastFields'
import { ForecastIncluded } from './forecast/ForecastIncluded'
import { ForecastOutlookPanel } from './forecast/ForecastOutlookPanel'
import { ForecastScenarioPanel } from './forecast/ForecastScenarioPanel'
import { ForecastWhatIfSheet } from './forecast/ForecastWhatIfSheet'
import { AlertBanner } from './ui/AlertBanner'
import { BottomSheet } from './ui/BottomSheet'
import { Button } from './ui/Button'
import { CustomSelect } from './ui/CustomSelect'
import { IconButton } from './ui/IconButton'
import { PageHeader } from './ui/PageHeader'
import { ForecastCyclesSkeleton, ForecastOutlookSkeleton } from './ui/skeletons/ForecastPageSkeleton'

interface ForecastViewProps {
  account: string
  /** This cycle's spending so far, behind the suggested everyday amount. */
  spendingInsights?: TodayPlanInsights
  cycleDay?: number
}

export function ForecastView({ account, spendingInsights, cycleDay = 1 }: ForecastViewProps) {
  const { currency, hideSensitive, maskPassiveFinancialFigures, sensitivePreferenceStatus } = useAppPrefs()
  const masked = hideSensitive || Boolean(maskPassiveFinancialFigures) || sensitivePreferenceStatus === 'pending'
  return <ForecastWorkspace key={JSON.stringify([account, currency])} account={account} currency={currency} masked={masked}
    spendingPace={everydaySpendingPace(spendingInsights, cycleDay)} />
}

function focusField(id: string) {
  const field = document.getElementById(id)
  field?.scrollIntoView({ block: 'center', behavior: motionSafeScrollBehavior() })
  field?.focus({ preventScroll: true })
}

function ForecastWorkspace({ account, currency, masked, spendingPace }: {
  account: string
  currency: string
  masked: boolean
  spendingPace: number | null
}) {
  const view = useForecastView(account, currency)
  const [focus, setFocus] = useState<ForecastFocus>('Total')
  const [includedOpen, setIncludedOpen] = useState(false)
  const [adjusting, setAdjusting] = useState<ForecastCycle | null>(null)
  const { scenario, forecast } = view
  const { incomePerCycle, items } = scenario
  const today = forecast?.today ?? financialDate()
  const projection = forecast?.forecast
  const currentEnd = projection?.cycles[0]?.isCurrent ? projection.cycles[0].end : undefined
  const waitingForPay = !masked && forecast !== null && items.length < FORECAST_MAX_ITEMS
    && isWaitingForPay(forecast, items.some(item => item.bucket === null && currentEnd !== undefined && item.date <= currentEnd))
  const latePay = waitingForPay && incomePerCycle ? incomePerCycle : null

  return (
    <div className="@container space-y-5 pb-8">
      <PageHeader
        title="Forecast"
        titleActionsAtEnd
        titleActions={<CustomSelect value={scenario.cycles} options={FORECAST_CYCLE_OPTIONS} ariaLabel="Cycles to forecast" align="right"
          onChange={value => view.setCycles(clampCycles(value))} />}
        description={<span role="note">Plan ahead without changing your records.</span>}
      />

      {view.error && (
        <AlertBanner variant="error">
          <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
            <span className="mr-auto">{view.error}{forecast && ' Showing the last forecast.'}</span>
            <Button type="button" variant="secondary" size="sm" onClick={view.retry}>Try again</Button>
          </span>
        </AlertBanner>
      )}

      {/* Phones read the answer, then each cycle, then what it assumes. Wide screens keep the
          assumptions beside both, so a change and its effect stay on screen together. */}
      <div className="grid min-w-0 items-start gap-5 @5xl:grid-cols-[minmax(0,1fr)_21rem] @5xl:gap-6">
        <div className="min-w-0 space-y-5 @5xl:space-y-6" aria-busy={view.isLoading}>
          {forecast && projection ? (
            <>
              <ForecastOutlookPanel key={masked ? 'hidden' : 'visible'} forecast={forecast} currency={currency} masked={masked}
                focus={focus} onFocusChange={setFocus} isUpdating={view.isLoading} latePay={latePay}
                onCountPay={() => view.addItems([{ id: crypto.randomUUID(), label: 'This cycle’s pay', date: today, amount: latePay ?? 0, bucket: null }])}
                onAddAmounts={() => focusField(projection.incomeKnown ? FORECAST_SPENDING_FIELD : FORECAST_INCOME_FIELD)} />
              <section aria-labelledby="forecast-cycles-title" className="space-y-3">
                <h2 id="forecast-cycles-title" className="text-section text-foreground">Cycle by cycle</h2>
                <ForecastCycles forecast={forecast} currency={currency} masked={masked} focus={focus}
                  skippedBills={scenario.skippedBills} onToggleBill={view.toggleBill}
                  onAdjust={items.length + 2 <= FORECAST_MAX_ITEMS ? setAdjusting : undefined} />
              </section>
            </>
          ) : !view.error && (
            <div role="status" aria-label="Loading forecast" className="space-y-5 @5xl:space-y-6"><ForecastOutlookSkeleton /><ForecastCyclesSkeleton /></div>
          )}
        </div>

        <div className="min-w-0 @5xl:sticky @5xl:top-6">
          <ForecastScenarioPanel
            key={masked ? 'hidden' : 'visible'}
            scenario={scenario}
            today={today}
            horizonEnd={projection?.cycles.at(-1)?.end}
            currency={currency}
            masked={masked}
            incomeThisCycle={forecast?.incomeThisCycle}
            everydaySpendingPace={spendingPace}
            onIncomeChange={view.setIncome}
            onEverydaySpendingChange={view.setEverydaySpending}
            onAddItems={view.addItems}
            onRemoveItem={view.removeItem}
            skippedBills={forecast?.skippedBills.filter(bill => bill.sourceId !== null && scenario.skippedBills.includes(bill.sourceId)) ?? []}
            onToggleBill={view.toggleBill}
            onClear={view.clear}
            onShowIncluded={forecast ? () => setIncludedOpen(true) : undefined}
          />
        </div>
      </div>
      {forecast && includedOpen && (
        <BottomSheet
          isOpen
          title="What’s included"
          onClose={() => setIncludedOpen(false)}
          maxWidthClassName="max-w-lg"
          headerActions={(
            <IconButton label="Close what’s included" onClick={() => setIncludedOpen(false)}>
              <X className="size-4" aria-hidden="true" />
            </IconButton>
          )}
        >
          <ForecastIncluded forecast={forecast} currency={currency} masked={masked} skippedCount={forecast.skippedBills.length} />
        </BottomSheet>
      )}
      {adjusting && !masked && (
        // A cycle's change may only fall inside that cycle, and never before today.
        <ForecastWhatIfSheet remainingSlots={FORECAST_MAX_ITEMS - items.length} key={adjusting.start} initialKind="move" currency={currency}
          range={{
            title: 'Adjust this cycle',
            description: formatForecastRange(adjusting.start, adjusting.end),
            min: adjusting.start > today ? adjusting.start : today,
            max: adjusting.end,
          }}
          onClose={() => setAdjusting(null)}
          onAddItems={added => { view.addItems(added); setAdjusting(null) }} />
      )}
    </div>
  )
}
