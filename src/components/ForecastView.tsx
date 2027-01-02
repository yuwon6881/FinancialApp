import { useState } from 'react'
import { X } from 'lucide-react'
import type { ForecastCycle, TodayPlanInsights } from '../types'
import { useAppPrefs, useAppUi } from '../contexts/AppContext'
import {
  clampCycles, draftOfChange, FORECAST_CYCLE_OPTIONS, FORECAST_MAX_ITEMS, formatForecastRange, scenarioChangeSize,
} from '../lib/forecastScenario'
import { financialDate } from '../lib/financialDate'
import { everydaySpendingPace, isWaitingForPay, type ForecastFocus } from '../lib/forecastOutlook'
import { motionSafeScrollBehavior } from '../lib/motionPreference'
import { useForecastView } from './forecast/view/useForecastView'
import { ForecastCycles } from './forecast/ForecastCycles'
import { FORECAST_INCOME_FIELD, FORECAST_SPENDING_FIELD } from './forecast/forecastFields'
import { ForecastIncluded } from './forecast/ForecastIncluded'
import { ForecastOutlookPanel } from './forecast/ForecastOutlookPanel'
import { ForecastScenarioPanel } from './forecast/ForecastScenarioPanel'
import { ForecastWhatIfSheet, type WhatIfRequest } from './forecast/ForecastWhatIfSheet'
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

/** A what-if being written, and the cycle whose sheet it was opened from, if any. */
type OpenWhatIf = WhatIfRequest & { returnTo?: string }

function ForecastWorkspace({ account, currency, masked, spendingPace }: {
  account: string
  currency: string
  masked: boolean
  spendingPace: number | null
}) {
  const view = useForecastView(account, currency)
  const { showToast } = useAppUi()
  const [focus, setFocus] = useState<ForecastFocus>('Total')
  const [includedOpen, setIncludedOpen] = useState(false)
  const [openCycle, setOpenCycle] = useState<string | null>(null)
  const [whatIf, setWhatIf] = useState<OpenWhatIf | null>(null)
  const { scenario, forecast } = view
  const { incomePerCycle, items } = scenario
  const today = forecast?.today ?? financialDate()
  const projection = forecast?.forecast
  const horizonEnd = projection?.cycles.at(-1)?.end
  const currentEnd = projection?.cycles[0]?.isCurrent ? projection.cycles[0].end : undefined
  const hasRoomForMove = items.length + 2 <= FORECAST_MAX_ITEMS
  const waitingForPay = !masked && forecast !== null && items.length < FORECAST_MAX_ITEMS
    && isWaitingForPay(forecast, items.some(item => item.bucket === null && currentEnd !== undefined && item.date <= currentEnd))
  const latePay = waitingForPay && incomePerCycle ? incomePerCycle : null

  /** One sheet at a time: a what-if opened from a cycle takes that sheet's place, then gives it back. */
  const openWhatIf = (next: OpenWhatIf) => { setOpenCycle(null); setWhatIf(next) }
  const closeWhatIf = () => { setOpenCycle(whatIf?.returnTo ?? null); setWhatIf(null) }
  const editChange = (id: string, returnTo?: string) => {
    const initial = draftOfChange(items, id)
    if (initial) openWhatIf({ title: 'Edit what-if', min: today, max: horizonEnd, initial, editing: id, returnTo })
  }
  const offerUndo = (message: string, undo: () => void) =>
    showToast(message, undefined, 'info', { label: 'Undo', onAction: undo })
  const editing = whatIf?.editing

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

      {/* The answer, then what can be changed, then each cycle. Wide screens keep the changes beside
          both, so a change and its effect stay on screen together. */}
      <div className="grid min-w-0 items-start gap-5 @5xl:grid-cols-[minmax(0,1fr)_21rem] @5xl:grid-rows-[auto_1fr] @5xl:gap-6">
        {forecast && projection ? (
          <div className="min-w-0" aria-busy={view.isLoading}><ForecastOutlookPanel key={masked ? 'hidden' : 'visible'} forecast={forecast} currency={currency} masked={masked}
            focus={focus} onFocusChange={setFocus} isUpdating={view.isLoading} latePay={latePay}
            onCountPay={() => view.addItems([{ id: crypto.randomUUID(), label: 'This cycle’s pay', date: today, amount: latePay ?? 0, bucket: null }])}
            onAddAmounts={() => focusField(projection.incomeKnown ? FORECAST_SPENDING_FIELD : FORECAST_INCOME_FIELD)}
            onCover={hasRoomForMove ? move => openWhatIf({
              title: 'Cover the shortfall',
              min: today,
              max: horizonEnd,
              initial: { kind: 'move', bucket: move.from, toBucket: move.to, amount: move.amount.toFixed(2), date: move.date },
            }) : undefined} /></div>
        ) : !view.error && <div role="status" aria-label="Loading forecast"><ForecastOutlookSkeleton /></div>}

        <div className="min-w-0 @5xl:sticky @5xl:top-6 @5xl:col-start-2 @5xl:row-span-2 @5xl:row-start-1">
          <ForecastScenarioPanel
            key={masked ? 'hidden' : 'visible'}
            scenario={scenario}
            today={today}
            horizonEnd={horizonEnd}
            currency={currency}
            masked={masked}
            incomeThisCycle={forecast?.incomeThisCycle}
            lastCycle={forecast?.lastCycle}
            everydaySpendingPace={spendingPace}
            onIncomeChange={view.setIncome}
            onEverydaySpendingChange={view.setEverydaySpending}
            onAdd={() => openWhatIf({ title: 'Add a what-if', min: today, max: horizonEnd })}
            onEditItem={id => editChange(id)}
            onToggleItem={view.toggleItem}
            skippedBills={forecast?.skippedBills.filter(bill => bill.sourceId !== null && scenario.skippedBills.includes(bill.sourceId)) ?? []}
            onToggleBill={view.toggleBill}
            onClear={() => offerUndo('What-ifs cleared.', view.clear())}
            onShowIncluded={forecast ? () => setIncludedOpen(true) : undefined}
          />
        </div>

        {forecast && projection ? (
          <section aria-labelledby="forecast-cycles-title" aria-busy={view.isLoading} className="min-w-0 space-y-3">
            <h2 id="forecast-cycles-title" className="text-section text-foreground">Cycle by cycle</h2>
            <ForecastCycles forecast={forecast} currency={currency} masked={masked} focus={focus} isUpdating={view.isLoading}
              openStart={openCycle} onOpenChange={setOpenCycle} skippedBills={scenario.skippedBills} onToggleBill={view.toggleBill}
              changeIds={new Set(items.map(item => item.id))} onEditChange={(id, cycle) => editChange(id, cycle.start)}
              // A cycle's change may only fall inside that cycle, and never before today.
              onAdjust={hasRoomForMove ? (cycle: ForecastCycle) => openWhatIf({
                title: 'Adjust this cycle',
                description: formatForecastRange(cycle.start, cycle.end),
                min: cycle.start > today ? cycle.start : today,
                max: cycle.end,
                initial: { kind: 'move' },
                returnTo: cycle.start,
              }) : undefined} />
          </section>
        ) : !view.error && <ForecastCyclesSkeleton />}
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
      {whatIf && !masked && (
        <ForecastWhatIfSheet key={editing ?? whatIf.title} request={whatIf} currency={currency}
          remainingSlots={FORECAST_MAX_ITEMS - items.length + (editing ? scenarioChangeSize(items, editing) : 0)}
          onClose={closeWhatIf}
          onSubmit={lines => { if (editing) view.replaceItem(editing, lines); else view.addItems(lines); closeWhatIf() }}
          onDelete={editing ? () => { offerUndo(`${whatIf.initial?.label || 'What-if'} removed.`, view.removeItem(editing)); closeWhatIf() } : undefined} />
      )}
    </div>
  )
}
