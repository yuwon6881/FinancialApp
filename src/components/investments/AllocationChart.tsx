import { useMemo, useState } from 'react'
import type { InvestmentPortfolio } from '../../types'
import { buildSleeveIndex, sleeveOf } from '../../lib/investmentAllocation'
import { hasActiveGroups } from '../../lib/investmentGroups'
import { CASH_SLICE_KEY, filterHoldings, type AllocationFilter, type AllocationMode } from '../../lib/investmentHoldingFilter'
import { cn, formatCurrencyVal } from '../../lib/utils'
import { Button } from '../ui/Button'
import { CustomSelect } from '../ui/CustomSelect'
import { InteractiveDoughnutChart } from '../ui/InteractiveDoughnutChart'
import { panelClass } from '../ui/panelStyles'

const money = (value: number, currency: string) => formatCurrencyVal(value, currency)

export function AllocationChart({ portfolio, masked, selected, onSelect }: {
  portfolio: InvestmentPortfolio
  masked: boolean
  selected: AllocationFilter
  onSelect: (value: AllocationFilter) => void
}) {
  const [preferredMode, setMode] = useState<AllocationMode>('sleeve')
  const grouping = hasActiveGroups(portfolio.allocation.plan)
  const mode = preferredMode === 'sleeve' && !grouping ? 'instrument' : preferredMode
  const sleeveIndex = useMemo(() => buildSleeveIndex(portfolio.instruments, portfolio.allocation.plan.groups),
    [portfolio.instruments, portfolio.allocation.plan.groups])
  // Each group carries the string a person reads (`label`) and the one the holdings
  // filter matches on (`filterKey`) — for funds those differ, so keep them apart
  // rather than parsing the label back apart later.
  const groups = useMemo(() => {
    const map = new Map<string, { label: string; filterKey: string; value: number }>()
    const add = (label: string, filterKey: string, value: number) => {
      const existing = map.get(filterKey)
      map.set(filterKey, { label, filterKey, value: (existing?.value ?? 0) + value })
    }
    portfolio.holdings.forEach(holding => {
      const sleeve = sleeveOf(holding, sleeveIndex)
      const [label, filterKey] = mode === 'sleeve'
        ? [sleeve.label, sleeve.key]
        : mode === 'asset' ? [holding.type, holding.type]
          : mode === 'account' ? [holding.accountName, holding.accountName]
            : mode === 'currency' ? [holding.currency, holding.currency]
            : [`${holding.symbol} · ${holding.name}`, holding.symbol]
      add(label, filterKey, holding.valueApp ?? 0)
    })
    portfolio.cashBalances.forEach(balance => {
      if (balance.amountApp === undefined || balance.amountApp <= 0) return
      const label = mode === 'account' ? balance.accountName : mode === 'currency' ? balance.currency : 'Cash'
      add(label, mode === 'account' || mode === 'currency' ? label : CASH_SLICE_KEY, balance.amountApp)
    })
    return [...map.values()].filter(group => group.value > 0).sort((a, b) => b.value - a.value)
  }, [portfolio.holdings, portfolio.cashBalances, mode, sleeveIndex])
  const positiveTotal = groups.reduce((sum, group) => sum + group.value, 0)
  const overdrawnCash = portfolio.cashBalances.reduce((sum, balance) => sum + Math.min(0, balance.amountApp ?? 0), 0)
  const netTotal = positiveTotal + overdrawnCash
  // A holding without a price, or cash without today's rate, cannot be placed. The chart still
  // shows what can be, but never calls that the total: it says how much is left out.
  const leftOut = portfolio.holdings.filter(holding => holding.valueApp === undefined).length
    + portfolio.cashBalances.filter(balance => balance.amountApp === undefined && balance.amount !== 0).length
  const colors = [
    'var(--ledger-purple-500)',
    'var(--ledger-sky-500)',
    'var(--ledger-pending-500)',
    'var(--ledger-expense-500)',
    'var(--ledger-income-500)',
    'var(--ledger-blue-500)',
    'var(--ledger-wishlist-500)',
    'var(--ledger-neutral-500)',
  ]
  const slices = groups.map((group, index) => ({
    key: group.filterKey,
    label: group.label,
    value: group.value,
    color: colors[index % colors.length],
  }))
  const allocationModeOptions: Array<{ value: AllocationMode; label: string }> = [
    { value: 'sleeve', label: 'Basket in your plan' },
    { value: 'instrument', label: 'Individual fund' },
    { value: 'asset', label: 'Kind of investment' },
    { value: 'account', label: 'Account' },
    { value: 'currency', label: 'Currency' },
  ].filter(option => grouping || option.value !== 'sleeve') as Array<{ value: AllocationMode; label: string }>
  const selectedLabel = selected?.mode === mode
    ? groups.find(group => group.filterKey === selected.key)?.label
    : undefined
  const selectedHoldings = selectedLabel === undefined
    ? []
    : filterHoldings(portfolio.holdings, selected, sleeveIndex)
        .sort((left, right) => (right.valueApp ?? 0) - (left.valueApp ?? 0))
  const selectSlice = (filterKey: string) => {
    onSelect(selected?.mode === mode && selected.key === filterKey ? null : { mode, key: filterKey })
  }

  return (
    <section aria-labelledby="allocation-title" className={cn(panelClass, '@container flex min-w-0 flex-col p-5 sm:p-6')}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0"><h2 id="allocation-title" className="text-section text-foreground">Where your money sits</h2></div>
        <div className="w-full shrink-0 sm:w-auto">
          <CustomSelect
            value={mode}
            onChange={value => { setMode(value as AllocationMode); onSelect(null) }}
            options={allocationModeOptions}
            ariaLabel="Group by"
            className="w-full sm:w-auto"
            align="right"
          />
        </div>
      </div>
      <div className="mt-4 flex w-full min-w-0 flex-1 flex-col items-center justify-center gap-6 overflow-hidden @xl:flex-row">
        {positiveTotal > 0 ? (
          <InteractiveDoughnutChart
            key={mode}
            slices={slices}
            ariaLabel={groups.map(group => `${group.label} ${(group.value / positiveTotal * 100).toFixed(1)}%`).join(', ')}
            centerLabel={leftOut > 0 ? 'Known so far' : 'Total'}
            centerValue={money(netTotal, portfolio.appCurrency)}
            formatValue={value => money(value, portfolio.appCurrency)}
            masked={masked}
            selectedKey={selected?.mode === mode ? selected.key : undefined}
            onActivate={slice => selectSlice(slice.key)}
            chartClassName="mx-auto aspect-square w-full max-w-48 @xl:mx-0 @xl:w-44"
            // Scrolls rather than clips. "Individual fund" mode lists one row per holding, and
            // under overflow-hidden the rows past the panel's height were unreachable, so the
            // shared arc-hover reveal had nowhere to scroll either. Matches the outflow legend's
            // bounded, scrollbar-less box.
            legendClassName="w-full min-w-0 flex-1 max-h-56 space-y-1 overflow-y-auto no-scrollbar"
          />
        ) : (
          <p className="w-full rounded-control inset-group px-4 py-6 text-center text-label text-muted-foreground">
            {masked ? 'Balances hidden' : overdrawnCash < 0
              ? <>Overdrawn cash {money(Math.abs(overdrawnCash), portfolio.appCurrency)}</>
              : 'Add prices to see what you hold.'}
          </p>
        )}
      </div>
      {leftOut > 0 && positiveTotal > 0 && (
        <p className="mt-3 text-caption text-muted-foreground">
          {leftOut === 1 ? 'One holding or cash balance is' : `${leftOut} holdings or cash balances are`} left out until a price or today’s exchange rate arrives, so these shares are of what is known so far.
        </p>
      )}
      {!masked && overdrawnCash < 0 && positiveTotal > 0 && (
        <p className="mt-3 text-caption text-muted-foreground">
          The total includes overdrawn cash. Slices show the share of positive assets.
        </p>
      )}
      {/* The slice's contents are listed here rather than only filtering the table
          further down the page: that table is off-screen on a phone, so a click
          previously looked like it had done nothing at all. */}
      {selectedLabel && (
        <div className="mt-4 rounded-control inset-group p-3">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="min-w-0 truncate text-caption font-semibold text-foreground">Inside {selectedLabel}</h3>
            <Button
              variant="tertiary"
              type="button"
              onClick={() => onSelect(null)}
              className="shrink-0 cursor-pointer text-caption font-semibold text-muted-foreground underline decoration-dotted underline-offset-4 hover:text-foreground"
            >
              Show everything
            </Button>
          </div>
          {selectedHoldings.length === 0 ? (
            <p className="mt-2 text-caption text-muted-foreground">
              This slice shows uninvested broker cash.
            </p>
          ) : (
            <>
              <ul className="mt-2 space-y-1.5">
                {selectedHoldings.map(holding => (
                  <li key={`${holding.accountId}-${holding.instrumentId}`} className="flex items-baseline justify-between gap-3 text-caption">
                    <span className="min-w-0 truncate">
                      <b className="text-foreground">{holding.symbol}</b>
                      <span className="text-muted-foreground"> · {holding.accountName}</span>
                    </span>
                    <span className="shrink-0 font-semibold text-foreground">
                      {masked ? '••••' : holding.valueApp === undefined ? 'Unavailable' : money(holding.valueApp, portfolio.appCurrency)}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-caption text-muted-foreground">
                The holdings table below is showing only these.
              </p>
            </>
          )}
        </div>
      )}
    </section>
  )
}
