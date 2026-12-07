export type InvestmentRange = '1m' | '3m' | '6m' | '1y' | '3y' | '5y' | 'all'
type InvestmentInstrumentType = 'Stock' | 'ETF' | 'MutualFund'
export type InvestmentAllocationSleeve = string
export type InvestmentForecastClass = 'USEquity' | 'InternationalExUS' | 'Bonds'

export interface InvestmentGroup {
  key: InvestmentAllocationSleeve
  label: string
  targetPercentage: number
  forecastClass: InvestmentForecastClass | null
}
export type InvestmentAllocationStatus = 'NotStarted' | 'Incomplete' | 'OnTrack' | 'Watch' | 'Alert'
export type InvestmentTransactionType =
  | 'Buy' | 'Sell' | 'Dividend' | 'FeeTax' | 'Split'

export interface InvestmentAccount {
  id: string
  name: string
  baseCurrency: string
  isArchived: boolean
  createdAt: string
  updatedAt: string
  canDelete?: boolean
  canArchive?: boolean
  archiveUnavailableReason?: string
  isPendingSync?: boolean
  isPendingDelete?: boolean
}

/** Price history for one fund, loaded on demand when its detail sheet opens. */
export interface InstrumentHistory {
  instrumentId: string
  symbol: string
  name: string
  currency: string
  points: Array<{ date: string; price: number }>
  /** Lowest and highest close in the range, from every stored close rather than the drawn points. */
  lowPrice?: number
  highPrice?: number
  averageCostNative?: number
  latestPriceNative?: number
  units: number
  firstBoughtOn?: string
}

export interface InvestmentInstrument {
  id: string
  symbol: string
  name: string
  type: InvestmentInstrumentType
  exchange?: string
  mic?: string
  country?: string
  currency: string
  providerSymbol?: string
  providerMic?: string
  marketDataReference?: MarketDataReference
  isCustom: boolean
  isArchived: boolean
  allocationSleeve?: InvestmentAllocationSleeve
  allocationOrder?: number
  canDelete?: boolean
  canArchive?: boolean
  archiveUnavailableReason?: string
  isPendingSync?: boolean
  isPendingDelete?: boolean
}

export interface MarketDataReference {
  providerId: string
  externalId: string
}

export interface InvestmentActivity {
  id: string
  accountId: string
  instrumentId: string
  type: InvestmentTransactionType
  tradeDate: string
  units: number
  unitPrice?: number
  cashAmount?: number
  fees: number
  taxes: number
  /** Split only: every splitFrom units held became splitTo units. */
  splitFrom?: number
  splitTo?: number
  createdAt: string
  isPendingSync?: boolean
  isPendingDelete?: boolean
}

interface InvestmentHolding {
  accountId: string
  accountName: string
  instrumentId: string
  symbol: string
  name: string
  type: InvestmentInstrumentType
  currency: string
  units: number
  averageCostNative: number
  latestPriceNative?: number
  /** The fund's own-currency figures. Absent only from a portfolio cached by an older version. */
  costBasisNative?: number
  valueNative?: number
  dailyChangeNative?: number
  unrealisedProfitLossNative?: number
  realisedProfitLossNative?: number
  netDividendsNative?: number
  /** The `*App` figures are the own-currency ones at today's rate (`fxRate`). */
  valueApp?: number
  dailyChangeApp?: number
  unrealisedProfitLossApp?: number
  unrealisedPercent?: number
  realisedProfitLossApp?: number
  netDividendsApp?: number
  priceDate?: string
  priceFetchedAt?: string
  fxIncomplete: boolean
  fxRate?: number
  fxDate?: string
  fxSource?: string
  priceSource?: string
  valuationAsOf?: string
}

type InvestmentCashFlowType = 'Deposit' | 'Withdrawal' | 'Conversion'

interface InvestmentCashBalance {
  accountId: string
  accountName: string
  currency: string
  amount: number
  amountApp?: number
}

export interface InvestmentCashFlow {
  id: string
  accountId: string
  currency: string
  type: InvestmentCashFlowType
  amount: number
  // Conversions only: the currency bought and its amount.
  toCurrency?: string
  toAmount?: number
  date: string
  createdAt?: string
  isPendingSync?: boolean
  isPendingDelete?: boolean
}

/**
 * One currency's part of the portfolio in its own currency. The app-currency totals are these
 * figures at today's rate (constant currency), so a change of app currency moves none of them.
 */
export interface InvestmentCurrencySummary {
  currency: string
  rateToAppCurrency?: number
  rateDate?: string
  marketValue?: number
  cashValue: number
  totalValue?: number
  /** Deposits less withdrawals, plus what conversions delivered into it, less what they took out. */
  netDeposits: number
  costBasis: number
  unrealisedProfitLoss?: number
  unrealisedPercent?: number
  realisedProfitLoss: number
  netDividends: number
  dailyChange?: number
}

/** Every money figure is in `appCurrency` at today's rate: own-currency figures times one rate. */
export interface InvestmentPortfolio {
  appCurrency: string
  /** Client-side stamp: the range `chart` was drawn for, so a saved copy is never shown under another. */
  chartRange?: InvestmentRange
  /** Client-side: the saved copy holds a different range, so there is no chart to show offline. */
  chartUnavailableOffline?: boolean
  /** Rate and code of the second currency the plan can be read in; supplied by the API, never assumed. */
  referenceRate?: number
  referenceCurrency?: string
  /** Current native-to-app rates for currencies used by classified investments. */
  planFxRates?: Array<{ currency: string; rateToAppCurrency: number; asOf: string; source: string }>
  summary: {
    growthLedgerBalance: number
    growthContributions?: number
    netDeposits?: number
    marketValue?: number
    costBasis?: number
    unrealisedProfitLoss?: number
    unrealisedPercent?: number
    realisedProfitLoss?: number
    netDividends?: number
    dailyChange?: number
    annualReturn?: number
    cashValue?: number
    totalValue?: number
    /** Each currency's part in that currency, never converted. Absent from an older cached portfolio. */
    currencies?: InvestmentCurrencySummary[]
  }
  accounts: InvestmentAccount[]
  instruments: InvestmentInstrument[]
  holdings: InvestmentHolding[]
  /** Loaded separately by the paged activity endpoint; retained for cache compatibility. */
  activity: InvestmentActivity[]
  chart: Array<{ date: string; totalValue?: number; netDeposits?: number }>
  cashBalances: InvestmentCashBalance[]
  /** Loaded separately by the paged cash-flow endpoint; retained for cache compatibility. */
  cashFlows: InvestmentCashFlow[]
  activityCount?: number
  cashFlowCount?: number
  insights: string[]
  warnings: string[]
  pricesUpdatedAt?: string
  marketDataConfigured: boolean
  allocation: InvestmentAllocationOverview
}

export interface InvestmentPlan {
  id?: string
  groups?: InvestmentGroup[]
  groupingEnabled?: boolean
  targetsEnabled?: boolean
  /** Pre-group plans can still exist in the offline cache and outbox. */
  usEquityTarget?: number
  internationalExUsTarget?: number
  bondsTarget?: number
  watchDrift: number
  alertDrift: number
  updatedAt?: string
}

export interface InvestmentAllocationOverview {
  status: InvestmentAllocationStatus
  appCurrency: string
  plan: InvestmentPlan
  archivedAssignments?: Array<{ instrumentId: string; sleeve?: InvestmentAllocationSleeve }>
  holdingValues?: Array<{ instrumentId: string; value: number | null }>
  assignments: Array<{
    instrumentId: string
    symbol: string
    name: string
    sleeve?: InvestmentAllocationSleeve
    order: number
  }>
  sleeves: Array<{
    sleeve: InvestmentAllocationSleeve
    label: string
    targetPercentage?: number | null
    currentPercentage?: number
    value?: number
    driftPercentagePoints?: number
    driftAmount?: number
    status: InvestmentAllocationStatus
  }>
  recommendations: Array<{
    priority: number
    kind: 'UseCash' | 'TopUp' | 'Buy' | 'Sell' | 'TransferBuy'
    sleeve?: InvestmentAllocationSleeve
    amount: number
    message: string
  }>
  incompleteReasons: string[]
  freshness: {
    asOf?: string
    isStale: boolean
    hasMissingData: boolean
    maxAgeMinutes: number
    staleInputs: string[]
  }
  investedValue?: number
  availableCash?: number
  minimumContribution?: number
  /**
   * How to split all uninvested broker cash plus the next routine Growth deposit.
   * Large deviations raise the amount to the no-sale total required to restore target.
   */
  contributionPlan?: InvestmentContributionPlan
}

interface InvestmentContributionPlan {
  /** Total cash and new money being split, in the app currency. */
  amount: number
  /** Observed completed-cycle contribution, excluding broker cash and one-time catch-up money. */
  routineContribution?: number
  /** Plain-language explanation of where `amount` came from. */
  basis: string
  /** Completed cycles the median was taken over; 0 when falling back to idle cash. */
  cyclesObserved: number
  /** True when no completed-cycle deposit rhythm was available. */
  isEstimated: boolean
  sleeves: Array<{
    sleeve: InvestmentAllocationSleeve
    label: string
    amount: number
    percentageOfContribution: number
    projectedPercentage: number
    projectedDriftPercentagePoints: number
  }>
}

/**
 * Settled month-end history from the server's snapshot cache. Absent figures are unknown (a
 * missing price or exchange rate), never zero. Percentages are percent: 12.5 means 12.5%.
 */
export interface InvestmentHistorySegment {
  segment: string
  openingValue?: number
  closingValue?: number
  netContributions?: number
  growth?: number
  returnPercent?: number
  isComplete: boolean
}

export interface InvestmentHistoryYear {
  year: number
  periodEnd: string
  /** False while the year still has months to settle; its figures run only to periodEnd. */
  isFullYear: boolean
  openingValue?: number
  closingValue?: number
  netContributions?: number
  dividends?: number
  realisedProfitLoss?: number
  growth?: number
  returnPercent?: number
  isComplete: boolean
  missingReasons: string[]
  segments: InvestmentHistorySegment[]
}

export interface InvestmentHistoryMonth {
  periodEnd: string
  closingValue?: number
  netContributions?: number
  cumulativeContributions?: number
  returnPercent?: number
  isComplete: boolean
}

export interface InvestmentHistory {
  currency: string
  lifetime: {
    firstMonth?: string
    asOf?: string
    netContributions?: number
    value?: number
    growth?: number
    dividends?: number
    realisedProfitLoss?: number
    cumulativeReturnPercent?: number
    annualisedReturnPercent?: number
    isComplete: boolean
    segments: InvestmentHistorySegment[]
  }
  years: InvestmentHistoryYear[]
  months: InvestmentHistoryMonth[]
}
