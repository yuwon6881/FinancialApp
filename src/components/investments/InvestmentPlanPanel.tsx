import { useMemo, useState } from 'react'
import { ArrowRight, Circle, Settings2 } from 'lucide-react'
import type { AppTab, InvestmentAllocationOverview, InvestmentAllocationStatus, InvestmentPortfolio } from '../../types'
import { Button } from '../ui/Button'
import { Badge, type BadgeTone } from '../ui/Badge'
import { InfoHint } from '../ui/InfoHint'
import { SegmentedMeter } from '../ui/SegmentedMeter'
import { cn, formatCurrencyVal } from '../../lib/utils'
import {
  allocationStatusLabel,
  buildSleeveIndex,
  roundSharesToTenth,
  UNASSIGNED_SLEEVE_KEY,
  UNASSIGNED_SLEEVE_LABEL,
} from '../../lib/investmentAllocation'
import { breakdownBySleeve } from '../../lib/investmentSleeveBreakdown'
import { getInvestmentGroups, groupingEnabled, hasActiveGroups, hasActiveTargets, investmentGroupColor } from '../../lib/investmentGroups'
import { hasOnlyManualUnpricedHoldings } from '../../lib/investmentMarketValue'
import { SleeveCard } from './SleeveCard'
import { InvestmentMovementPlanner } from './InvestmentMovementPlanner'
import { panelClass } from '../ui/panelStyles'
import type { AppNavigationOptions } from '../../lib/appLocation'

const STATUS_TONES: Record<InvestmentAllocationStatus, BadgeTone> = {
  NotStarted: 'neutral',
  Incomplete: 'warning',
  OnTrack: 'success',
  Watch: 'warning',
  Alert: 'urgent',
}

const UNSORTED_COLOR = 'var(--muted-foreground)'
/** A checklist longer than this hides the rest behind "Show all": nine lines of setup was a wall. */
const CHECKLIST_PREVIEW = 3

export function InvestmentPlanPanel({
  allocation,
  holdings,
  instruments,
  fxRates = [],
  masked,
  onNavigate,
}: {
  allocation: InvestmentAllocationOverview
  holdings: InvestmentPortfolio['holdings']
  instruments: InvestmentPortfolio['instruments']
  fxRates?: InvestmentPortfolio['planFxRates']
  /** Retained for callers during the portfolio contract transition; native ETF rates are used. */
  reference?: { currency: string; rate: number }
  masked: boolean
  onNavigate: (tab: AppTab, options?: AppNavigationOptions) => void
}) {
  const [showAllSteps, setShowAllSteps] = useState(false)
  const currency = allocation.appCurrency

  const money = (value?: number) => value === undefined
    ? 'Incomplete'
    : masked ? '••••' : formatCurrencyVal(value, currency)
  const configure = () => {
    onNavigate('settings', { search: { section: 'investment-plan' } })
  }
  const showGuidance = allocation.incompleteReasons.length > 0
  const classificationIncomplete = allocation.status === 'Incomplete'
  const showTargets = hasActiveTargets(allocation.plan)
  // Grouped once here, not per row — every row needs a different slice of the
  // same single pass over the holdings.
  const constituentsBySleeve = useMemo(
    () => breakdownBySleeve(holdings, buildSleeveIndex(instruments, getInvestmentGroups(allocation.plan))),
    [holdings, instruments, allocation.plan],
  )
  const unassigned = constituentsBySleeve.get(UNASSIGNED_SLEEVE_KEY) ?? []
  const unassignedValue = unassigned.every(holding => holding.valueApp != null)
    ? unassigned.reduce((sum, holding) => sum + holding.valueApp!, 0)
    : undefined
  const steps = showAllSteps ? allocation.incompleteReasons : allocation.incompleteReasons.slice(0, CHECKLIST_PREVIEW)
  const hiddenSteps = allocation.incompleteReasons.length - steps.length
  const actualKnown = allocation.sleeves.some(sleeve => sleeve.currentPercentage !== undefined)
  // Without a current mix, say what is actually missing: money, sorting, or prices.
  const valuesKnown = holdings.every(holding => holding.valueApp != null) &&
    allocation.sleeves.every(sleeve => sleeve.value != null)
  const manualOnlyUnpriced = hasOnlyManualUnpricedHoldings(holdings, instruments)
  let mixUnavailable = manualOnlyUnpriced ? 'No live price (manual)' : 'Waiting on prices'
  if (valuesKnown) {
    if (holdings.length === 0) mixUnavailable = 'Nothing invested yet'
    else if (unassigned.length > 0) mixUnavailable = 'Sort every holding into a group to see your mix'
    else mixUnavailable = 'No positive value to show in the mix'
  }
  const allCurrentPercentagesKnown =allocation.sleeves.every(sleeve => sleeve.currentPercentage !== undefined)
  const shown = allCurrentPercentagesKnown && unassigned.length === 0
    ? roundSharesToTenth(allocation.sleeves.map(s => s.currentPercentage!))
    : null
  const displayShare = (index: number): string => {
    if (shown) return shown[index].toFixed(1)
    const sleeve = allocation.sleeves[index]
    return sleeve?.currentPercentage !== undefined ? sleeve.currentPercentage.toFixed(1) : 'unknown'
  }

  if (!hasActiveGroups(allocation.plan)) {
    return (
      <section aria-labelledby="investment-plan-heading" className={cn(panelClass, 'flex flex-wrap items-center justify-between gap-3 p-5 sm:p-6')}>
        <div className="min-w-0">
          <h2 id="investment-plan-heading" className="text-section text-foreground">Investment plan</h2>
          <p className="mt-1 text-caption text-muted-foreground">{groupingEnabled(allocation.plan)
            ? 'Add a group to see your investments grouped here.' : 'Investment grouping is off.'}</p>
        </div>
        <Button variant="secondary" size="sm" onClick={configure}><Settings2 className="size-4" aria-hidden="true" /> Configure</Button>
      </section>
    )
  }

  return (
    <section aria-labelledby="investment-plan-heading" className={cn(panelClass, '@container overflow-hidden')}>
      <div className="flex items-start justify-between gap-3 px-5 pt-5 sm:px-6">
        <div className="min-w-0">
          <h2 id="investment-plan-heading" className="flex items-center gap-1 text-section text-foreground">
            {showTargets ? 'Investment plan' : 'Investment groups'}
            <InfoHint
              label="the investment plan"
              align="left"
              text={showTargets ? 'See your target mix, current holdings, and what to buy next.' : 'See what you hold in each investment group.'}
            />
          </h2>
          {showTargets && <Badge tone={STATUS_TONES[allocation.status]} className="mt-1">{allocationStatusLabel(allocation.status)}</Badge>}
        </div>
        <Button variant="secondary" size="sm" onClick={configure} className="shrink-0 @max-xs:size-11 @max-xs:p-0">
          <Settings2 className="size-4" aria-hidden="true" /> <span className="@max-xs:sr-only">Configure</span>
        </Button>
      </div>

      <div className="mt-2 @4xl:grid @4xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] @4xl:gap-2">
        <ul aria-label="Plan baskets" className="divide-y divide-border/50">
          {allocation.sleeves.map((sleeve, index) => (
            <SleeveCard
              key={sleeve.sleeve}
              sleeve={sleeve}
              displayPercentage={shown ? shown[index].toFixed(1) : undefined}
              constituents={constituentsBySleeve.get(sleeve.sleeve) ?? []}
              masked={masked}
              manualOnlyUnpriced={hasOnlyManualUnpricedHoldings(constituentsBySleeve.get(sleeve.sleeve) ?? [], instruments)}
              money={money}
              color={investmentGroupColor(index)}
            />
          ))}
          {unassigned.length > 0 && (
            <SleeveCard
              sleeve={{ label: UNASSIGNED_SLEEVE_LABEL, status: 'Incomplete', value: unassignedValue }}
              constituents={unassigned}
              masked={masked}
              money={money}
              color={UNSORTED_COLOR}
              manualOnlyUnpriced={hasOnlyManualUnpricedHoldings(unassigned, instruments)}
            />
          )}
        </ul>

        {/* Narrow screens drop the mix card: each basket row above already shows actual against target. */}
        {showTargets && <div className={cn('space-y-3 px-5 pb-5 pt-2 sm:px-6 @4xl:pl-0 @4xl:pt-3.5', !showGuidance && 'hidden @4xl:block')}>
          <div className="hidden rounded-control inset-group p-4 @4xl:block">
            <h3 className="flex items-center gap-1 text-label font-medium text-foreground">
              What you hold vs your target
              <InfoHint
                label="what you hold versus your target"
                align="left"
                text="Top bar: current mix. Bottom bar: target mix."
              />
            </h3>
            <div className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 text-caption text-muted-foreground">
              <span>Actual</span>
              {actualKnown
                ? <SegmentedMeter
                    size="md"
                    segments={allocation.sleeves.map((sleeve, index) => ({ value: sleeve.currentPercentage ?? 0, color: investmentGroupColor(index), label: sleeve.label }))}
                    label={`Current mix: ${allocation.sleeves.map((sleeve, index) => `${sleeve.label} ${displayShare(index) === 'unknown' ? 'unknown' : `${displayShare(index)}%`}`).join(', ')}`}
                  />
                : <span>{mixUnavailable}</span>}
              <span>Target</span>
              <SegmentedMeter
                size="md"
                segments={allocation.sleeves.flatMap((sleeve, index) => sleeve.targetPercentage == null ? [] : [{ value: sleeve.targetPercentage, color: investmentGroupColor(index), label: sleeve.label }])}
                label={`Target mix: ${allocation.sleeves.map(sleeve => `${sleeve.label} ${sleeve.targetPercentage}%`).join(', ')}`}
              />
            </div>
            <p className="mt-3 text-caption text-muted-foreground">
              {allocation.freshness.asOf
                ? `Required market data checked ${new Date(allocation.freshness.asOf).toLocaleString()}.`
                : 'Market-data freshness is not available yet.'}
              {allocation.freshness.isStale ? ' A quiet refresh is due.' : ''}
            </p>
          </div>

          {showGuidance && <div className="rounded-control inset-group p-4">
            <h3 className="flex items-center gap-1 text-label font-medium text-foreground">
              {classificationIncomplete ? 'What to do next' : 'Why guidance is unavailable'}
              <InfoHint
                label="what to do next"
                align="left"
                text={classificationIncomplete
                  ? 'Complete setup so every holding joins the plan.'
                  : 'Missing exchange-rate data prevents a trustworthy cash-aware plan.'}
              />
            </h3>
            <ul className="mt-2 space-y-1.5">
              {steps.map(reason => (
                <li key={reason} className="flex items-start gap-2 text-caption text-muted-foreground">
                  <Circle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  <span className="min-w-0">{reason}</span>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              {(hiddenSteps > 0 || showAllSteps) && allocation.incompleteReasons.length > CHECKLIST_PREVIEW ? (
                <Button variant="tertiary" size="sm" className="-ml-3.5 text-muted-foreground" aria-expanded={showAllSteps} onClick={() => setShowAllSteps(value => !value)}>
                  {showAllSteps ? 'Show fewer' : `Show ${hiddenSteps} more`}
                </Button>
              ) : <span />}
              {classificationIncomplete && (
                <Button variant="secondary" size="sm" onClick={configure}>
                  Finish classification <ArrowRight className="size-4" aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>}
        </div>}
      </div>

      {showTargets && <InvestmentMovementPlanner allocation={allocation} holdings={holdings} instruments={instruments} fxRates={fxRates} masked={masked} money={money} />}
    </section>
  )
}
