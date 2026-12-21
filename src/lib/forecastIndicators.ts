import type { ForecastBucket, ForecastCycle } from '../types'

export type ForecastIndicatorKind = 'overdrawn' | 'dips' | 'target'

export interface ForecastIndicator {
  kind: ForecastIndicatorKind
  /** Short plain-language name, read aloud and shown as a tooltip. */
  label: string
}

export const FORECAST_INDICATOR_LABELS: Record<ForecastIndicatorKind, string> = {
  overdrawn: 'Ends the cycle below zero',
  dips: 'Dips below zero during the cycle, then recovers',
  target: 'Reaches its target in this cycle',
}

/**
 * The one marker a bucket earns in a cycle, or null. Every bucket can run short. Only Stability has
 * a target, and it is marked in the cycle that first reaches it, not in every cycle that stays above it.
 * Severity wins when a bucket qualifies for more than one.
 */
export function forecastIndicator(
  cycle: ForecastCycle,
  bucket: ForecastBucket,
  targetReachedOn: string | null,
): ForecastIndicator | null {
  const kind = indicatorKind(cycle, bucket, targetReachedOn)
  return kind ? { kind, label: FORECAST_INDICATOR_LABELS[kind] } : null
}

function indicatorKind(cycle: ForecastCycle, bucket: ForecastBucket, targetReachedOn: string | null): ForecastIndicatorKind | null {
  if (cycle.shortBuckets.includes(bucket)) return cycle.closing[bucket] < 0 ? 'overdrawn' : 'dips'
  if (bucket === 'Stability' && targetReachedOn !== null
    && targetReachedOn >= cycle.start && targetReachedOn <= cycle.end) return 'target'
  return null
}
