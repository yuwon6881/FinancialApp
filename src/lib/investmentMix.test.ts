import { describe, expect, it } from 'vitest'
import type { InvestmentPortfolio } from '../types'
import { buildInvestmentMix } from './investmentMix'

type Holding = InvestmentPortfolio['holdings'][number]

const holding = (symbol: string, accountId: string, valueApp?: number, over: Partial<Holding> = {}): Holding => ({
  accountId, accountName: `Broker ${accountId}`, instrumentId: symbol, symbol, name: `${symbol} fund`,
  type: 'ETF', currency: 'USD', units: 1, averageCostNative: 10, valueApp, fxIncomplete: false, ...over,
})
const cash = (accountId: string, currency: string, amount: number, amountApp?: number) =>
  ({ accountId, accountName: `Broker ${accountId}`, currency, amount, amountApp })

describe('buildInvestmentMix', () => {
  const portfolio = {
    holdings: [
      holding('VOO', 'a', 300), holding('VOO', 'b', 100),
      holding('REIT', 'b', 500, { type: 'MutualFund', currency: 'MYR' }),
    ],
    cashBalances: [cash('a', 'USD', 20, 100)],
  }

  it('ranks funds with cash as one slice, and adds up one fund held in two accounts', () => {
    const { slices } = buildInvestmentMix(portfolio, 'fund')
    expect(slices.map(slice => [slice.label, slice.value, slice.share])).toEqual([
      ['REIT · REIT fund', 500, 50], ['VOO · VOO fund', 400, 40], ['Cash', 100, 10],
    ])
    expect(slices[1].holdings.map(item => [item.accountName, item.shareOfSleeve])).toEqual([['Broker a', 75], ['Broker b', 25]])
    expect(slices[2].holdings).toEqual([])
  })

  it('keeps two funds apart when they trade under one ticker on different exchanges', () => {
    const { slices } = buildInvestmentMix({
      holdings: [
        holding('CSPX', 'a', 300, { instrumentId: 'london', name: 'S&P 500 London' }),
        holding('CSPX', 'a', 100, { instrumentId: 'amsterdam', name: 'S&P 500 Amsterdam', currency: 'EUR' }),
      ],
      cashBalances: [],
    }, 'fund')
    expect(slices.map(slice => [slice.label, slice.value])).toEqual([['CSPX · S&P 500 London', 300], ['CSPX · S&P 500 Amsterdam', 100]])
  })

  it('puts cash with its account or currency, and never shows a type code', () => {
    expect(buildInvestmentMix(portfolio, 'account').slices.map(slice => [slice.label, slice.value])).toEqual([['Broker b', 600], ['Broker a', 400]])
    expect(buildInvestmentMix(portfolio, 'currency').slices.map(slice => [slice.label, slice.value])).toEqual([['USD', 500], ['MYR', 500]])
    expect(buildInvestmentMix(portfolio, 'kind').slices.map(slice => slice.label)).toEqual(['Mutual fund', 'ETF', 'Cash'])
  })

  it('counts what cannot be valued instead of drawing it as nothing', () => {
    const mix = buildInvestmentMix({
      holdings: [holding('VOO', 'a', 300), holding('NEW', 'a')],
      cashBalances: [cash('a', 'EUR', 5), cash('a', 'GBP', 0), cash('b', 'USD', -10, -40)],
    }, 'fund')
    expect(mix.slices.map(slice => slice.label)).toEqual(['VOO · VOO fund'])
    expect(mix.leftOut).toBe(2)
    expect(mix.overdrawnCash).toBe(-40)
  })

  it('is empty, not a division by zero, before anything has a value', () => {
    expect(buildInvestmentMix({ holdings: [holding('NEW', 'a')], cashBalances: [] }, 'fund')).toEqual({ slices: [], leftOut: 1, overdrawnCash: 0 })
  })
})
