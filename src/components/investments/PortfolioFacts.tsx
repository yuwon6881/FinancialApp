import type { InvestmentPortfolio } from '../../types'
import { cn, formatCurrencyVal } from '../../lib/utils'
import { AmountText } from '../ui/AmountText'
import { InfoHint } from '../ui/InfoHint'

/** What the holdings are worth, what they cost, and how far apart the two have moved. */
export function PortfolioFacts({ summary, currency, masked, tone }: {
  summary: InvestmentPortfolio['summary']
  currency: string
  masked: boolean
  tone: (value?: number) => string
}) {
  const percent = summary.unrealisedPercent
  const facts: Array<{ label: string; value?: number; hint: string; isMove?: boolean; percent?: string }> = [
    { label: 'Investments', value: summary.marketValue, hint: 'Value of the shares and funds you hold, at their latest saved prices.' },
    { label: 'Cost of holdings', value: summary.costBasis, hint: 'What you paid for the investments you still hold, shown at today’s rates.' },
    {
      label: 'On-paper gain or loss',
      value: summary.unrealisedProfitLoss,
      hint: 'The value of the investments you still hold minus what you paid for them. For holdings in one currency, the same rate converts both the value and cost, so the percentage stays the same.',
      isMove: true,
      percent: percent === undefined ? undefined : `${percent > 0 ? '+' : ''}${percent.toFixed(1)}%`,
    },
    { label: 'Latest move', value: summary.dailyChange, hint: 'The change between your funds’ two latest saved prices. Those prices can be from an earlier market day.', isMove: true },
  ]

  return (
    <dl className="mt-4 grid gap-y-1.5 @xs:grid-cols-2 @xs:gap-x-6 @xs:gap-y-3">
      {facts.map(fact => (
        <div key={fact.label} className="flex min-w-0 items-baseline justify-between gap-3 @xs:block">
          <dt className="flex items-center gap-1 text-caption text-muted-foreground">
            {fact.label}
            <InfoHint label={fact.label} text={fact.hint} />
          </dt>
          <dd className={cn('text-body font-semibold tabular-nums @max-xs:text-right @xs:mt-0.5', masked || !fact.isMove ? 'text-foreground' : tone(fact.value))}>
            {fact.value === undefined ? (
              <span className="font-normal text-muted-foreground" title="Not available yet">—<span className="sr-only">Not available yet</span></span>
            ) : masked || !fact.isMove ? (
              <AmountText value={fact.value} currency={currency} isMasked={masked} />
            ) : (
              <>
                {fact.value > 0 ? '+' : ''}{formatCurrencyVal(fact.value, currency)}
                {fact.percent && <span className="whitespace-nowrap"> · {fact.percent}</span>}
              </>
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}
