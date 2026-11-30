import { useEffect, useMemo, useRef, useState } from 'react'
import type { InvestmentPortfolio } from '../../../types'
import { formatCurrencyVal } from '../../../lib/utils'
import { getInvestmentGroups, hasActiveTargets } from '../../../lib/investmentGroups'
import { buildForecastModel, type ForecastGroupAssumption } from '../../../lib/investmentForecast'
import { ForecastGroupAssumptions } from './ForecastGroupAssumptions'
import { BottomSheet } from '../../ui/BottomSheet'
import { LineChart } from 'lucide-react'
import { ForecastControls } from './ForecastControls'
import { ForecastSummary } from './ForecastSummary'
import { ForecastTargetSection } from './ForecastTargetSection'
import { InvestmentForecastChart } from './InvestmentForecastChart'
import { useInvestmentForecastView } from './useInvestmentForecastView'
import { InvestmentToolRow } from '../InvestmentToolRow'

const mask = '••••'

function percentage(value: number) {
  return `${(value * 100).toFixed(1)}%`
}

interface InvestmentForecastPanelProps {
  portfolio: InvestmentPortfolio
  masked: boolean
}

export function InvestmentForecastPanel(props: InvestmentForecastPanelProps) {
  const plan = props.portfolio.allocation.plan
  if (!hasActiveTargets(plan)) {
    return (
      <InvestmentToolRow icon={<LineChart className="size-4" />} title="Investment forecast" titleId="forecast-title"
        subtitle="Set portfolio targets for your investment groups to use this forecast." />
    )
  }
  return <AvailableInvestmentForecast {...props} />
}

function AvailableInvestmentForecast({ portfolio, masked }: InvestmentForecastPanelProps) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const initialFocusRef = useRef<HTMLDivElement>(null)
  const [isOpen, setIsOpen] = useState(false)
  // The 10,000-path model is only worth building once the panel is close to view.
  const [nearViewport, setNearViewport] = useState(false)
  const [overrides, setOverrides] = useState<ReadonlyMap<string, ForecastGroupAssumption>>(() => new Map())
  const plan = portfolio.allocation.plan
  const model = useMemo(() => buildForecastModel(plan, overrides), [plan, overrides])
  const view = useInvestmentForecastView(portfolio, model, nearViewport || isOpen)
  const { forecast } = view

  useEffect(() => {
    const element = triggerRef.current
    if (!element) return
    if (typeof IntersectionObserver === 'undefined') {
      setNearViewport(true)
      return
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setNearViewport(true)
        observer.disconnect()
      }
    }, { rootMargin: '600px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [view.startValue])

  const money = (value: number) => masked ? mask : formatCurrencyVal(value, portfolio.appCurrency)
  const calculatedMoney = (value: number | undefined) => value === undefined ? 'Calculating…' : money(value)

  if (view.startValue <= 0 && !isOpen) {
    return (
      <InvestmentToolRow
        icon={<LineChart className="size-4" />}
        title="Investment forecast"
        titleId="forecast-title"
        subtitle="A complete current portfolio value is needed to calculate this."
      />
    )
  }

  if (!model && masked) {
    return <InvestmentToolRow icon={<LineChart className="size-4" />} title="Investment forecast"
      titleId="forecast-title" subtitle="Unhide balances to enter forecast assumptions." />
  }

  return (
    <>
      <InvestmentToolRow
        ref={triggerRef}
        icon={<LineChart className="size-4" />}
        title="Investment forecast"
        titleId="forecast-title"
        subtitle={model ? 'Where today’s portfolio and a monthly amount could go' : 'Enter assumptions for your investment groups'}
        onClick={() => setIsOpen(true)}
        expanded={isOpen}
      />

      <BottomSheet
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title="Investment forecast"
        maxWidthClassName="max-w-4xl"
        initialFocusRef={initialFocusRef}
      >
        <div ref={initialFocusRef} tabIndex={-1} className="min-w-0 outline-none">
          {!masked && (
            <details className="mb-3 rounded-control inset-group p-3" open={!model || undefined}>
              <summary className="cursor-pointer text-label font-medium text-foreground">Forecast assumptions</summary>
              <ForecastGroupAssumptions groups={getInvestmentGroups(plan)} overrides={overrides} onApply={setOverrides} />
            </details>
          )}
          {isOpen && view.startValue <= 0 && (
            <p role="status" className="mt-3 text-caption text-muted-foreground">Waiting for a complete current portfolio value.</p>
          )}
          {model && view.startValue > 0 && <>
            <ForecastSummary
              years={view.years}
              ending={view.displayedEnding}
              lower={view.displayedLower}
              upper={view.displayedUpper}
              startValue={view.startValue}
              futureContributions={view.displayedFutureContributions}
              growth={view.displayedGrowth}
              todayMoney={view.todayMoney}
              money={calculatedMoney}
            />

            <div className="mt-5">
              <ForecastControls
                years={view.years}
                onYearsChange={view.setYears}
                monthlyContribution={view.monthlyContribution}
                onMonthlyContributionChange={view.setMonthlyContribution}
                contributionMax={view.contributionMax}
                contributionStep={view.contributionStep}
                todayMoney={view.todayMoney}
                onTodayMoneyChange={view.setTodayMoney}
                inflationPercent={view.inflationPercent}
                onInflationPercentChange={view.setInflationPercent}
                masked={masked}
                money={money}
              />
            </div>

            {forecast.error ? (
              <p role="alert" className="mt-5 rounded-control bg-destructive/8 p-3 text-caption text-destructive">{forecast.error}</p>
            ) : view.displayedPoints.length > 0 ? (
              <InvestmentForecastChart points={view.displayedPoints} target={view.displayedTarget} currency={portfolio.appCurrency} masked={masked} />
            ) : (
              <div role="status" className="mt-5 flex h-48 items-center justify-center text-caption text-muted-foreground">Preparing possible paths…</div>
            )}

            <ForecastTargetSection
              target={view.displayedTarget}
              onAdd={view.addTarget}
              onRemove={view.removeTarget}
              onChange={view.setDisplayedTarget}
              targetMax={view.targetMax}
              targetStep={view.targetStep}
              years={view.years}
              targetChance={forecast.result?.targetChance}
              requiredContribution={forecast.result ? view.requiredContribution : undefined}
              maxMonthlyContribution={view.contributionMax}
              onUseRequiredAmount={view.tryRequiredAmount}
              isCalculating={!forecast.result}
              masked={masked}
              money={money}
            />

            <details className="mt-3 rounded-control inset-group p-3">
              <summary className="cursor-pointer text-label font-medium text-foreground">How this forecast was worked out</summary>
              <div className="mt-3 space-y-2 text-caption leading-relaxed text-muted-foreground">
                <p>It tests 10,000 outcomes using your plan.{!masked && (
                  <> The model uses {percentage(model.annualReturn)} average annual growth and about {percentage(model.annualVolatility)} annual variation.</>
                )}</p>
                <p>The model weights each group’s assumptions by your portfolio targets and adds deposits at month-end.</p>
                <p>Results are hypothetical, not guaranteed, and exclude future tax, expenses, and exchange-rate changes.</p>
                {forecast.initializationMs !== null && <p className="sr-only">The forecast paths were prepared in {Math.round(forecast.initializationMs)} milliseconds.</p>}
              </div>
            </details>
          </>}
        </div>
      </BottomSheet>
    </>
  )
}
