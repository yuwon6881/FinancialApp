// Works out the one move that would answer a shortfall the forecast found, so the page can offer it
// ready to add. It only proposes: the move is a what-if like any other until the user adds it.

import type { ForecastBucket, ForecastCycle } from '../types'
import { FORECAST_BUCKETS } from '../types'
import { buildForecastOutlook, committedFor, type ForecastVerdict } from './forecastOutlook'

const cents = (value: number) => Math.round(value * 100) / 100

export interface CoverMove {
  from: ForecastBucket
  to: ForecastBucket
  amount: number
  date: string
}

/** The least a category has left from a date on, after what its commitments hold. */
function spareFrom(cycles: readonly ForecastCycle[], bucket: ForecastBucket, date: string): number {
  const points = buildForecastOutlook(cycles, bucket)?.points ?? []
  // The balance on that date is the last change up to it.
  const first = Math.max(0, points.findLastIndex(point => point.date <= date))
  return points.slice(first).reduce((least, point) => {
    const day = point.date < date ? date : point.date
    const cycle = cycles.find(item => day >= item.start && day <= item.end)
    return Math.min(least, cents(point.balance - (cycle ? committedFor(cycle, bucket) : 0)))
  }, Infinity)
}

/**
 * A move that lifts the category in trouble back to zero for the whole forecast, or to what its
 * commitments need. It comes from the category with the most to spare; the Stability fund is asked
 * last, and only when no other covers it all. Null when nothing has anything to spare.
 */
export function coverShortfall(cycles: readonly ForecastCycle[], verdict: ForecastVerdict): CoverMove | null {
  if (verdict.kind === 'clear') return null
  const to = verdict.bucket
  let date: string
  let need: number
  if (verdict.kind === 'below-zero') {
    date = verdict.date
    need = cents(-verdict.lowest.balance)
  } else {
    const short = cycles.slice(cycles.findIndex(cycle => cycle.end === verdict.by))
    date = short[0].start
    need = Math.max(...short.map(cycle => cents(committedFor(cycle, to) - cycle.closing[to])))
  }
  const best = FORECAST_BUCKETS
    .filter(bucket => bucket !== to)
    .map(bucket => {
      const spare = spareFrom(cycles, bucket, date)
      return { bucket, spare, rank: (spare >= need ? 2 : 0) + (bucket === 'Stability' ? 0 : 1) }
    })
    .filter(option => option.spare > 0)
    .reduce<{ bucket: ForecastBucket; spare: number; rank: number } | null>((top, option) =>
      !top || option.rank > top.rank || (option.rank === top.rank && option.spare > top.spare) ? option : top, null)
  return best && { from: best.bucket, to, amount: Math.min(need, best.spare), date }
}
