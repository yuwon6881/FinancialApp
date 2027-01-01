import { useMemo, useState } from 'react'
import { Settings2 } from 'lucide-react'
import type { AppTab, InvestmentAllocationOverview, InvestmentAllocationStatus, InvestmentPortfolio } from '../../types'
import { Button } from '../ui/Button'
import { Badge, type BadgeTone } from '../ui/Badge'
import { CustomSelect } from '../ui/CustomSelect'
import { InfoHint } from '../ui/InfoHint'
import { cn, formatCurrencyVal } from '../../lib/utils'
import {
  allocationStatusLabel,
  buildSleeveIndex,
  roundSharesToTenth,
  UNASSIGNED_SLEEVE_KEY,
  UNASSIGNED_SLEEVE_LABEL,
} from '../../lib/investmentAllocation'
import { buildInvestmentMix, type MixLens } from '../../lib/investmentMix'
import { breakdownBySleeve, type SleeveConstituent } from '../../lib/investmentSleeveBreakdown'
import { getInvestmentGroups, groupingEnabled, hasActiveGroups, hasActiveTargets, investmentGroupColor } from '../../lib/investmentGroups'
import { hasOnlyManualUnpricedHoldings } from '../../lib/investmentMarketValue'
import { InvestmentMovementPlanner } from './InvestmentMovementPlanner'
import { InvestmentSetupChecklist } from './InvestmentSetupChecklist'
import { MixRow } from './MixRow'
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

const LENSES: Array<{ value: 'group' | MixLens; label: string }> = [
  { value: 'group', label: 'By group' },
  { value: 'fund', label: 'By fund' },
  { value: 'kind', label: 'By kind' },
  { value: 'account', label: 'By account' },
  { value: 'currency', label: 'By currency' },
]

const driftText = (points: number) => Math.abs(points) < 0.05
  ? 'on target'
  : `${Math.abs(points).toFixed(1)} points ${points > 0 ? 'above' : 'below'} target`

/**
 * How the money is split, once: each group's share of what is invested with its target ticked on
 * the same bar, or the same money split by fund, kind, account or currency.
 */
export function InvestmentPlanPanel({
  allocation,
  holdings,
  cashBalances = [],
  instruments,
  fxRates = [],
  masked,
  onNavigate,
  onSelectHolding,
}: {
  allocation: InvestmentAllocationOverview
  holdings: InvestmentPortfolio['holdings']
  cashBalances?: InvestmentPortfolio['cashBalances']
  instruments: InvestmentPortfolio['instruments']
  fxRates?: InvestmentPortfolio['planFxRates']
  masked: boolean
  onNavigate: (tab: AppTab, options?: AppNavigationOptions) => void
  onSelectHolding?: (holding: SleeveConstituent) => void
}) {
  const [preferredLens, setLens] = useState<'group' | MixLens>('group')
  const currency = allocation.appCurrency
  const grouped = hasActiveGroups(allocation.plan)
  const showTargets = grouped && hasActiveTargets(allocation.plan)
  const lens = preferredLens === 'group' && !grouped ? 'fund' : preferredLens

  const money = (value?: number) => value === undefined
    ? 'Incomplete'
    : masked ? '••••' : formatCurrencyVal(value, currency)
  const configure = () => {
    onNavigate('settings', { search: { section: 'investment-plan' } })
  }
  const rowProps = { masked, money, onSelectHolding }

  return (
    <section aria-labelledby="investment-plan-heading" className={cn(panelClass, '@container overflow-hidden')}>
      <div className="flex items-start justify-between gap-3 px-5 pt-5 sm:px-6">
        <div className="min-w-0">
          <h2 id="investment-plan-heading" className="flex items-center gap-1 text-section text-foreground">
            Your mix
            <InfoHint
              label="your mix"
              align="left"
              text={`${showTargets
                ? 'Each bar is a group’s share of what you have invested. The tick is the share you are aiming for.'
                : 'Each bar is a share of what you hold.'}${allocation.freshness.asOf ? ` Market data checked ${new Date(allocation.freshness.asOf).toLocaleString()}.` : ''}`}
            />
          </h2>
          {showTargets && <Badge tone={STATUS_TONES[allocation.status]} className="mt-1">{allocationStatusLabel(allocation.status)}</Badge>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <CustomSelect
            value={lens}
            onChange={value => setLens(value as typeof lens)}
            options={grouped ? LENSES : LENSES.filter(option => option.value !== 'group')}
            ariaLabel="Split the mix"
            align="right"
            className="w-34"
          />
          <Button variant="secondary" size="sm" onClick={configure} className="shrink-0 @max-lg:size-11 @max-lg:p-0">
            <Settings2 className="size-4" aria-hidden="true" /> <span className="@max-lg:sr-only">Configure</span>
          </Button>
        </div>
      </div>
      {!grouped && (
        <p className="px-5 pt-1 text-caption text-muted-foreground sm:px-6">
          {groupingEnabled(allocation.plan) ? 'Add a group to compare your mix with a target.' : 'Investment grouping is off.'}
        </p>
      )}

      {lens === 'group'
        ? <GroupMix allocation={allocation} holdings={holdings} instruments={instruments} hasCash={cashBalances.some(balance => balance.amount !== 0)} {...rowProps} />
        : <HoldingMix lens={lens} holdings={holdings} cashBalances={cashBalances} {...rowProps} />}

      {grouped && allocation.incompleteReasons.length > 0 && <InvestmentSetupChecklist allocation={allocation} onConfigure={configure} />}
      {showTargets && <InvestmentMovementPlanner allocation={allocation} holdings={holdings} instruments={instruments} fxRates={fxRates} masked={masked} money={money} />}
    </section>
  )
}

interface MixListProps {
  holdings: InvestmentPortfolio['holdings']
  masked: boolean
  money: (value?: number) => string
  onSelectHolding?: (holding: SleeveConstituent) => void
}

const NOTE = 'px-5 pb-4 pt-1 text-caption text-muted-foreground sm:px-6'

function GroupMix({ allocation, holdings, instruments, hasCash, ...rowProps }: MixListProps & {
  allocation: InvestmentAllocationOverview
  instruments: InvestmentPortfolio['instruments']
  hasCash: boolean
}) {
  const { sleeves, plan } = allocation
  // Grouped once here, not per row: every row needs a different slice of the same pass.
  const constituents = useMemo(
    () => breakdownBySleeve(holdings, buildSleeveIndex(instruments, getInvestmentGroups(plan))),
    [holdings, instruments, plan],
  )
  const unassigned = constituents.get(UNASSIGNED_SLEEVE_KEY) ?? []
  const worth = (inside: InvestmentPortfolio['holdings']) => inside.every(holding => holding.valueApp != null)
    ? inside.reduce((sum, holding) => sum + holding.valueApp!, 0)
    : undefined
  const unassignedValue = worth(unassigned)
  const invested = worth(holdings)
  const shareOf = (value?: number | null) => value != null && invested ? value / invested * 100 : undefined
  // One loose holding only stops the comparison with the targets. What each group holds is still known.
  const shares = sleeves.map(sleeve => sleeve.currentPercentage ?? shareOf(sleeve.value))
  const unassignedShare = shareOf(unassignedValue)
  const missingPrice = (inside: InvestmentPortfolio['holdings']) =>
    hasOnlyManualUnpricedHoldings(inside, instruments) ? 'No live price (manual)' : 'Waiting on prices'

  // Without a current mix, say what is actually missing: money, sorting, or prices.
  let mixUnavailable: string | null = null
  if (shares.every(share => share === undefined)) {
    const valuesKnown = holdings.every(holding => holding.valueApp != null) && sleeves.every(sleeve => sleeve.value != null)
    if (!valuesKnown) mixUnavailable = missingPrice(holdings)
    else if (holdings.length === 0) mixUnavailable = 'Nothing invested yet'
    else mixUnavailable = 'No positive value to show in the mix'
  } else if (unassigned.length > 0 && allocation.status === 'Incomplete') {
    mixUnavailable = 'Sort every holding into a group to compare your mix with your targets.'
  }
  const rounded = unassigned.length === 0 && sleeves.every(sleeve => sleeve.currentPercentage !== undefined)
    ? roundSharesToTenth(sleeves.map(sleeve => sleeve.currentPercentage!))
    : null

  return (
    <>
      <ul aria-label="Your mix by group" className="mt-2 divide-y divide-border/50">
        {sleeves.map((sleeve, index) => {
          const inside = constituents.get(sleeve.sleeve) ?? []
          const target = sleeve.targetPercentage ?? undefined
          const share = shares[index]
          const held = share === undefined ? undefined : (rounded?.[index] ?? share).toFixed(1)
          const { masked } = rowProps
          return (
            <MixRow
              key={sleeve.sleeve}
              label={sleeve.label}
              color={investmentGroupColor(index)}
              holdings={inside}
              figure={masked ? '••••' : <>
                {held === undefined ? <span className="font-normal text-muted-foreground">—</span> : `${held}%`}
                {target !== undefined && <span className="ml-1 text-caption font-normal text-muted-foreground">of {target}%</span>}
              </>}
              meter={masked ? undefined : {
                percent: share ?? 0,
                target,
                label: `${sleeve.label}: ${held === undefined ? 'current share unknown' : `${held}% held`}${target === undefined ? '' : `, aim ${target}%`}`,
              }}
              // A group with nothing in it is a known zero; only an unknown value waits on prices.
              detail={<>
                {held !== undefined || sleeve.value != null ? rowProps.money(sleeve.value) : missingPrice(inside)}
                {!masked && sleeve.driftPercentagePoints !== undefined && ` · ${driftText(sleeve.driftPercentagePoints)}`}
              </>}
              // The plan's own status is in the header; a row speaks up only when it is the one adrift.
              badge={!masked && (sleeve.status === 'Watch' || sleeve.status === 'Alert') &&
                <Badge tone={STATUS_TONES[sleeve.status]}>{allocationStatusLabel(sleeve.status)}</Badge>}
              {...rowProps}
            />
          )
        })}
        {unassigned.length > 0 && (
          <MixRow
            label={UNASSIGNED_SLEEVE_LABEL}
            color={UNSORTED_COLOR}
            holdings={unassigned}
            figure={rowProps.masked ? '••••' : unassignedShare !== undefined && `${unassignedShare.toFixed(1)}%`}
            meter={rowProps.masked || unassignedShare === undefined ? undefined : { percent: unassignedShare, label: `${UNASSIGNED_SLEEVE_LABEL}: ${unassignedShare.toFixed(1)}% held` }}
            detail={unassignedValue === undefined ? missingPrice(unassigned) : rowProps.money(unassignedValue)}
            {...rowProps}
          />
        )}
      </ul>
      {(mixUnavailable || hasCash) && <p className={NOTE}>{mixUnavailable ?? 'Shares are of what is invested. Cash is left out.'}</p>}
    </>
  )
}

function HoldingMix({ lens, holdings, cashBalances, ...rowProps }: MixListProps & {
  lens: MixLens
  cashBalances: InvestmentPortfolio['cashBalances']
}) {
  const { slices, leftOut, overdrawnCash } = useMemo(() => buildInvestmentMix({ holdings, cashBalances }, lens), [holdings, cashBalances, lens])
  const { masked, money } = rowProps
  if (slices.length === 0) {
    return (
      <p className="mx-5 my-4 rounded-control inset-group px-4 py-6 text-center text-label text-muted-foreground sm:mx-6">
        {masked ? 'Balances hidden' : overdrawnCash < 0 ? `Overdrawn cash ${money(-overdrawnCash)}` : 'Add prices to see what you hold.'}
      </p>
    )
  }
  return (
    <>
      <ul aria-label={`Your mix ${LENSES.find(option => option.value === lens)!.label.toLowerCase()}`} className="mt-2 divide-y divide-border/50">
        {slices.map(slice => (
          <MixRow
            key={`${lens}-${slice.key}`}
            label={slice.label}
            color="var(--chart-line)"
            holdings={slice.holdings}
            // A bar's length gives the amounts away, so a hidden mix draws none.
            figure={masked ? '••••' : `${slice.share.toFixed(1)}%`}
            meter={masked ? undefined : { percent: slice.share, label: `${slice.label}: ${slice.share.toFixed(1)}%` }}
            detail={money(slice.value)}
            {...rowProps}
          />
        ))}
      </ul>
      {leftOut > 0 && (
        <p className={NOTE}>
          {leftOut === 1 ? 'One holding or cash balance is' : `${leftOut} holdings or cash balances are`} left out until a price or today’s exchange rate arrives, so these shares are of what is known so far.
        </p>
      )}
      {!masked && overdrawnCash < 0 && <p className={NOTE}>Overdrawn cash of {money(-overdrawnCash)} is not in these shares.</p>}
    </>
  )
}
