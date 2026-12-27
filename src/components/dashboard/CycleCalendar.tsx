import { useEffect, useMemo, useState } from 'react'
import type React from 'react'
import type { ActiveRecurringPayment, Transaction } from '../../types'
import {
  buildCycleCalendar,
  formatCalendarDate,
  type CycleCalendarDay,
  type CycleWeekSummary,
} from '../../lib/cycleCalendar'
import { useFinancialToday } from '../../lib/useFinancialToday'
import { InfoHint } from '../ui/InfoHint'
import { SectionHeader } from '../ui/SectionHeader'
import { CycleCalendarDaySheet } from './CycleCalendarDaySheet'
import { CycleWeekRows } from './CycleWeekRows'
import { cn } from '../../lib/utils'
import { panelClass } from '../ui/panelStyles'

interface CycleCalendarProps {
  selectedMonth: string
  selectedYear: number
  cycleDay: number
  transactions: Transaction[]
  recurringPayments: ActiveRecurringPayment[]
  formatNet: (value: number) => React.ReactNode
  hideSensitive?: boolean
  onSelectDate?: (date: string) => void
  onSelectWeek?: (week: CycleWeekSummary) => void
}

export function CycleCalendar(props: CycleCalendarProps) {
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null)

  useEffect(() => {
    setSelectedDateKey(null)
  }, [props.selectedMonth, props.selectedYear])

  const currentDate = useFinancialToday()
  const calendar = useMemo(() => buildCycleCalendar({
    today: currentDate,
    selectedMonth: props.selectedMonth,
    selectedYear: props.selectedYear,
    cycleDay: props.cycleDay,
    transactions: props.transactions,
    recurringPayments: props.recurringPayments,
  }), [currentDate, props.selectedMonth, props.selectedYear, props.cycleDay, props.transactions, props.recurringPayments])
  const selectedDay = selectedDateKey ? calendar.days.find(day => day.dateKey === selectedDateKey) ?? null : null

  const today = formatCalendarDate(currentDate)

  // Rows of seven, Sunday first; the cycle's weeks are the same Sunday-to-Saturday rows, so each
  // row carries its own week's total.
  const rows = useMemo(() => {
    const cells: (CycleCalendarDay | null)[] = [
      ...Array.from({ length: calendar.startDayOfWeek }, () => null),
      ...calendar.days,
    ]
    while (cells.length % 7 !== 0) cells.push(null)
    return Array.from({ length: cells.length / 7 }, (_, index) => cells.slice(index * 7, index * 7 + 7))
  }, [calendar])

  return (
    <section id="report-section-calendar" aria-labelledby="report-calendar-heading" className="@container space-y-3">
      <SectionHeader
        titleId="report-calendar-heading"
        title={(
          <span className="flex items-center gap-1">
            Cycle calendar
            <InfoHint
              label="cycle calendar bars"
              text="Shows cashflow rhythms across this billing cycle, one row per week. Each bar is one day's spending, so busy days and upcoming bills stand out. Tap any day for its full breakdown."
            />
          </span>
        )}
      />
      <div className={cn(panelClass, 'min-w-0 p-3 sm:p-5')}>
        <CycleWeekRows
          rows={rows}
          weeks={calendar.weeks}
          today={today}
          hideSensitive={props.hideSensitive}
          formatNet={props.formatNet}
          onSelectDay={day => setSelectedDateKey(day.dateKey)}
          onSelectWeek={props.onSelectWeek}
        />

        {/* One quiet legend line for the corner dots; the heading's help says what a bar is. */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-caption text-muted-foreground">
          {props.hideSensitive && <p>Bars are hidden while amounts are hidden.</p>}
          <div className="ml-auto flex items-center gap-3">
            <span className="flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-amber-500" aria-hidden="true" />Bill due</span>
            <span className="flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true" />Bill paid</span>
          </div>
        </div>
      </div>

      <CycleCalendarDaySheet
        day={selectedDay}
        isOpen={!!selectedDay}
        onClose={() => setSelectedDateKey(null)}
        onViewInLedger={props.onSelectDate}
        formatAmount={props.formatNet}
        hideSensitive={props.hideSensitive}
      />
    </section>
  )
}
