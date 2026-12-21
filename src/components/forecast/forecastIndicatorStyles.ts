import { AlertTriangle, ShieldCheck, TrendingDown, type LucideIcon } from 'lucide-react'
import type { ForecastIndicatorKind } from '../../lib/forecastIndicators'

export const FORECAST_INDICATOR_ICONS: Record<ForecastIndicatorKind, { icon: LucideIcon; tone: string }> = {
  overdrawn: { icon: AlertTriangle, tone: 'text-destructive' },
  dips: { icon: TrendingDown, tone: 'text-warning' },
  target: { icon: ShieldCheck, tone: 'text-emerald-600 dark:text-emerald-300' },
}
