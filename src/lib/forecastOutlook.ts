// Reads a forecast as one line of daily balances. The server sends each cycle's opening, its dated
// lines and its closing; the days between are rebuilt here so a dip that recovers before the cycle
// ends is still drawn. Every cycle lands on the server's own closing figure.

import type { CashFlowForecast, ForecastBucket, ForecastBucketAmounts, ForecastCycle, TodayPlanInsights } from '../types'
import { FORECAST_BUCKETS } from '../types'
import { getCurrentCycleYearAndMonth, getCycleProgress } from './cycle'

export type ForecastFocus = 'Total' | ForecastBucket
export const FORECAST_FOCUSES: readonly ForecastFocus[] = ['Total', ...FORECAST_BUCKETS]

const cents = (value: number) => Math.round(value * 100) / 100

const amountFor = (amounts: ForecastBucketAmounts, focus: ForecastFocus) => focus === 'Total'
  ? cents(FORECAST_BUCKETS.reduce((sum, bucket) => sum + amounts[bucket], 0))
  : amounts[focus]

/** What commitments hold of a cycle's closing balance; zero when the server did not say. */
export const committedFor = (cycle: ForecastCycle, focus: ForecastFocus) =>
  cycle.committed ? amountFor(cycle.committed, focus) : 0

export const closingFor = (cycle: ForecastCycle, focus: ForecastFocus) => amountFor(cycle.closing, focus)

export interface OutlookPoint {
  date: string
  /** The balance once everything dated that day has happened. */
  balance: number
  /** What changed that day, in plain names. */
  changes: string[]
}

export interface ForecastOutlook {
  points: OutlookPoint[]
  opening: number
  closing: number
  change: number
  lowest: OutlookPoint
}

/** Null when there is nothing to draw. */
export function buildForecastOutlook(cycles: readonly ForecastCycle[], focus: ForecastFocus): ForecastOutlook | null {
  if (cycles.length === 0) return null
  const points: OutlookPoint[] = []
  const put = (date: string, balance: number, changes: string[]) => {
    const point = { date, balance: cents(balance), changes }
    const last = points.at(-1)
    if (last?.date === date) points[points.length - 1] = { ...point, changes: [...last.changes, ...changes] }
    else points.push(point)
  }

  for (const cycle of cycles) {
    const byDate = new Map<string, { amount: number; labels: string[] }>()
    for (const line of cycle.lines) {
      if (focus !== 'Total' && line.bucket !== focus) continue
      const day = byDate.get(line.date) ?? { amount: 0, labels: [] }
      day.amount += line.amount
      if (!day.labels.includes(line.label)) day.labels.push(line.label)
      byDate.set(line.date, day)
    }
    let balance = amountFor(cycle.opening, focus)
    put(cycle.start, balance, [])
    for (const [date, day] of [...byDate].sort(([left], [right]) => left.localeCompare(right))) {
      balance = cents(balance + day.amount)
      put(date, balance, day.labels)
    }
    put(cycle.end, closingFor(cycle, focus), [])
  }

  const opening = amountFor(cycles[0].opening, focus)
  const last = cycles[cycles.length - 1]
  const closing = closingFor(last, focus)
  return {
    points,
    opening,
    closing,
    change: cents(closing - opening),
    lowest: points.reduce((lowest, point) => point.balance < lowest.balance ? point : lowest, points[0]),
  }
}

/** What a balance is on any day: where its last change up to then left it. */
export const balanceOn = (outlook: ForecastOutlook, date: string): number =>
  (outlook.points.findLast(point => point.date <= date) ?? outlook.points[0]).balance

export type ForecastVerdict =
  | { kind: 'below-zero'; bucket: ForecastBucket; date: string; alreadyThere: boolean; lowest: { date: string; balance: number } }
  | { kind: 'commitments-short'; bucket: ForecastBucket; by: string; gap: number }
  | { kind: 'clear'; until: string }

/**
 * The one thing worth saying about a forecast: its first problem in date order, or that there is none. Running out comes before a commitment that cannot be
 * covered, whichever is sooner: the first is money that is not there at all.
 */
export function readForecast(cycles: readonly ForecastCycle[]): ForecastVerdict | null {
  if (cycles.length === 0) return null
  const firstBelow = FORECAST_BUCKETS.flatMap(bucket => {
    const outlook = buildForecastOutlook(cycles, bucket)
    const point = outlook?.points.find(item => item.balance < 0)
    return outlook && point ? [{ bucket, date: point.date, lowest: { date: outlook.lowest.date, balance: outlook.lowest.balance } }] : []
  })
  if (firstBelow.length > 0) {
    const first = firstBelow.reduce((best, item) => item.date < best.date ? item : best)
    return { kind: 'below-zero', ...first, alreadyThere: cycles[0].opening[first.bucket] < 0 }
  }
  for (const cycle of cycles) {
    const short = FORECAST_BUCKETS
      .map(bucket => ({ bucket, gap: cents(committedFor(cycle, bucket) - cycle.closing[bucket]) }))
      .filter(item => item.gap > 0)
    if (short.length > 0) {
      const worst = short.reduce((best, item) => item.gap > best.gap ? item : best)
      return { kind: 'commitments-short', by: cycle.end, ...worst }
    }
  }
  return { kind: 'clear', until: cycles[cycles.length - 1].end }
}

/** The one line under a balance: what most needs saying about where it ends up. */
export type BalanceNote =
  /** Ends the forecast below zero. Dated by the first time it goes under, as the headline is; null when it starts there too. */
  | { kind: 'below-zero'; on: string | null }
  /** Goes below zero on this date, then recovers. */
  | { kind: 'dips'; on: string }
  /** Below zero already, and back above it for good on this date. */
  | { kind: 'recovers'; on: string }
  /** Commitments hold more than there is at the end. */
  | { kind: 'short'; amount: number }
  /** At Stability's target; null when it already is today. */
  | { kind: 'target'; on: string | null }
  | { kind: 'put-back'; on: string }
  | { kind: 'owed'; amount: number }
  | { kind: 'free'; amount: number }
  | { kind: 'change'; amount: number }

/** Problems come first, then Stability's own milestones, then what commitments leave free. */
export function balanceNote(forecast: CashFlowForecast, focus: ForecastFocus): BalanceNote | null {
  const { cycles, stabilityTargetReachedOn, stabilityPutBackOn } = forecast.forecast
  const outlook = buildForecastOutlook(cycles, focus)
  if (!outlook) return null
  const { points, closing, change } = outlook
  const dip = points.find(point => point.balance < 0)
  if (dip && closing < 0) return { kind: 'below-zero', on: outlook.opening < 0 ? null : dip.date }
  if (dip) {
    return outlook.opening < 0
      ? { kind: 'recovers', on: points[points.findLastIndex(point => point.balance < 0) + 1].date }
      : { kind: 'dips', on: dip.date }
  }
  // Commitments belong to one bucket each, so a total that nets them all would answer nothing.
  const last = cycles[cycles.length - 1]
  const committed = focus === 'Total' ? 0 : committedFor(last, focus)
  if (committed > closing) return { kind: 'short', amount: cents(committed - closing) }
  if (focus === 'Stability') {
    if (forecast.stabilityTarget > 0 && cycles[0].opening.Stability >= forecast.stabilityTarget) return { kind: 'target', on: null }
    if (stabilityTargetReachedOn) return { kind: 'target', on: stabilityTargetReachedOn }
    if (stabilityPutBackOn) return { kind: 'put-back', on: stabilityPutBackOn }
    if ((last.stabilityOwed ?? 0) > 0) return { kind: 'owed', amount: last.stabilityOwed ?? 0 }
  }
  return committed > 0 ? { kind: 'free', amount: cents(closing - committed) } : { kind: 'change', amount: change }
}

/** This cycle's recorded pay, but only while it has not arrived; the forecast adds none by itself. */
export function isWaitingForPay(forecast: CashFlowForecast, hasExtraIncomeThisCycle: boolean): boolean {
  return forecast.incomeThisCycle === 0 && forecast.forecast.cycles[0]?.isCurrent === true && !hasExtraIncomeThisCycle
}

/** Too few days make a pace that a single grocery run would double. */
const MIN_DAYS_FOR_PACE = 7

/**
 * What everyday Essentials spending comes to over a whole cycle at this cycle's pace, bills left
 * out, or null while there is too little to go on. Offered as a suggestion, never filled in.
 */
export function everydaySpendingPace(
  insights: Pick<TodayPlanInsights, 'nonRecurringEssentialsSpent'> | undefined,
  cycleDay: number,
  today?: Date,
): number | null {
  if (!insights || !(insights.nonRecurringEssentialsSpent > 0)) return null
  const { year, monthIndex } = getCurrentCycleYearAndMonth(cycleDay)
  const progress = getCycleProgress(year, monthIndex, cycleDay, today)
  if (progress.dayNumber < MIN_DAYS_FOR_PACE) return null
  return Math.round(insights.nonRecurringEssentialsSpent / progress.dayNumber * progress.totalDays)
}

const TICK_STEPS = [1, 2, 2.5, 5, 10]

/** Three to five clean values covering the range, always including zero. */
export function niceTicks(min: number, max: number, target = 4): number[] {
  const low = Math.min(0, min)
  const high = Math.max(0, max)
  if (low === high) return [0, 1]
  const rough = (high - low) / (target - 1)
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = (TICK_STEPS.find(candidate => candidate * power >= rough - 1e-9) ?? 10) * power
  const ticks: number[] = []
  for (let index = Math.floor(low / step + 1e-9); index * step < high + step - 1e-9; index += 1) ticks.push(cents(index * step))
  return ticks
}
