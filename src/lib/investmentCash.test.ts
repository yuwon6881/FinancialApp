import { describe, expect, it } from 'vitest'
import { cashByCurrency } from './investmentCash'

const balance = (accountId: string, currency: string, amount: number, amountApp?: number) =>
  ({ accountId, accountName: accountId.toUpperCase(), currency, amount, amountApp })

describe('cashByCurrency', () => {
  it('adds up each currency across accounts, most valuable first', () => {
    const result = cashByCurrency([
      balance('a', 'MYR', 640, 640), balance('b', 'USD', 200, 800), balance('a', 'usd', 1000, 4000),
    ])
    expect(result.map(entry => [entry.currency, entry.amount, entry.amountApp])).toEqual([['USD', 1200, 4800], ['MYR', 640, 640]])
    expect(result[0].accounts.map(account => [account.name, account.amount])).toEqual([['A', 1000], ['B', 200]])
  })

  it('leaves out empty balances and keeps overdrawn ones', () => {
    const result = cashByCurrency([balance('a', 'SGD', 0, 0), balance('a', 'USD', -50, -200), balance('a', 'MYR', 10, 10)])
    expect(result.map(entry => entry.currency)).toEqual(['MYR', 'USD'])
  })

  it('never converts a currency that is missing a rate', () => {
    const result = cashByCurrency([balance('a', 'EUR', 100), balance('b', 'EUR', 5, 25), balance('a', 'MYR', 1, 1)])
    expect(result.map(entry => [entry.currency, entry.amountApp])).toEqual([['MYR', 1], ['EUR', undefined]])
  })
})
