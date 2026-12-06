import { useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import type { InvestmentCurrencySummary, InvestmentPortfolio } from '../../types'
import { hasOnlyManualUnpricedHoldings, investmentMarketValue } from '../../lib/investmentMarketValue'
import { InfoHint } from '../ui/InfoHint'
import { AmountText } from '../ui/AmountText'
import { Button } from '../ui/Button'
import { BottomSheet } from '../ui/BottomSheet'
import { useIsExpanded } from '../../lib/breakpoints'
import { formatCurrencyVal } from '../../lib/utils'
import { cn } from '../../lib/utils'
import { panelClass } from '../ui/panelStyles'
import { WorthGainChip } from './WorthGainChip'

const money = (value: number, currency: string) =>
  formatCurrencyVal(value, currency)

interface SummaryMetric {
  label: string
  value: string
  hint: string
  color?: string
}

const positiveTone = 'text-emerald-600 dark:text-emerald-400'
const negativeTone = 'text-red-600 dark:text-red-400'

/**
 * The investments hero leads with total worth, then shows market changes and foreign balances
 * before the breakdown of money in and earnings.
 */
export const SummaryCards = ({ portfolio, masked, actions }: {
  portfolio: InvestmentPortfolio
  masked: boolean
  /** The page's record and refresh actions, set at the foot of the hero. */
  actions?: ReactNode
}) => {
  const [breakdownOpen, setBreakdownOpen] = useState(false)
  const isExpanded = useIsExpanded()
  const currency = portfolio.appCurrency
  const format = (value?: number) => value === undefined ? 'Not available yet' : masked ? '••••' : money(value, currency)
  const signed = (value?: number) => value === undefined
    ? 'Not available yet'
    : masked ? '••••' : `${value > 0 ? '+' : ''}${money(value, currency)}`
  const unrealised = portfolio.summary.unrealisedProfitLoss
  const realised = portfolio.summary.realisedProfitLoss
  const daily = portfolio.summary.dailyChange
  const percent = portfolio.summary.unrealisedPercent
  const annualReturn = portfolio.summary.annualReturn
  const totalValue = portfolio.summary.totalValue
  const brokerComparison = investmentMarketValue(portfolio, currency)

  const tone = (value?: number) => {
    // An unknown figure is quiet, not a warning: it is waiting on prices, nothing is wrong.
    if (value === undefined) return 'text-muted-foreground'
    if (value > 0) return positiveTone
    if (value < 0) return negativeTone
    return 'text-foreground'
  }

  const earmarked = portfolio.summary.growthContributions ?? 0
  const sentToBroker = portfolio.summary.netDeposits
  const undeployed = sentToBroker === undefined ? undefined : earmarked - sentToBroker

  const groups: BreakdownGroup[] = [
    {
      label: 'Money in',
      hint: 'What your budget set aside for investing, and how much of it has reached your broker.',
      rows: [
        {
          label: 'Set aside to invest',
          value: format(earmarked),
          hint: 'Total your budget has earmarked for investing so far.',
        },
        { label: 'Sent to broker', value: format(sentToBroker), hint: 'Deposits into your broker accounts, less withdrawals. Exchanging currency inside the broker sends nothing.', color: sentToBroker === undefined ? 'text-muted-foreground' : undefined },
        undeployed !== undefined && undeployed < -0.005
          ? {
              label: 'More sent than set aside',
              value: format(Math.abs(undeployed)),
              hint: 'Your broker received more than you set aside in Growth.',
              color: 'text-muted-foreground',
            }
          : {
              label: 'Waiting to be sent',
              value: format(undeployed === undefined ? undefined : Math.max(0, undeployed)),
              hint: 'Earmarked money your broker has not received yet: what you set aside minus what you sent.',
              color: (undeployed ?? 0) > 0.005 ? 'text-foreground' : positiveTone,
            },
      ],
    },
    {
      label: 'Earned so far',
      hint: 'What your investments have paid out, what you locked in by selling, and how the portfolio has performed.',
      rows: [
        { label: 'Already banked', value: signed(realised), hint: 'Profit or loss locked in on investments you have sold, after fees and taxes.', color: tone(realised) },
        { label: 'Dividends received', value: format(portfolio.summary.netDividends), hint: 'Payouts your investments have paid you, after any tax withheld.' },
        {
          label: 'Yearly return',
          value: annualReturn === undefined ? 'Not available yet' : masked ? '••••' : `${annualReturn > 0 ? '+' : ''}${(annualReturn * 100).toFixed(1)}% a year`,
          hint: 'Available after a year of funding history. Annualised return based on when money went in or out and the latest saved value of your investments and broker cash. It uses the amounts you actually exchanged and the same current exchange rates for every date.',
          color: tone(annualReturn),
        },
      ],
    },
  ]

  // The three facts that say what the total is made of. They replace the old "Made up of" group
  // rather than repeating it, so each figure appears once on the page.
  const facts: Array<{ label: string; value?: number; hint: string }> = [
    { label: 'Investments', value: portfolio.summary.marketValue, hint: 'Value of the shares and funds you hold, at their latest saved prices.' },
    { label: 'Broker cash', value: portfolio.summary.cashValue, hint: 'Money sitting uninvested in your broker accounts.' },
    { label: 'Cost of holdings', value: portfolio.summary.costBasis, hint: 'What you paid for the investments you still hold, shown at today’s rates.' },
  ]

  const gainPercent = percent === undefined ? '' : ` · ${percent > 0 ? '+' : ''}${percent.toFixed(1)}%`

  return (
    <section aria-label="Investment summary" className={cn('@container overflow-hidden', panelClass)}>
      <div className="p-5 sm:p-6">
        <div className="flex items-center gap-1">
          <h2 className="text-label text-muted-foreground">Portfolio value</h2>
          <InfoHint label="portfolio value" text="The latest saved value of your investments plus broker cash. The comparison uses deposits minus withdrawals, with both amounts shown at today’s exchange rates." />
        </div>
        <div data-testid="investment-total" className="mt-1 min-w-0">
          {totalValue === undefined
            ? <p className="text-title text-muted-foreground">Not available yet</p>
            : <AmountText value={totalValue} currency={currency} isMasked={masked} className="text-display text-foreground @xs:text-hero" />}
        </div>
        {!masked && brokerComparison?.kind === 'known' && (
          <WorthGainChip gain={brokerComparison.gain} money={value => money(value, currency)} className="mt-1.5" />
        )}
        {(unrealised !== undefined || daily !== undefined) && (
          <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2">
            {unrealised !== undefined && (
              <div className="relative flex min-h-11 flex-col justify-center pr-12 lg:pr-10">
                <dt className="text-caption text-muted-foreground">
                  On-paper gain or loss
                  <InfoHint label="on-paper gain or loss" text="The value of the investments you still hold minus what you paid for them. For holdings in one currency, the same rate converts both the value and cost, so the percentage stays the same." className="absolute top-1/2 right-0 -translate-y-1/2 sm:size-11 lg:size-9" />
                </dt>
                <dd className={cn('mt-0.5 text-body font-semibold tabular-nums', masked ? 'text-foreground' : tone(unrealised))}>
                  {masked ? '••••' : `${signed(unrealised)}${gainPercent}`}
                </dd>
              </div>
            )}
            {daily !== undefined && (
              <div className="relative flex min-h-11 flex-col justify-center pr-12 lg:pr-10">
                <dt className="text-caption text-muted-foreground">
                  Latest move
                  <InfoHint label="latest move" text="The change between your funds’ two latest saved prices. Those prices can be from an earlier market day." className="absolute top-1/2 right-0 -translate-y-1/2 sm:size-11 lg:size-9" />
                </dt>
                <dd className={cn('mt-0.5 text-body font-semibold tabular-nums', masked ? 'text-foreground' : tone(daily))}>{signed(daily)}</dd>
              </div>
            )}
          </dl>
        )}
        {totalValue === undefined && (
          <p className="mt-2 text-label text-muted-foreground">
            {hasOnlyManualUnpricedHoldings(portfolio.holdings, portfolio.instruments)
              ? 'Total worth unavailable for manual investments without price history'
              : 'Waiting on prices or today’s exchange rate'}
          </p>
        )}
        <ForeignCurrencies currencies={portfolio.summary.currencies ?? []} appCurrency={currency} masked={masked} tone={tone} />

        <dl className="mt-5 grid grid-cols-1 divide-y divide-foreground/10 rounded-control inset-group px-3.5 @md:grid-cols-3 @md:divide-x @md:divide-y-0 @md:px-0 @md:py-3">
          {facts.map(fact => (
            <div key={fact.label} className="flex min-h-10 min-w-0 items-center justify-between gap-3 py-2 @md:block @md:min-h-0 @md:px-4 @md:py-0">
              <dt className="flex min-w-0 items-center gap-0.5 text-label text-muted-foreground @md:text-caption">
                <span className="truncate">{fact.label}</span>
                {/* Below the expanded tier every button keeps a 44px floor (index.css); the negative margin
                    lets that target overhang the line instead of making the label row 44px tall. */}
                <span className="hidden -my-3.5 @md:inline-flex lg:my-0"><InfoHint label={fact.label} text={fact.hint} /></span>
              </dt>
              <dd className="min-w-0 shrink-0 text-label font-semibold text-foreground @md:mt-0.5 @md:truncate @md:text-body">
                {fact.value === undefined
                  ? <span className="font-normal text-muted-foreground" title="Not available yet">—<span className="sr-only">Not available yet</span></span>
                  : <AmountText value={fact.value} currency={currency} isMasked={masked} />}
              </dd>
            </div>
          ))}
        </dl>

      </div>

      {/* At the expanded tier the breakdown stays open below the facts; narrower, it is one tap away
          in a sheet rather than a fold that pushes the page's actions down. */}
      {isExpanded ? (
        <div className="grid grid-cols-2 gap-x-10 gap-y-5 border-t border-border/60 px-6 py-5">
          <BreakdownGroups groups={groups} />
        </div>
      ) : (
        <>
          <Button
            variant="tertiary"
            aria-haspopup="dialog"
            onClick={() => setBreakdownOpen(true)}
            className="flex w-full justify-between rounded-none border-x-0 border-b-0 border-t border-t-border/60 px-5 text-muted-foreground hover:bg-surface-2/60 hover:text-foreground active:scale-100 active:bg-surface-3 transition-colors duration-120 ease-fluid sm:px-6"
          >
            <span>Show breakdown</span>
            <ChevronRight className="size-4" aria-hidden="true" />
          </Button>
          <BottomSheet
            isOpen={breakdownOpen}
            onClose={() => setBreakdownOpen(false)}
            title="Portfolio breakdown"
            description="Money you put in, and what it has earned so far."
            maxWidthClassName="max-w-lg"
          >
            <div className="space-y-5">
              <BreakdownGroups groups={groups} />
            </div>
          </BottomSheet>
        </>
      )}

      {actions && <div className="border-t border-border/60 px-5 py-4 sm:px-6">{actions}</div>}
    </section>
  )
}

type BreakdownGroup = { label: string; hint: string; rows: SummaryMetric[] }

/** "Money in" and "Earned so far": shared by the inline breakdown and its sheet. */
function BreakdownGroups({ groups }: { groups: BreakdownGroup[] }) {
  return groups.map(({ label, hint, rows }) => (
    <div key={label} className="min-w-0">
      <div className="flex items-center gap-1">
        <h3 className="text-label font-medium text-foreground">{label}</h3>
        <InfoHint label={label} text={hint} />
      </div>
      <dl className="mt-1 divide-y divide-border/50">
        {rows.map(row => (
          <div key={row.label} className="flex min-h-10 items-center justify-between gap-3 py-0.5">
            <dt className="flex min-w-0 items-center gap-0.5 text-label text-muted-foreground">
              <span className="truncate">{row.label}</span>
              <InfoHint label={row.label} text={row.hint} />
            </dt>
            <dd className={cn('shrink-0 text-right text-label font-semibold tabular-nums', row.color ?? 'text-foreground')}>{row.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  ))
}

/**
 * Show each foreign balance and gain in its own currency alongside today's reference rate.
 */
function ForeignCurrencies({ currencies, appCurrency, masked, tone }: {
  currencies: InvestmentCurrencySummary[]
  appCurrency: string
  masked: boolean
  tone: (value?: number) => string
}) {
  const home = appCurrency.toUpperCase()
  const foreign = currencies.filter(value => value.currency.toUpperCase() !== home)
  if (foreign.length === 0) return null
  const rateFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 })
  return (
    <ul aria-label="Each currency" className="mt-4 divide-y divide-border/60 border-y border-border/60">
      {foreign.map(item => {
        const gain = item.unrealisedProfitLoss
        const percent = item.unrealisedPercent
        return (
          <li key={item.currency} className="grid gap-x-6 gap-y-1.5 py-2.5 @lg:grid-cols-[minmax(9rem,auto)_minmax(0,1fr)_auto] @lg:items-baseline">
            <div className="flex flex-wrap items-baseline gap-x-2 text-label">
              <span className="text-muted-foreground">In {item.currency}</span>
              <span className="font-semibold tabular-nums text-foreground">{item.totalValue === undefined ? 'No price yet' : masked ? '••••' : money(item.totalValue, item.currency)}</span>
            </div>
            <div className="text-caption text-muted-foreground">
              {gain !== undefined && (
                <>
                  <span className={cn('font-semibold tabular-nums', masked ? 'text-foreground' : tone(gain))}>
                    {masked ? '••••' : `${gain > 0 ? '+' : ''}${money(gain, item.currency)}${percent === undefined ? '' : ` · ${percent > 0 ? '+' : ''}${percent.toFixed(1)}%`}`}
                  </span>{' '}on paper
                </>
              )}
            </div>
            <span className="text-caption tabular-nums text-muted-foreground empty:hidden">
              {item.rateToAppCurrency === undefined
                ? `No ${item.currency}/${home} rate today`
                : `1 ${item.currency} = ${rateFormat.format(item.rateToAppCurrency)} ${home} today`}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
