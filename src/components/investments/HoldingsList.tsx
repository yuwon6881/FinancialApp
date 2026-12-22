import { useEffect, useMemo, useState } from 'react'
import { ChevronRight, X } from 'lucide-react'
import type { InvestmentPortfolio } from '../../types'
import { cn, formatCurrencyVal } from '../../lib/utils'
import { buildSleeveIndex, sleeveLabelFor } from '../../lib/investmentAllocation'
import { CASH_SLICE_KEY, filterHoldings, matchesCashFilter, type AllocationFilter } from '../../lib/investmentHoldingFilter'
import { useIsExpanded } from '../../lib/breakpoints'
import { AmountText } from '../ui/AmountText'
import { Button } from '../ui/Button'
import { Badge } from '../ui/Badge'
import { DataTable, DataTableBody, DataTableFooter, DataTableHeader, DataTableHeaderCell, DataTablePagination } from '../ui/DataTable'
import { panelClass } from '../ui/panelStyles'

type Holding = InvestmentPortfolio['holdings'][number]

const money = (value: number, currency: string) => formatCurrencyVal(value, currency)
const number = (value: number, digits = 4) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: digits }).format(value)
const PAGE_SIZES = [10, 25, 50] as const

const gainTone = (value?: number) => value === undefined
  ? 'text-muted-foreground'
  : value >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'

/** Why a holding has no value yet, in the fewest words that still say what is missing. */
const missingValueLabel = (holding: Holding) =>
  holding.latestPriceNative === undefined ? 'No price yet' : 'Exchange rate missing'

// An unknown return is shown as nothing, never as 0%: a flat return and no return are different facts.
const returnPercent = (holding: Holding) =>
  holding.unrealisedPercent === undefined ? null : `${holding.unrealisedPercent.toFixed(1)}%`
/** The ticker in a quiet rounded tile -- the investments counterpart of a category icon. */
export function TickerTile({ symbol, className }: { symbol?: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid size-10 shrink-0 place-items-center overflow-hidden rounded-control bg-surface-2 text-caption font-semibold tracking-tight text-foreground dark:bg-surface-3',
        className,
      )}
    >
      {(symbol ?? '—').slice(0, 4)}
    </span>
  )
}

/**
 * What you hold. On phones and tablets it is a grouped list -- one row per fund, ticker, units and
 * price on the left, value and gain on the right -- under a header row per broker account; a row
 * opens the fund's detail sheet, which carries every other figure and how the value was worked
 * out. At the expanded tier it is the seven-column table.
 */
export const HoldingsTable = ({ portfolio, masked, filter, onSelectHolding, onClearFilter }: {
  portfolio: InvestmentPortfolio
  masked: boolean
  filter: AllocationFilter
  onSelectHolding: (holding: Holding) => void
  onClearFilter?: () => void
}) => {
  const expanded = useIsExpanded()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<(typeof PAGE_SIZES)[number]>(10)
  const sleeveIndex = useMemo(() => buildSleeveIndex(portfolio.instruments, portfolio.allocation.plan.groups),
    [portfolio.instruments, portfolio.allocation.plan.groups])
  const filterLabel = filter?.key === CASH_SLICE_KEY ? 'Cash'
    : filter?.mode === 'sleeve' ? sleeveLabelFor(filter.key, sleeveIndex) : filter?.key
  const currency = portfolio.appCurrency

  const holdings = filterHoldings(portfolio.holdings, filter, sleeveIndex)
  const total = holdings.length
  const pages = Math.max(1, Math.ceil(total / pageSize))

  useEffect(() => {
    if (page > pages) setPage(Math.max(1, pages))
  }, [page, pages])

  const paginatedHoldings = holdings.slice((page - 1) * pageSize, page * pageSize)

  const accountGroups = portfolio.accounts
    .map(account => {
      const accountHoldings = holdings.filter(holding => holding.accountId === account.id)
      const cash = portfolio.cashBalances.filter(balance =>
        balance.accountId === account.id && matchesCashFilter(balance, filter))
      const accountTotal = [...accountHoldings.map(value => value.valueApp), ...cash.map(value => value.amountApp)]
        .reduce<number | undefined>((sum, value) => sum === undefined || value === undefined ? undefined : sum + value, 0)
      // Name the actual gap: an unpriced fund is a missing price, not a missing exchange rate.
      const missingLabel = accountHoldings.some(holding => holding.latestPriceNative === undefined)
        ? 'No price yet'
        : 'Exchange rate missing'
      return { account, holdings: accountHoldings, page: paginatedHoldings.filter(holding => holding.accountId === account.id), cash, total: accountTotal, missingLabel }
    })
    .filter(group => group.holdings.length > 0 || group.cash.length > 0)

  const visibleAccountGroups = accountGroups.filter(group =>
    group.page.length > 0 || (page === 1 && group.holdings.length === 0))

  const accountTotal = (value: number | undefined, missingLabel: string) => masked
    ? <AmountText value={0} isMasked />
    : value === undefined
      ? <span className="font-normal text-muted-foreground">{missingLabel}</span>
      : <AmountText value={value} currency={currency} />

  const cashLine = (cash: InvestmentPortfolio['cashBalances']) => cash.map(balance => (
    <span key={balance.currency} className={cn(!masked && balance.amount < 0 && 'text-red-600 dark:text-red-400')}>
      {balance.currency} cash {masked ? '••••' : money(balance.amount, balance.currency)}
    </span>
  ))

  return (
    <section aria-labelledby="holdings-title" className={cn(panelClass, '@container min-w-0 overflow-hidden')}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-5 pt-5 sm:px-6">
        <div className="min-w-0">
          <h2 id="holdings-title" className="text-section text-foreground">What you hold</h2>
          <p className="mt-0.5 text-caption text-muted-foreground">
            {filter ? <>Showing only {filterLabel}</> : `${total} fund${total === 1 ? '' : 's'}`}
          </p>
        </div>
        {filter && onClearFilter && (
          <Button variant="secondary" size="sm" className="shrink-0 whitespace-nowrap" onClick={onClearFilter}><X className="size-3.5 shrink-0" aria-hidden="true" /> Show all</Button>
        )}
      </div>

      {!expanded ? (
        <div className="mt-2">
          {visibleAccountGroups.map(({ account, holdings: accountHoldings, page: rows, cash, total: groupTotal, missingLabel }) => (
            <section key={account.id} aria-label={account.name} className="border-t border-border/60 first:border-t-0">
              <div className="flex items-center justify-between gap-3 px-5 py-2.5 sm:px-6">
                <div className="min-w-0">
                  <h3 className="truncate text-label font-medium text-foreground">{account.name}</h3>
                  <p className="flex min-w-0 flex-wrap gap-x-1.5 text-caption text-muted-foreground">
                    <span>{account.baseCurrency} · {accountHoldings.length} holding{accountHoldings.length === 1 ? '' : 's'}</span>
                    {cash.length > 0 && <span aria-hidden="true">·</span>}
                    {cashLine(cash)}
                  </p>
                </div>
                <span className="shrink-0 text-label font-semibold tabular-nums text-foreground">{accountTotal(groupTotal, missingLabel)}</span>
              </div>
              <ul className="divide-y divide-border/50 border-t border-border/50">
                {rows.map(holding => (
                  <li key={`${holding.accountId}-${holding.instrumentId}`}>
                    <Button
                      variant="tertiary"
                      onClick={() => onSelectHolding(holding)}
                      aria-label={`${holding.symbol} · ${holding.name}`}
                      className="flex min-h-16 w-full items-center justify-start gap-3 rounded-none px-4 py-2.5 text-left font-normal hover:bg-surface-2/60 @sm:px-5 sm:px-6"
                    >
                      <TickerTile symbol={holding.symbol} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-body font-medium text-foreground">{holding.name}</span>
                        <span className="mt-0.5 block truncate text-caption text-muted-foreground">
                          {masked ? '••••' : number(holding.units, 8)} unit{holding.units === 1 ? '' : 's'}
                          {' · '}
                          {holding.latestPriceNative === undefined ? 'no price yet' : masked ? '••••' : money(holding.latestPriceNative, holding.currency)}
                        </span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end">
                        <span className="text-body font-semibold text-foreground">
                          {masked
                            ? <AmountText value={0} isMasked />
                            : holding.valueApp === undefined
                              ? <span className="text-label font-normal text-muted-foreground">{missingValueLabel(holding)}</span>
                              : <AmountText value={holding.valueApp} currency={currency} />}
                        </span>
                        {!masked && holding.unrealisedProfitLossApp !== undefined && (
                          <span className={cn('mt-0.5 text-caption tabular-nums', gainTone(holding.unrealisedProfitLossApp))}>
                            {holding.unrealisedProfitLossApp > 0 ? '+' : ''}{money(holding.unrealisedProfitLossApp, currency)}{returnPercent(holding) && <> · {returnPercent(holding)}</>}
                          </span>
                        )}
                      </span>
                      <ChevronRight className="hidden size-4 shrink-0 text-muted-foreground @sm:block" aria-hidden="true" />
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <>
          {/* One line per broker account instead of a card each: the table under it already
              names the account on every row. */}
          {/* Each broker account as a strip of figures -- value, holdings, and the cash waiting in
              every currency -- each a label over a number, so the cash reads as money rather than
              as a footnote in a sentence. */}
          <ul className="mt-4 grid gap-3 px-5 sm:px-6 @4xl:grid-cols-2">
            {accountGroups.map(({ account, holdings: accountHoldings, cash, total: groupTotal, missingLabel }) => (
              <li key={account.id} className="min-w-0 rounded-control inset-group p-4">
                <div className="flex min-w-0 items-center justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-body font-semibold text-foreground">{account.name}</span>
                    <Badge className="shrink-0">{account.baseCurrency}</Badge>
                  </span>
                  <span className="shrink-0 text-subsection tabular-nums text-foreground">{accountTotal(groupTotal, missingLabel)}</span>
                </div>
                <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 border-t border-foreground/10 pt-3">
                  <div className="min-w-0">
                    <dt className="text-caption text-muted-foreground">Holdings</dt>
                    <dd className="text-body font-semibold tabular-nums text-foreground">{accountHoldings.length}</dd>
                  </div>
                  {cash.map(balance => (
                    <div key={balance.currency} className="min-w-0">
                      <dt className="text-caption text-muted-foreground">Cash · {balance.currency}</dt>
                      <dd className={cn('text-body font-semibold tabular-nums', !masked && balance.amount < 0 ? 'text-red-600 dark:text-red-400' : 'text-foreground')}>
                        {masked ? <AmountText value={0} isMasked /> : money(balance.amount, balance.currency)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
          {/* Seven columns, not ten. The average price paid, the banked return and how the value
              was worked out are history rather than today's position; the fund's detail sheet,
              one click on its ticker, carries them. Nothing is hidden. Where the panel is too narrow for
              seven, the account moves under the ticker and the latest move stays in that sheet. */}
          <DataTable embedded horizontalOverflow="hidden" tableClassName="table-fixed" className="mt-3">
            <colgroup>
              <col className="w-[36%] @4xl:w-[24%]" />
              <col className="hidden w-[13%] @4xl:table-column" />
              <col className="w-[10%] @4xl:w-[9%]" />
              <col className="w-[15%] @4xl:w-[12%]" />
              <col className="w-[19%] @4xl:w-[16%]" />
              <col className="hidden w-[11%] @4xl:table-column" />
              <col className="w-[20%] @4xl:w-[15%]" />
            </colgroup>
            <DataTableHeader>
              <DataTableHeaderCell className="pl-6">Investment</DataTableHeaderCell>
              <DataTableHeaderCell className="hidden @4xl:table-cell">Account</DataTableHeaderCell>
              <DataTableHeaderCell className="text-right">Units</DataTableHeaderCell>
              <DataTableHeaderCell className="text-right">Latest price</DataTableHeaderCell>
              <DataTableHeaderCell className="text-right">Latest value ({currency})</DataTableHeaderCell>
              <DataTableHeaderCell className="hidden text-right @4xl:table-cell">Latest move</DataTableHeaderCell>
              <DataTableHeaderCell className="pr-6 text-right">Gain on paper</DataTableHeaderCell>
            </DataTableHeader>
            {/* The outer cells line up with the panel’s own padding. */}
            <DataTableBody className="[&>tr>td:first-child]:pl-6 [&>tr>td:last-child]:pr-6">
              {paginatedHoldings.map(holding => (
                <tr key={`${holding.accountId}-${holding.instrumentId}`} className="transition-colors hover:bg-surface-2/50">
                  <td className="px-4 py-2.5">
                    <Button
                      variant="tertiary"
                      onClick={() => onSelectHolding(holding)}
                      aria-label={`${holding.symbol} · ${holding.name}`}
                      className="group -ml-2 flex h-auto min-h-0 w-[calc(100%+0.5rem)] items-center justify-start gap-3 rounded-control px-2 py-1.5 text-left font-normal lg:min-h-0"
                    >
                      <TickerTile symbol={holding.symbol} className="size-9" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-label font-semibold text-foreground underline-offset-2 group-hover:underline">{holding.symbol} <span className="font-normal text-muted-foreground">{holding.type === 'MutualFund' ? 'Mutual fund' : holding.type}</span></span>
                        <span className="block truncate text-caption text-muted-foreground" title={holding.name}>
                          {portfolio.accounts.length > 1 && <span className="@4xl:hidden">{holding.accountName} · </span>}{holding.name}
                        </span>
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden="true" />
                    </Button>
                  </td>
                  <td className="hidden px-3 py-2.5 text-muted-foreground @4xl:table-cell"><span className="block truncate" title={holding.accountName}>{holding.accountName}</span></td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">{masked ? '••••' : number(holding.units, 8)}</td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">{masked ? '••••' : holding.latestPriceNative === undefined ? <span className="text-muted-foreground">No price yet</span> : money(holding.latestPriceNative, holding.currency)}</td>
                  <td className="px-3 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">{masked ? '••••' : holding.valueApp === undefined ? <span className="font-normal text-muted-foreground">{missingValueLabel(holding)}</span> : money(holding.valueApp, currency)}</td>
                  <td className={cn('hidden px-3 py-2.5 text-right whitespace-nowrap tabular-nums @4xl:table-cell', masked ? '' : gainTone(holding.dailyChangeApp))}>{masked ? '••••' : holding.dailyChangeApp === undefined ? '—' : `${holding.dailyChangeApp > 0 ? '+' : ''}${money(holding.dailyChangeApp, currency)}`}</td>
                  <td className={cn('px-4 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums', masked ? '' : gainTone(holding.unrealisedProfitLossApp))}>
                    {masked ? '••••' : holding.unrealisedProfitLossApp === undefined ? '—' : (
                      <>
                        {holding.unrealisedProfitLossApp > 0 ? '+' : ''}{money(holding.unrealisedProfitLossApp, currency)}
                        {returnPercent(holding) && <span className="block text-caption font-normal">{returnPercent(holding)}</span>}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </DataTableBody>
          </DataTable>
        </>
      )}
      {/* A pager under three rows only said "page 1 of 1"; it appears once there is a second page. */}
      {total > PAGE_SIZES[0] ? (
        <DataTableFooter>
          <DataTablePagination
            centerOnMobile
            currentPage={page}
            pageSize={pageSize}
            totalItems={total}
            totalPages={pages}
            pageSizeOptions={PAGE_SIZES}
            onPageChange={setPage}
            onPageSizeChange={value => { setPageSize(value as (typeof PAGE_SIZES)[number]); setPage(1) }}
          />
        </DataTableFooter>
      ) : <div className="h-2" />}
    </section>
  )
}
