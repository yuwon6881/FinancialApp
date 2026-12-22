import type { InvestmentPortfolio } from '../types'

export interface CurrencyCash {
  currency: string
  /** In its own currency, across every broker account. */
  amount: number
  /** At today's rate. Absent when any part of it has no rate. */
  amountApp?: number
  /** Which broker accounts it sits in, largest first. */
  accounts: Array<{ id: string; name: string; amount: number }>
}

const CENT = 0.005

/**
 * Uninvested broker cash, one entry per currency with the most valuable first. Empty balances are
 * left out; overdrawn ones stay, because they are owed and already lower the total.
 */
export function cashByCurrency(balances: InvestmentPortfolio['cashBalances']): CurrencyCash[] {
  const byCurrency = new Map<string, CurrencyCash>()
  for (const balance of balances) {
    if (Math.abs(balance.amount) < CENT) continue
    const currency = balance.currency.toUpperCase()
    const entry = byCurrency.get(currency) ?? { currency, amount: 0, amountApp: 0, accounts: [] }
    entry.amount += balance.amount
    entry.amountApp = entry.amountApp === undefined || balance.amountApp === undefined
      ? undefined
      : entry.amountApp + balance.amountApp
    entry.accounts.push({ id: balance.accountId, name: balance.accountName, amount: balance.amount })
    byCurrency.set(currency, entry)
  }
  const worth = (entry: CurrencyCash) => entry.amountApp ?? Number.NEGATIVE_INFINITY
  return [...byCurrency.values()]
    .map(entry => ({ ...entry, accounts: entry.accounts.sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name)) }))
    .sort((a, b) => (worth(a) === worth(b) ? a.currency.localeCompare(b.currency) : worth(b) - worth(a)))
}
