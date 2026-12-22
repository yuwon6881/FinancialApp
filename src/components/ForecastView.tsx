import { useState } from 'react'
import { RotateCcw, X } from 'lucide-react'
import type { ForecastCycle, ForecastScenarioItem, TodayPlanInsights } from '../types'
import { useAppPrefs } from '../contexts/AppContext'
import {
  FORECAST_MAX_ITEMS,
  formatForecastRange,
  hasScenarioAdjustments,
  hasWhatIfChanges,
} from '../lib/forecastScenario'
import { financialDate } from '../lib/financialDate'
import { everydaySpendingPace, isWaitingForPay } from '../lib/forecastOutlook'
import { formatCurrencyVal } from '../lib/utils'
import { useForecastView } from './forecast/view/useForecastView'
import { ForecastAssumptions } from './forecast/ForecastAssumptions'
import { useForecastIndicatorPref } from './forecast/view/useForecastIndicatorPref'
import { ForecastOutlookPanel } from './forecast/ForecastOutlookPanel'
import { ForecastScenarioPanel } from './forecast/ForecastScenarioPanel'
import { ForecastTimeline } from './forecast/ForecastTimeline'
import { ForecastWhatIfSheet } from './forecast/ForecastWhatIfSheet'
import { AlertBanner } from './ui/AlertBanner'
import { BottomSheet } from './ui/BottomSheet'
import { Button } from './ui/Button'
import { IconButton } from './ui/IconButton'
import { PageHeader } from './ui/PageHeader'
import { PillSwitch } from './ui/PillSwitch'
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

/** Blank income or spending is unknown, not zero, so the balances must say what they leave out. */
function MissingInputsNotice({ incomeKnown, everydaySpendingIncluded, canEdit }: {
  incomeKnown: boolean
  everydaySpendingIncluded: boolean
  canEdit: boolean
}) {
  if (incomeKnown && everydaySpendingIncluded) return null
  const message = !incomeKnown && !everydaySpendingIncluded
    ? 'Income and everyday spending aren’t included, so later cycles show only bills and what-ifs.'
    : !incomeKnown
      ? 'Income isn’t included, so later cycles receive no salary.'
      : 'Everyday spending isn’t included, so later cycles take out only bills and what-ifs.'
  return (
    <AlertBanner variant="info">
      {message}{canEdit && ' Add the missing amounts under Scenario to project them.'}
    </AlertBanner>
  )
}

/** A forecast that starts before payday would otherwise look one salary short without saying why. */
function WaitingForPayNotice({ amount, currency, onAdd }: { amount: number; currency: string; onAdd: () => void }) {
  return (
    <AlertBanner variant="info">
      <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
        <span className="mr-auto">This cycle’s pay isn’t recorded yet, so it isn’t counted.</span>
        <Button type="button" variant="secondary" size="sm" onClick={onAdd}>Count {formatCurrencyVal(amount, currency)} this cycle</Button>
      </span>
    </AlertBanner>
  )
}

function ForecastWorkspace({ account, currency, masked, spendingPace }: {
  account: string
  currency: string
  masked: boolean
  spendingPace: number | null
}) {
  const view = useForecastView(account, currency)
  const [assumptionsOpen, setAssumptionsOpen] = useState(false)
  const [showIndicators, setShowIndicators] = useForecastIndicatorPref(account)
  const [adjusting, setAdjusting] = useState<ForecastCycle | null>(null)
  const { scenario, forecast } = view
  const today = forecast?.today ?? financialDate()
  const projection = forecast?.forecast
  const currentEnd = projection?.cycles[0]?.isCurrent ? projection.cycles[0].end : undefined
  const waitingForPay = !masked && forecast !== null && scenario.incomePerCycle !== null && scenario.incomePerCycle > 0
    && scenario.items.length < FORECAST_MAX_ITEMS
    && isWaitingForPay(forecast, scenario.items.some(item => item.bucket === null && currentEnd !== undefined && item.date <= currentEnd))
  const countPayNow = () => {
    const pay: ForecastScenarioItem = {
      id: crypto.randomUUID(), label: 'This cycle’s pay', date: today, amount: scenario.incomePerCycle ?? 0, bucket: null,
    }
    view.addItems([pay])
  }

  return (
    <div className="@container space-y-5 pb-8">
      <PageHeader
        title="Forecast"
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

      {projection && <MissingInputsNotice incomeKnown={projection.incomeKnown}
        everydaySpendingIncluded={projection.everydaySpendingIncluded} canEdit={!masked} />}
      {waitingForPay && <WaitingForPayNotice amount={scenario.incomePerCycle ?? 0} currency={currency} onAdd={countPayNow} />}

      {/* Phones read the answer, then what it assumes, then each cycle. Wide screens keep the
          scenario beside both, so a change and its effect stay on screen together. */}
      <div className="grid min-w-0 items-start gap-5 @5xl:grid-cols-[minmax(0,1fr)_22rem] @5xl:grid-rows-[auto_1fr] @5xl:gap-6">
        <div className="min-w-0" aria-busy={view.isLoading}>
          {forecast && projection
            ? <ForecastOutlookPanel key={masked ? 'hidden' : 'visible'} forecast={forecast} currency={currency} masked={masked}
                cycles={scenario.cycles} onCyclesChange={view.setCycles} isUpdating={view.isLoading} onShowIncluded={() => setAssumptionsOpen(true)} />
            : !view.error && <div role="status" aria-label="Loading forecast"><ForecastOutlookSkeleton /></div>}
        </div>

        <div className="min-w-0 @5xl:sticky @5xl:top-6 @5xl:col-start-2 @5xl:row-span-2 @5xl:row-start-1">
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
            resetAction={!masked && hasWhatIfChanges(scenario) && (
              <Button type="button" variant="tertiary" size="sm" onClick={view.reset}>
                <RotateCcw className="size-4" aria-hidden="true" /> Reset what-ifs
              </Button>
            )}
          />
        </div>

        <section aria-labelledby="forecast-balances-title" className="min-w-0 space-y-3">
          <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 lg:min-h-9">
            <h2 id="forecast-balances-title" className="text-section text-foreground">End-of-cycle balances</h2>
            <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
              {!masked && hasScenarioAdjustments(scenario) && (
                <Button type="button" variant="tertiary" size="sm" onClick={view.resetAdjustments}>
                  <RotateCcw className="size-4" aria-hidden="true" /> Reset adjustments
                </Button>
              )}
              {!masked && projection && (
                <span className="inline-flex items-center gap-1 text-caption text-muted-foreground">
                  Markers
                  <PillSwitch checked={showIndicators} onChange={setShowIndicators} ariaLabel="Show markers beside categories" />
                </span>
              )}
            </div>
          </div>
          <div aria-busy={view.isLoading}>
            {forecast && projection
              ? <ForecastTimeline key={masked ? 'hidden' : 'visible'} cycles={projection.cycles} currency={currency} masked={masked}
                  targetReachedOn={projection.stabilityTargetReachedOn} showIndicators={showIndicators}
                  skippedBills={forecast.skippedBills} selectedSkippedBills={scenario.skippedBills} onToggleBill={view.toggleBill}
                  onAdjustCycle={scenario.items.length + 2 <= FORECAST_MAX_ITEMS ? setAdjusting : undefined} />
              : !view.error && <ForecastCyclesSkeleton />}
          </div>
        </section>
      </div>
      {forecast && projection && assumptionsOpen && (
        <BottomSheet
          isOpen
          title="What’s included"
          onClose={() => setAssumptionsOpen(false)}
          maxWidthClassName="max-w-lg"
          headerActions={(
            <IconButton label="Close what’s included" onClick={() => setAssumptionsOpen(false)}>
              <X className="size-4" aria-hidden="true" />
            </IconButton>
          )}
        >
          <ForecastAssumptions forecast={forecast} currency={currency} masked={masked} skippedCount={forecast.skippedBills.length} />
        </BottomSheet>
      )}
      {adjusting && !masked && (
        // A cycle's change may only fall inside that cycle, and never before today.
        <ForecastWhatIfSheet remainingSlots={FORECAST_MAX_ITEMS - scenario.items.length} key={adjusting.start} initialKind="move" currency={currency}
          range={{
            title: `Adjust ${adjusting.label}`,
            description: formatForecastRange(adjusting.start, adjusting.end),
            min: adjusting.start > today ? adjusting.start : today,
            max: adjusting.end,
          }}
          onClose={() => setAdjusting(null)}
          onAddItems={items => { view.addAdjustments(items); setAdjusting(null) }} />
      )}
    </div>
  )
}
