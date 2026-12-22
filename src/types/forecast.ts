export const FORECAST_BUCKETS = ['Essentials', 'Growth', 'Stability', 'Rewards'] as const
export type ForecastBucket = (typeof FORECAST_BUCKETS)[number]

export type ForecastScenarioItemOrigin = 'what-if' | 'adjust'

/** A temporary what-if line. `bucket: null` is extra income, split like a salary. */
export interface ForecastScenarioItem {
  id: string
  date: string
  amount: number
  bucket: ForecastBucket | null
  label: string
  /** Shared by the two halves of a move between buckets; client-only, never sent to the server. */
  transferId?: string
  /** Distinguishes cycle-card adjustments from Scenario what-ifs; client-only, never sent to the server. */
  origin?: ForecastScenarioItemOrigin
}

/** Everything the Forecast workspace lets the user change. Never sent to the outbox. */
export interface ForecastScenario {
  cycles: number
  incomePerCycle: number | null
  everydaySpendingPerCycle: number | null
  items: ForecastScenarioItem[]
  skippedBills: string[]
  /** The day each skip was made, so a bill skipped while upcoming returns once overdue; client-only. */
  skippedOn: Record<string, string>
}

export type ForecastBucketAmounts = Record<ForecastBucket, number>

export interface ForecastLine {
  date: string
  label: string
  bucket: ForecastBucket | null
  amount: number
  kind: 'Bill' | 'Scenario'
  sourceId: string | null
  /** Shared by the per-bucket shares of one income split; absent or null on every other line. */
  incomeGroup?: string | null
}

export interface ForecastCycle {
  start: string
  end: string
  label: string
  isCurrent: boolean
  opening: ForecastBucketAmounts
  moneyIn: ForecastBucketAmounts
  moneyOut: ForecastBucketAmounts
  closing: ForecastBucketAmounts
  lines: ForecastLine[]
  shortBuckets: ForecastBucket[]
  stabilityTargetReached: boolean
  /** What commitments hold of each closing balance once this cycle's shares are set aside. */
  committed?: ForecastBucketAmounts
  /** What is still owed back to the Stability fund when the cycle ends. */
  stabilityOwed?: number
}

export interface ForecastSkippedBill {
  date: string
  amount: number
  bucket: ForecastBucket | null
  label: string
  sourceId: string | null
}

export interface CashFlowForecast {
  today: string
  stabilityTarget: number
  skippedBills: ForecastSkippedBill[]
  forecast: {
    cycles: ForecastCycle[]
    incomeKnown: boolean
    everydaySpendingIncluded: boolean
    stabilityTargetReachedOn: string | null
    /** When everything owed back to Stability today is back, or cleared by reaching the target. */
    stabilityPutBackOn?: string | null
  }
  /** Income already recorded this cycle; zero means its pay has not arrived. */
  incomeThisCycle?: number
}
