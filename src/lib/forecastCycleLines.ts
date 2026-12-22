import type { ForecastBucket, ForecastCycle, ForecastLine, ForecastSkippedBill } from '../types'
import { FORECAST_BUCKETS } from '../types'

/** Show split income as one total and keep each scheduled payment or expense visible. */
function combineIncome(lines: readonly ForecastLine[]): ForecastLine[] {
  // Income split by the allocation settings arrives as one line per bucket, tagged by the server
  // with a shared income group. Only those combine: a name and date cannot tell a split from two
  // moves, so money moved or added into a single bucket keeps its bucket.
  const result: ForecastLine[] = []
  const income = new Map<string, ForecastLine>()
  for (const line of lines) {
    const group = line.incomeGroup
    if (!group) {
      result.push(line)
      continue
    }
    const existing = income.get(group)
    if (existing) {
      existing.amount = Math.round((existing.amount + line.amount) * 100) / 100
      if (existing.bucket !== line.bucket) existing.bucket = null
    } else {
      const total = { ...line }
      income.set(group, total)
      result.push(total)
    }
  }
  return result
}

/** Everything dated inside one cycle, skipped bills included so they can be put back. */
export function forecastCycleLines(cycle: ForecastCycle, skippedBills: readonly ForecastSkippedBill[]): ForecastLine[] {
  const lines = combineIncome(cycle.lines)
  for (const bill of skippedBills) {
    if (bill.date >= cycle.start && bill.date <= cycle.end) lines.push({ ...bill, kind: 'Bill' })
  }
  // Included and skipped bills arrive in separate arrays. Order ties by identity so
  // moving a bill between those arrays preserves its position and keyboard focus.
  return lines.sort((left, right) =>
    left.date.localeCompare(right.date) ||
    right.kind.localeCompare(left.kind) ||
    left.label.localeCompare(right.label) ||
    (left.sourceId ?? '').localeCompare(right.sourceId ?? ''))
}

export interface CycleShortfalls {
  /** Closing the cycle below zero. */
  below: ForecastBucket[]
  /** Below zero when the cycle opens, but back above it by the close. */
  starts: ForecastBucket[]
  /** Goes below zero during the cycle, but is back above it by the close. */
  dips: ForecastBucket[]
}

export function cycleShortfalls(cycle: ForecastCycle): CycleShortfalls {
  const short = FORECAST_BUCKETS.filter(bucket => cycle.shortBuckets.includes(bucket))
  return {
    below: short.filter(bucket => cycle.closing[bucket] < 0),
    starts: short.filter(bucket => cycle.closing[bucket] >= 0 && cycle.opening[bucket] < 0),
    dips: short.filter(bucket => cycle.closing[bucket] >= 0 && cycle.opening[bucket] >= 0),
  }
}
