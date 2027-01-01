import type { InvestmentPortfolio } from '../types'
import { withGroupShares, type SleeveConstituent } from './investmentSleeveBreakdown'

type Holding = InvestmentPortfolio['holdings'][number]
type CashBalance = InvestmentPortfolio['cashBalances'][number]

/** The ways the mix can be split, besides the plan's own groups. */
export type MixLens = 'fund' | 'kind' | 'account' | 'currency'

export interface MixSlice {
  /** Stable key; `label` is only ever shown to a person. */
  key: string
  label: string
  value: number
  /** Percent of everything that can be valued, 0-100. */
  share: number
  /** The holdings inside, largest first. Empty for uninvested cash. */
  holdings: SleeveConstituent[]
}

export interface InvestmentMix {
  slices: MixSlice[]
  /** Holdings and cash balances with no price or rate yet, so in no slice. */
  leftOut: number
  /** Cash below zero. It takes from the total but cannot be drawn as a share of it. */
  overdrawnCash: number
}

const CASH_KEY = 'cash:uninvested'

const holdingKindLabel = (type: Holding['type']) => type === 'MutualFund' ? 'Mutual fund' : type

const holdingSlice = (holding: Holding, lens: MixLens): [key: string, label: string] => {
  switch (lens) {
    // By fund, not by ticker: one ticker can name different funds on two exchanges.
    case 'fund': return [holding.instrumentId, `${holding.symbol} · ${holding.name}`]
    case 'kind': return [holding.type, holdingKindLabel(holding.type)]
    case 'account': return [holding.accountId, holding.accountName]
    case 'currency': return [holding.currency, holding.currency]
  }
}

const cashSlice = (balance: CashBalance, lens: MixLens): [key: string, label: string] => {
  switch (lens) {
    case 'account': return [balance.accountId, balance.accountName]
    case 'currency': return [balance.currency, balance.currency]
    default: return [CASH_KEY, 'Cash']
  }
}

/**
 * Everything the portfolio holds, cash included, split one way and ranked largest first. A holding
 * without a price, or cash without today's rate, is counted in `leftOut` rather than as nothing.
 */
export function buildInvestmentMix(
  { holdings, cashBalances }: Pick<InvestmentPortfolio, 'holdings' | 'cashBalances'>,
  lens: MixLens,
): InvestmentMix {
  const groups = new Map<string, { label: string; value: number; holdings: Holding[] }>()
  const add = ([key, label]: [string, string], value: number, holding?: Holding) => {
    const group = groups.get(key) ?? { label, value: 0, holdings: [] }
    group.value += value
    if (holding) group.holdings.push(holding)
    groups.set(key, group)
  }
  holdings.forEach(holding => add(holdingSlice(holding, lens), holding.valueApp ?? 0, holding))
  cashBalances.forEach(balance => {
    if (balance.amountApp !== undefined && balance.amountApp > 0) add(cashSlice(balance, lens), balance.amountApp)
  })
  const valued = [...groups].filter(([, group]) => group.value > 0)
  const total = valued.reduce((sum, [, group]) => sum + group.value, 0)
  return {
    slices: valued
      .map(([key, group]) => ({
        key,
        label: group.label,
        value: group.value,
        share: group.value / total * 100,
        holdings: withGroupShares(group.holdings, group.value),
      }))
      .sort((left, right) => right.value - left.value),
    leftOut: holdings.filter(holding => holding.valueApp === undefined).length
      + cashBalances.filter(balance => balance.amountApp === undefined && balance.amount !== 0).length,
    overdrawnCash: cashBalances.reduce((sum, balance) => sum + Math.min(0, balance.amountApp ?? 0), 0),
  }
}
