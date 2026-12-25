import { useRef, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import type { InvestmentPortfolio } from '../../types'
import { hasOnlyManualUnpricedHoldings, totalInvestmentGain } from '../../lib/investmentMarketValue'
import { InfoHint } from '../ui/InfoHint'
import { AmountText } from '../ui/AmountText'
import { Button } from '../ui/Button'
import { BottomSheet } from '../ui/BottomSheet'
import { cn, formatCurrencyVal } from '../../lib/utils'
import { panelClass } from '../ui/panelStyles'
import { figureTone } from './figureTone'
import { PortfolioBreakdown } from './PortfolioBreakdown'

/**
 * The investments hero answers two questions: what is it worth, and am I up or down. Three figures
 * and the line behind them; the cost, cash and earnings are one tap away in the breakdown.
 */
export const SummaryCards = ({ portfolio, masked, chart, actions }: {
  portfolio: InvestmentPortfolio
  masked: boolean
  /** The value over time, set beside the figures once there is room. */
  chart?: ReactNode
  /** The page's record and refresh actions, set at the foot of the card. */
  actions?: ReactNode
}) => {
  const [breakdownOpen, setBreakdownOpen] = useState(false)
  const breakdownRef = useRef<HTMLDivElement>(null)
  const currency = portfolio.appCurrency
  const { totalValue, dailyChange } = portfolio.summary

  return (
    <section aria-label="Investment summary" className={cn('@container overflow-hidden', panelClass)}>
      <div className="grid gap-4 p-5 sm:p-6 @4xl:grid-cols-[minmax(14.5rem,17.5rem)_minmax(0,1fr)] @4xl:gap-0">
        <div className="flex min-w-0 flex-col @4xl:pr-7">
          <div className="flex items-center gap-1">
            <h2 className="text-label text-muted-foreground">Portfolio value</h2>
            <InfoHint
              label="portfolio value"
              text="Your investments and broker cash at their latest saved prices and today’s exchange rates. Total gain is that value minus the money you sent to your broker. The latest move is the change between the two latest saved prices, which can be from an earlier market day."
            />
          </div>
          <div data-testid="investment-total" className="mt-1 min-w-0">
            {totalValue === undefined
              ? <p className="text-title text-muted-foreground">Not available yet</p>
              : <AmountText value={totalValue} currency={currency} isMasked={masked} className="text-display text-foreground @xs:text-hero" />}
          </div>
          {totalValue === undefined && (
            <p className="mt-2 text-label text-muted-foreground">
              {hasOnlyManualUnpricedHoldings(portfolio.holdings, portfolio.instruments)
                ? 'Total worth unavailable for manual investments without price history'
                : 'Waiting on prices or today’s exchange rate'}
            </p>
          )}
          <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 @4xl:mt-6 @4xl:grid-cols-1 @4xl:gap-y-3.5">
            <Move label="Total gain" value={totalInvestmentGain(portfolio.summary)} currency={currency} masked={masked} />
            <Move label="Latest move" value={dailyChange} currency={currency} masked={masked} />
          </dl>
        </div>
        {chart && (
          <div className="min-w-0 border-t border-border/50 pt-3.5 @4xl:border-l @4xl:border-t-0 @4xl:border-border/60 @4xl:pl-7 @4xl:pt-0">
            {chart}
          </div>
        )}
      </div>

      {/* In a sheet at every width, so opening it never pushes the page's actions down. */}
      <Button
        variant="tertiary"
        aria-haspopup="dialog"
        onClick={() => setBreakdownOpen(true)}
        className="flex w-full justify-between rounded-none border-x-0 border-b-0 border-t border-t-border/60 px-5 text-foreground hover:bg-surface-2/60 active:scale-100 active:bg-surface-3 transition-colors duration-120 ease-fluid sm:px-6"
      >
        <span>Cost, cash and earnings</span>
        <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
      </Button>
      <BottomSheet
        isOpen={breakdownOpen}
        onClose={() => setBreakdownOpen(false)}
        title="Portfolio breakdown"
        maxWidthClassName="max-w-lg"
        initialFocusRef={breakdownRef}
      >
        <div ref={breakdownRef} tabIndex={-1} className="@container outline-none">
          <PortfolioBreakdown portfolio={portfolio} masked={masked} />
        </div>
      </BottomSheet>

      {actions && <div className="border-t border-border/60 px-5 py-4 sm:px-6">{actions}</div>}
    </section>
  )
}

function Move({ label, value, currency, masked }: { label: string; value?: number; currency: string; masked: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className={cn('mt-0.5 truncate text-subsection tabular-nums', masked ? 'text-foreground' : figureTone(value))}>
        {value === undefined
          ? <span className="font-normal text-muted-foreground" title="Not available yet">—<span className="sr-only">Not available yet</span></span>
          : masked ? <AmountText value={0} isMasked /> : `${value > 0 ? '+' : ''}${formatCurrencyVal(value, currency)}`}
      </dd>
    </div>
  )
}
