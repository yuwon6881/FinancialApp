import { cn } from '../../lib/utils'
import type { ForecastIndicator } from '../../lib/forecastIndicators'
import { FORECAST_INDICATOR_ICONS } from './forecastIndicatorStyles'

/**
 * Always the last thing in a bucket's label row, so every bucket's marker sits in the same place.
 * With icons hidden it keeps the meaning for screen readers and draws nothing.
 */
export function ForecastIndicatorIcon({ indicator, showIcon }: { indicator: ForecastIndicator; showIcon: boolean }) {
  const { icon: Icon, tone } = FORECAST_INDICATOR_ICONS[indicator.kind]
  return (
    <span className={cn('inline-flex shrink-0', tone, !showIcon && 'sr-only')} title={showIcon ? indicator.label : undefined}>
      <Icon className="size-3.5" aria-hidden="true" />
      <span className="sr-only">{indicator.label}</span>
    </span>
  )
}
