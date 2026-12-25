import type { InvestmentPortfolio } from '../types'

export type InvestmentMarketValue =
  | { kind: 'known'; worth: number; sent: number; gain: number }
  /** The broker holds money but a price or rate is missing, so its worth today is unknown. */
  | { kind: 'unknown' }

/**
 * What the investments are worth at today's prices beside what was sent to the broker (external
 * deposits less withdrawals; an exchange inside the broker sends nothing), for the Accounts total.
 * Ledger accounts record money sent, never market moves, so the gain is the one figure the ledger
 * cannot know; it is read from the investment ledger, never written back. Both figures are at
 * today's exchange rate (constant currency), so a change of app currency rescales the gain
 * rather than recomputing it.
 *
 * Absent (null) when there is nothing invested, when a cached portfolio is still in the previous
 * app currency (the two totals cannot be added honestly), or before the portfolio has loaded.
 */
export function investmentMarketValue(
  portfolio: Pick<InvestmentPortfolio, 'appCurrency' | 'summary'> & { accounts: ReadonlyArray<{ isArchived: boolean }> } | null,
  ledgerCurrency: string,
): InvestmentMarketValue | null {
  if (!portfolio || portfolio.appCurrency.toUpperCase() !== ledgerCurrency.toUpperCase()) return null
  if (!portfolio.accounts.some(account => !account.isArchived)) return null
  const { totalValue, netDeposits } = portfolio.summary
  const gain = totalInvestmentGain(portfolio.summary)
  if (totalValue === undefined || netDeposits === undefined || gain === undefined) return { kind: 'unknown' }
  if (totalValue === 0 && netDeposits === 0) return null
  return { kind: 'known', worth: totalValue, sent: netDeposits, gain }
}

/** What the portfolio is worth beyond the money sent to the broker; unknown while either side is. */
export function totalInvestmentGain({ totalValue, netDeposits }: Pick<InvestmentPortfolio['summary'], 'totalValue' | 'netDeposits'>): number | undefined {
  return totalValue === undefined || netDeposits === undefined ? undefined : Math.round((totalValue - netDeposits) * 100) / 100
}

/** True when every holding lacking a market price is a custom/manual instrument. */
export function hasOnlyManualUnpricedHoldings(
  holdings: ReadonlyArray<Pick<InvestmentPortfolio['holdings'][number], 'instrumentId' | 'latestPriceNative'>>,
  instruments: ReadonlyArray<Pick<InvestmentPortfolio['instruments'][number], 'id' | 'isCustom'>>,
): boolean {
  const isCustomById = new Map(instruments.map(item => [item.id, item.isCustom]))
  const missingPrice = holdings.filter(holding => holding.latestPriceNative === undefined)
  return missingPrice.length > 0 && missingPrice.every(holding => isCustomById.get(holding.instrumentId) === true)
}
