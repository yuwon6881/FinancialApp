import { useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { DashboardData } from '../../types'
import type { NavigateToLedgerOptions } from '../dashboard/types'
import { useAppPrefs } from '../../contexts/AppContext'
import { rankCategoryOutflow } from '../../lib/categoryRanking'
import { Button } from '../ui/Button'
import { CategoryIcon } from '../ui/CategoryIcon'
import { InteractiveCard } from '../ui/InteractiveCard'
import { ReportSegmented } from './ReportSegmented'

const RANGE_OPTIONS = [
  { value: 'monthly', label: 'Cycle', ariaLabel: 'Selected cycle' },
  { value: '3month', label: '3 cycles', ariaLabel: 'Last 3 cycles' },
  { value: '6month', label: '6 cycles', ariaLabel: 'Last 6 cycles' },
  { value: 'yearly', label: 'Year', ariaLabel: 'Selected year' },
] as const

type Range = (typeof RANGE_OPTIONS)[number]['value']

/** Categories shown before the smaller ones wait behind "Show more". */
const TOP_CATEGORIES = 5

interface OutflowCategoriesProps {
  dashboardData: DashboardData | null
  selectedYear: number
  onNavigateToLedger?: (options: NavigateToLedgerOptions) => void
}

/** What was spent on, largest first: each category's amount, its share, and a bar to compare by. */
export function OutflowCategories({ dashboardData, selectedYear, onNavigateToLedger }: OutflowCategoriesProps) {
  const prefs = useAppPrefs()
  const { formatSensitive } = prefs
  const masked = prefs.maskPassiveFinancialFigures ?? prefs.hideSensitive
  const [range, setRange] = useState<Range>('monthly')
  const [showAll, setShowAll] = useState(false)

  const { total, rows } = useMemo(() => rankCategoryOutflow((range === 'yearly'
    ? dashboardData?.yearlyCategoryBreakdown
    : range === '3month'
      ? dashboardData?.last3CategoryBreakdown
      : range === '6month'
        ? dashboardData?.last6CategoryBreakdown
        : dashboardData?.monthlyCategoryBreakdown) ?? []), [dashboardData, range])
  const shown = showAll ? rows : rows.slice(0, TOP_CATEGORIES)
  const rangeLabel = range === 'yearly' ? `in ${selectedYear}` : range === 'monthly' ? 'this cycle' : `over ${range[0]} cycles, this one included`

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h3 className="text-subsection text-foreground">Outflow categories</h3>
          <p className="mt-0.5 text-caption text-muted-foreground">
            <span className="font-medium tabular-nums text-foreground">{formatSensitive(total)}</span> {rangeLabel}
          </p>
        </div>
        <ReportSegmented label="Breakdown range" value={range} onChange={setRange} options={RANGE_OPTIONS} />
      </div>

      {total > 0 ? (
        <ul className="-mx-2 mt-2">
          {shown.map(row => (
            <li key={row.category}>
              <InteractiveCard
                surface="plain"
                aria-label={`${row.category}: ${masked ? 'hidden' : `${formatSensitive(row.amount)}, ${row.share}`}`}
                onClick={() => onNavigateToLedger?.({ category: row.category, range, txType: 'outflow' })}
                className="flex items-center gap-3 rounded-control px-2 py-1.5 hover:bg-surface-2 @4xl:py-2 focus-visible:outline-offset-[-2px]"
              >
                <CategoryIcon category={row.category} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-body font-medium text-foreground">{row.category}</span>
                    <span className="shrink-0 text-label tabular-nums text-foreground">{formatSensitive(row.amount)}</span>
                  </span>
                  <span className="mt-1 flex items-center gap-3">
                    <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-foreground/8 dark:bg-foreground/10">
                      {/* A bar's length gives the amounts away, so a hidden figure draws none. */}
                      <span
                        data-bar
                        className="block h-full rounded-full bg-chart-line transition-[width] duration-300 ease-fluid"
                        style={masked ? undefined : { width: `${row.barPercent}%` }}
                        hidden={masked}
                      />
                    </span>
                    {!masked && <span className="w-9 shrink-0 text-right text-caption tabular-nums text-muted-foreground">{row.share}</span>}
                  </span>
                </span>
              </InteractiveCard>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 rounded-control inset-group px-4 py-8 text-center text-caption text-muted-foreground">No outflows logged.</p>
      )}

      {shown.length < rows.length && (
        <Button variant="tertiary" size="sm" onClick={() => setShowAll(true)} className="mx-auto mt-1 flex">
          Show {rows.length - shown.length} more
          <ChevronDown className="size-3.5" aria-hidden="true" />
        </Button>
      )}
    </div>
  )
}
