import { getCategoryChartColor } from '../../lib/categoryColors'
import type { ForecastFocus } from '../../lib/forecastOutlook'

/** One colour per balance, shared by its dot in the list and its line on the chart. */
export const focusColor = (focus: ForecastFocus): string =>
  focus === 'Total' ? 'var(--chart-line)' : getCategoryChartColor(focus)
