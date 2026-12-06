import { useState } from 'react'
import { Info, RotateCcw, X } from 'lucide-react'
import type { ForecastCycle } from '../types'
import { useAppPrefs } from '../contexts/AppContext'
import {
  FORECAST_MAX_ITEMS,
  formatForecastDate,
  formatForecastRange,
  hasScenarioAdjustments,
  hasWhatIfChanges,
} from '../lib/forecastScenario'
import { financialDate } from '../lib/financialDate'
import { useForecastView } from './forecast/view/useForecastView'
import { ForecastScenarioPanel } from './forecast/ForecastScenarioPanel'
import { ForecastTimeline } from './forecast/ForecastTimeline'
import { ForecastWhatIfSheet } from './forecast/ForecastWhatIfSheet'
import { AlertBanner } from './ui/AlertBanner'
import { AmountText } from './ui/AmountText'
import { BottomSheet } from './ui/BottomSheet'
import { Button } from './ui/Button'
import { IconButton } from './ui/IconButton'
import { PageContainer } from './ui/PageContainer'
import { PageHeader } from './ui/PageHeader'
import { ForecastCyclesSkeleton } from './ui/skeletons/ForecastPageSkeleton'

export function ForecastView({ account }: { account: string }) {
  const { currency, hideSensitive, maskPassiveFinancialFigures, sensitivePreferenceStatus } = useAppPrefs()
  const masked = hideSensitive || Boolean(maskPassiveFinancialFigures) || sensitivePreferenceStatus === 'pending'
  return <ForecastWorkspace key={JSON.stringify([account, currency])} account={account} currency={currency} masked={masked} />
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

function ForecastWorkspace({ account, currency, masked }: { account: string; currency: string; masked: boolean }) {
  const view = useForecastView(account, currency)
  const [assumptionsOpen, setAssumptionsOpen] = useState(false)
  const [adjusting, setAdjusting] = useState<ForecastCycle | null>(null)
  const { scenario, forecast } = view
  const today = forecast?.today ?? financialDate()
  const projection = forecast?.forecast

  return (
    <PageContainer className="max-w-6xl space-y-5 py-4 sm:py-6">
      <PageHeader
        title="Forecast"
        description={<span role="note">Plan ahead without changing your records.</span>}
      />

      <ForecastScenarioPanel
        key={masked ? 'hidden' : 'visible'}
        scenario={scenario}
        today={today}
        horizonEnd={projection?.cycles.at(-1)?.end}
        currency={currency}
        masked={masked}
        onCyclesChange={view.setCycles}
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

      {view.error && (
        <AlertBanner variant="error">
          <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
            <span className="mr-auto">{view.error}{forecast && ' Showing the last forecast.'}</span>
            <Button type="button" variant="secondary" size="sm" onClick={view.retry}>Try again</Button>
          </span>
        </AlertBanner>
      )}

      <section aria-labelledby="forecast-balances-title" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h2 id="forecast-balances-title" className="text-section text-foreground">End-of-cycle balances</h2>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <span role="status" className="text-caption text-muted-foreground">
              {view.isLoading && forecast ? 'Updating…' : ''}
            </span>
            {!masked && hasScenarioAdjustments(scenario) && (
              <Button type="button" variant="tertiary" size="sm" onClick={view.resetAdjustments}>
                <RotateCcw className="size-4" aria-hidden="true" /> Reset adjustments
              </Button>
            )}
            {forecast && projection && (
              <Button type="button" variant="tertiary" size="sm" aria-haspopup="dialog" onClick={() => setAssumptionsOpen(true)}>
                <Info className="size-4" aria-hidden="true" /> What’s included
              </Button>
            )}
          </div>
        </div>

        {projection && <MissingInputsNotice incomeKnown={projection.incomeKnown}
          everydaySpendingIncluded={projection.everydaySpendingIncluded} canEdit={!masked} />}

        <div aria-busy={view.isLoading}>
          {forecast && projection
            ? <ForecastTimeline key={masked ? 'hidden' : 'visible'} cycles={projection.cycles} currency={currency} masked={masked}
                targetReachedOn={projection.stabilityTargetReachedOn}
                skippedBills={forecast.skippedBills} selectedSkippedBills={scenario.skippedBills} onToggleBill={view.toggleBill}
                onAdjustCycle={scenario.items.length + 2 <= FORECAST_MAX_ITEMS ? setAdjusting : undefined} />
            : !view.error && <div role="status" aria-label="Loading forecast"><ForecastCyclesSkeleton /></div>}
        </div>
      </section>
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
          <ul className="list-disc space-y-2 pb-1 pl-5 text-body text-muted-foreground">
            <li>Unpaid bills and loan instalments are included. Overdue amounts count today. Paused bills are excluded.</li>
            <li>Each loan stops once it’s repaid, and an interest-only loan’s remaining balance is due with its last instalment.</li>
            <li>Starting next cycle, income follows your allocation settings and everyday spending comes out of Essentials once per cycle.</li>
            <li>Stability repayment instalments are excluded.</li>
            {forecast.stabilityTarget > 0 && !masked && (
              <li>
                Stability’s target is <AmountText value={forecast.stabilityTarget} currency={currency} />.
                {projection.stabilityTargetReachedOn && <> It’s first projected to reach that on {formatForecastDate(projection.stabilityTargetReachedOn)}.</>}
              </li>
            )}
          </ul>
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
    </PageContainer>
  )
}
