import type { InvestmentAllocationOverview, InvestmentPortfolio } from '../../types'

export interface SearchableInstrument {
  id: string
  symbol: string
  name: string
  /** The portfolio group it is sorted into. */
  group?: string
  accountNames: string[]
  /** What is held of it, in the app's currency. Absent while nothing is, or it has no price. */
  value?: number
  isArchived: boolean
  isPendingSync?: boolean
}

export interface SearchableInvestments {
  instruments: SearchableInstrument[]
  accounts: Array<{ id: string; name: string; currency: string; isArchived: boolean; isPendingSync?: boolean }>
}

/**
 * What search can know about investments without asking the server. The allocation arrives with
 * the app's own start-up and names every fund in the plan; accounts, holdings and funds outside the
 * plan are in the portfolio saved the last time Investments was open.
 */
export function searchableInvestments(
  allocation: InvestmentAllocationOverview | null | undefined,
  portfolio: InvestmentPortfolio | null | undefined,
  currency?: string,
): SearchableInvestments {
  const targetCurrency = currency?.toUpperCase()
  const portfolioMatchesCurrency = !targetCurrency || !portfolio?.appCurrency
    || portfolio.appCurrency.toUpperCase() === targetCurrency
  const allocationMatchesCurrency = !targetCurrency || !allocation?.appCurrency
    || allocation.appCurrency.toUpperCase() === targetCurrency
  const groupLabels = new Map((allocation?.sleeves ?? []).map(sleeve => [sleeve.sleeve, sleeve.label]))
  const planned = new Map((allocation?.assignments ?? []).map(assignment => [assignment.instrumentId, assignment]))
  const values = new Map<string, number>()
  const unknownValueIds = new Set<string>()
  const accountNames = new Map<string, string[]>()
  for (const holding of portfolio?.holdings ?? []) {
    accountNames.set(holding.instrumentId, [...accountNames.get(holding.instrumentId) ?? [], holding.accountName])
    if (!portfolioMatchesCurrency) continue
    if (holding.valueApp === undefined) {
      unknownValueIds.add(holding.instrumentId)
      values.delete(holding.instrumentId)
    } else if (!unknownValueIds.has(holding.instrumentId)) {
      values.set(holding.instrumentId, (values.get(holding.instrumentId) ?? 0) + holding.valueApp)
    }
  }
  // Newer than the saved portfolio's, so they win — including an explicit null (unknown).
  if (allocationMatchesCurrency) {
    for (const { instrumentId, value } of allocation?.holdingValues ?? []) {
      if (value === null) values.delete(instrumentId)
      else values.set(instrumentId, value)
    }
  }

  const describe = (id: string) => ({
    group: groupLabels.get(planned.get(id)?.sleeve ?? ''),
    accountNames: accountNames.get(id) ?? [],
    value: values.get(id),
  })
  const saved = (portfolio?.instruments ?? []).filter(instrument => !instrument.isPendingDelete)
  const savedIds = new Set((portfolio?.instruments ?? []).map(instrument => instrument.id))
  return {
    instruments: [
      ...saved.map(instrument => ({
        id: instrument.id,
        symbol: instrument.symbol,
        name: instrument.name,
        isArchived: instrument.isArchived,
        isPendingSync: instrument.isPendingSync,
        ...describe(instrument.id),
      })),
      ...[...planned.values()].filter(assignment => !savedIds.has(assignment.instrumentId)).map(assignment => ({
        id: assignment.instrumentId,
        symbol: assignment.symbol,
        name: assignment.name,
        isArchived: false,
        ...describe(assignment.instrumentId),
      })),
    ],
    accounts: (portfolio?.accounts ?? []).filter(account => !account.isPendingDelete).map(account => ({
      id: account.id,
      name: account.name,
      currency: account.baseCurrency,
      isArchived: account.isArchived,
      isPendingSync: account.isPendingSync,
    })),
  }
}
