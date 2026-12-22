import type { ReactNode } from 'react'
import type { InvestmentPortfolio } from '../../types'
import { cashByCurrency, type CurrencyCash } from '../../lib/investmentCash'
import { cn, formatCurrencyVal } from '../../lib/utils'
import { AmountText } from '../ui/AmountText'
import { InfoHint } from '../ui/InfoHint'
import { TickerTile } from './HoldingsList'

const currencyNames = new Intl.DisplayNames(undefined, { type: 'currency' })

/** "US Dollar" for USD; a code the browser does not know stays as it is. */
const currencyName = (code: string) => {
  try { return currencyNames.of(code) ?? code } catch { return code }
}

const negativeTone = 'text-red-600 dark:text-red-400'

/** Money at the brokers that is not invested yet: the total, then what each currency holds. */
export function AvailableCash({ portfolio, masked, action, className }: {
  portfolio: InvestmentPortfolio
  masked: boolean
  action?: ReactNode
  className?: string
}) {
  const home = portfolio.appCurrency.toUpperCase()
  const rows = cashByCurrency(portfolio.cashBalances)
  const { cashValue, totalValue } = portfolio.summary
  const share = !masked && cashValue !== undefined && cashValue > 0 && totalValue !== undefined && totalValue > 0
    ? Math.round(cashValue / totalValue * 100)
    : undefined
  // A single pot already in the app currency is the total itself.
  const repeatsTotal = rows.length === 1 && rows[0].currency === home && rows[0].accounts.length === 1

  return (
    <section aria-labelledby="available-cash-title" className={cn('min-w-0 rounded-control inset-group p-4', className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
        <div className="flex items-center gap-1">
          <h3 id="available-cash-title" className="text-label text-muted-foreground">Available cash</h3>
          <InfoHint label="available cash" text="Money in your broker accounts that is not invested yet. Other currencies are converted at today’s exchange rate." />
        </div>
        {share !== undefined && <p className="text-caption text-muted-foreground">{share < 1 ? 'Under 1' : share}% of portfolio</p>}
      </div>
      <div data-testid="available-cash-total" className="mt-1">
        {cashValue === undefined
          ? <p className="text-body text-muted-foreground">{rows.length > 0 ? 'Total waiting on today’s exchange rate' : 'Not available yet'}</p>
          : <AmountText value={cashValue} currency={portfolio.appCurrency} isMasked={masked} className={cn('text-title', !masked && cashValue < 0 ? negativeTone : 'text-foreground')} />}
      </div>
      {rows.length > 0 && !repeatsTotal && (
        <ul aria-label="Available cash by currency" className="mt-3 divide-y divide-foreground/10 border-t border-foreground/10">
          {rows.map(row => <CurrencyRow key={row.currency} row={row} home={home} masked={masked} showAccounts={portfolio.accounts.length > 1} />)}
        </ul>
      )}
      {action && <div className={cn(rows.length > 0 && !repeatsTotal ? 'border-t border-foreground/10 pt-3' : 'mt-3')}>{action}</div>}
    </section>
  )
}

function CurrencyRow({ row, home, masked, showAccounts }: { row: CurrencyCash; home: string; masked: boolean; showAccounts: boolean }) {
  const figure = (value: number) => masked ? '••••' : formatCurrencyVal(value, row.currency)
  const overdrawn = !masked && row.amount < 0
  const split = showAccounts && row.accounts.length > 1
  return (
    <li className="py-2.5">
      <div className="flex items-center gap-3">
        <TickerTile symbol={row.currency} className="size-9" />
        <div className="min-w-0 flex-1">
          <p className="text-label font-medium text-foreground">{currencyName(row.currency)}</p>
          {showAccounts && <p className="break-words text-caption text-muted-foreground">{split ? `${row.accounts.length} accounts` : row.accounts[0].name}</p>}
        </div>
        <div className="shrink-0 text-right tabular-nums">
          <p className={cn('text-body font-semibold', overdrawn ? negativeTone : 'text-foreground')}>{figure(row.amount)}</p>
          {overdrawn && <p className={cn('text-caption', negativeTone)}>Overdrawn</p>}
          {row.currency !== home && !masked && (
            <p className="text-caption text-muted-foreground">
              {row.amountApp === undefined ? `No ${home} rate today` : `≈ ${formatCurrencyVal(row.amountApp, home)}`}
            </p>
          )}
        </div>
      </div>
      {split && (
        <ul aria-label={`Accounts holding ${row.currency}`} className="mt-1.5 space-y-0.5 pl-12 text-caption text-muted-foreground">
          {row.accounts.map(account => (
            <li key={account.id} className="flex justify-between gap-3">
              <span className="min-w-0 break-words">{account.name}</span>
              <span className={cn('shrink-0 tabular-nums', !masked && account.amount < 0 && negativeTone)}>{figure(account.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}
