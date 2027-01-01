import type { ReactNode } from 'react'
import type { InvestmentCurrencySummary, InvestmentPortfolio } from '../../types'
import { cn, formatCurrencyVal } from '../../lib/utils'
import { AvailableCash } from './AvailableCash'
import { figureTone } from './figureTone'

interface BreakdownRow {
  label: string
  value: string
  /** The figure behind a gain or loss, which takes its colour. */
  move?: number
  quiet?: boolean
}

/**
 * What sits behind the three headline figures: the cash, the cost, the money sent and what has been
 * earned. Each group is explained once, in a sentence, rather than by a help button on every row.
 */
export function PortfolioBreakdown({ portfolio, masked }: { portfolio: InvestmentPortfolio; masked: boolean }) {
  const { summary, appCurrency } = portfolio
  const known = (value: number | undefined, text: (value: number) => string) =>
    value === undefined ? 'Not available yet' : masked ? '••••' : text(value)
  const plain = (value?: number) => known(value, amount => formatCurrencyVal(amount, appCurrency))
  const signed = (value?: number) => known(value, amount => `${amount > 0 ? '+' : ''}${formatCurrencyVal(amount, appCurrency)}`)
  const percent = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(1)}%`

  const earmarked = summary.growthContributions ?? 0
  const waiting = summary.netDeposits === undefined ? undefined : earmarked - summary.netDeposits
  const oversent = waiting !== undefined && waiting < -0.005

  return (
    <div className="space-y-6">
      <AvailableCash portfolio={portfolio} masked={masked} />
      <Group
        title="What you hold"
        explanation="What your shares and funds are worth at their latest saved prices, next to what you paid for the ones you still have. Nothing is locked in until you sell."
        masked={masked}
        rows={[
          { label: 'Investments', value: plain(summary.marketValue) },
          { label: 'Cost of holdings', value: plain(summary.costBasis) },
          {
            label: 'On-paper gain or loss',
            value: `${signed(summary.unrealisedProfitLoss)}${masked || summary.unrealisedProfitLoss === undefined || summary.unrealisedPercent === undefined ? '' : ` · ${percent(summary.unrealisedPercent)}`}`,
            move: summary.unrealisedProfitLoss,
          },
        ]}
      />
      <Group
        title="Money in"
        explanation="What your budget has set aside for investing, and how much of it has reached your broker. Money you withdrew counts as not sent; exchanging currency there sends nothing."
        masked={masked}
        rows={[
          { label: 'Set aside to invest', value: plain(earmarked) },
          { label: 'Sent to broker', value: plain(summary.netDeposits) },
          { label: !masked && oversent ? 'More sent than set aside' : 'Waiting to be sent', value: plain(waiting === undefined ? undefined : oversent ? -waiting : Math.max(0, waiting)) },
        ]}
      />
      <Group
        title="Earned so far"
        explanation="Profit or loss locked in by selling, and payouts, both after fees and tax. The yearly return needs a year of history; it weighs when your money went in and out."
        masked={masked}
        rows={[
          { label: 'Already banked', value: signed(summary.realisedProfitLoss), move: summary.realisedProfitLoss },
          { label: 'Dividends received', value: plain(summary.netDividends) },
          { label: 'Yearly return', value: known(summary.annualReturn, value => `${percent(value * 100)} a year`), move: summary.annualReturn },
        ]}
      />
      <ForeignCurrencies currencies={summary.currencies ?? []} appCurrency={appCurrency} masked={masked} />
    </div>
  )
}

function GroupHeading({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <h3 className="text-label font-medium text-foreground">{title}</h3>
      <p className="mt-0.5 text-caption text-muted-foreground">{children}</p>
    </>
  )
}

function Group({ title, explanation, rows, masked }: { title: string; explanation: string; rows: BreakdownRow[]; masked: boolean }) {
  return (
    <section aria-label={title}>
      <GroupHeading title={title}>{explanation}</GroupHeading>
      <dl className="mt-1.5 divide-y divide-border/50">
        {rows.map(row => (
          <div key={row.label} className="flex min-h-10 items-center justify-between gap-3 py-1">
            <dt className="min-w-0 text-label text-muted-foreground">{row.label}</dt>
            <dd className={cn('shrink-0 text-right text-label font-semibold tabular-nums', masked ? 'text-foreground' : figureTone(row.move))}>{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

const rateFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 })

/** Each foreign balance and gain in its own currency, beside today's reference rate. */
function ForeignCurrencies({ currencies, appCurrency, masked }: {
  currencies: InvestmentCurrencySummary[]
  appCurrency: string
  masked: boolean
}) {
  const home = appCurrency.toUpperCase()
  const foreign = currencies.filter(value => value.currency.toUpperCase() !== home)
  if (foreign.length === 0) return null
  return (
    <section aria-label="Other currencies">
      <GroupHeading title="Other currencies">
        Every figure in {home} uses today’s exchange rate, for what you paid and what it is worth alike. A change in the rate is never counted as a gain or loss.
      </GroupHeading>
      <ul aria-label="Each currency" className="mt-1.5 divide-y divide-border/50">
        {foreign.map(({ currency, totalValue, unrealisedProfitLoss: gain, unrealisedPercent: percent, rateToAppCurrency }) => (
          <li key={currency} className="flex items-start justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <p className="text-label text-muted-foreground">In {currency}</p>
              <p className="text-caption tabular-nums text-muted-foreground">
                {rateToAppCurrency === undefined ? `No ${currency}/${home} rate today` : `1 ${currency} = ${rateFormat.format(rateToAppCurrency)} ${home} today`}
              </p>
            </div>
            <div className="shrink-0 text-right tabular-nums">
              <p className="text-label font-semibold text-foreground">{totalValue === undefined ? 'No price yet' : masked ? '••••' : formatCurrencyVal(totalValue, currency)}</p>
              {gain !== undefined && (
                <p className="text-caption text-muted-foreground">
                  <span className={cn('font-semibold', masked ? 'text-foreground' : figureTone(gain))}>
                    {masked ? '••••' : `${gain > 0 ? '+' : ''}${formatCurrencyVal(gain, currency)}${percent === undefined ? '' : ` · ${percent > 0 ? '+' : ''}${percent.toFixed(1)}%`}`}
                  </span>{' '}on paper
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
