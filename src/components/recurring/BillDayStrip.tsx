import { useFinancialToday } from '../../lib/useFinancialToday'
import React from 'react'
import type { ActiveRecurringPayment } from '../../types'
import type { BillTimelineModel } from '../../lib/billTimeline'
import { cn } from '../../lib/utils'
import { Button } from '../ui/Button'
import { useScrollEdgeFade } from '../ui/useScrollEdgeFade'
import { formatDateForApi, MONTH_NAMES } from '../../lib/cycle'

interface BillDayStripProps {
  model: BillTimelineModel
  selectedDay: string | null
  onSelectDay: (day: string | null) => void
}

type DayTone = 'recorded' | 'paid' | 'part' | 'overdue' | 'upcoming' | 'skipped'

const DOT: Record<DayTone, string> = {
  recorded: 'bg-muted-foreground',
  paid: 'bg-emerald-500',
  part: 'bg-primary',
  overdue: 'bg-red-500',
  upcoming: 'bg-muted-foreground/60',
  skipped: 'bg-muted-foreground/25',
}

const TONE_LABEL: Record<DayTone, string> = {
  recorded: 'payment recorded, original bill unavailable',
  paid: 'paid',
  part: 'part paid',
  overdue: 'overdue',
  upcoming: 'due',
  skipped: 'skipped',
}

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const

const isoOf = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

function billTone(bill: ActiveRecurringPayment, iso: string, todayIso: string): DayTone {
  if (bill.status === 'Discarded') return 'skipped'
  if (bill.reconstructed) return 'recorded'
  if (bill.status === 'Paid' || bill.status === 'SettledByLoanPayoff') return 'paid'
  if (bill.status === 'PartiallyPaid') return 'part'
  return iso < todayIso ? 'overdue' : 'upcoming'
}

/**
 * The cycle as a row of days, every day visible at once: a dot under each day a bill falls on,
 * coloured by whether it is paid. Tapping a day narrows the list below to that day's bills.
 */
export const BillDayStrip: React.FC<BillDayStripProps> = ({ model, selectedDay, onSelectDay }) => {
  const scrollRef = React.useRef<HTMLOListElement>(null)
  const todayIso = formatDateForApi(useFinancialToday())
  const nodesByDay = React.useMemo(() => new Map(model.timelineNodes.map(node => [node.dueDate, node])), [model.timelineNodes])
  const days = React.useMemo(() => {
    const list: Date[] = []
    const start = new Date(model.startTime)
    const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate())
    // A guard on the length keeps a malformed range from spinning.
    while (cursor.getTime() <= model.endTime && list.length < 40) {
      list.push(new Date(cursor))
      cursor.setDate(cursor.getDate() + 1)
    }
    return list
  }, [model.endTime, model.startTime])

  // Start with today in view rather than the first day of the cycle.
  React.useEffect(() => {
    const rail = scrollRef.current
    const today = rail?.querySelector<HTMLElement>('[data-today]')
    if (!rail || !today) return
    rail.scrollLeft = Math.max(0, today.offsetLeft - rail.clientWidth / 2 + today.offsetWidth / 2)
  }, [days])

  const { edges, onScroll, style: fadeStyle } = useScrollEdgeFade(scrollRef, days)

  const tones = new Set(model.timelineNodes.flatMap(node => node.bills.map(bill => billTone(bill, node.dueDate, todayIso))))

  return (
    <div className="mt-4 border-t border-border/60 pt-3">
      <ol
        ref={scrollRef}
        onScroll={onScroll}
        data-fade-start={edges.start || undefined}
        data-fade-end={edges.end || undefined}
        style={fadeStyle}
        aria-label="Days in this cycle"
        // Focusable so the row can be scrolled from the keyboard even on a cycle with no bills.
        tabIndex={0}
        className="no-scrollbar rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring -mx-1 grid auto-cols-[minmax(2.5rem,1fr)] grid-flow-col overflow-x-auto px-1 pb-1"
      >
        {days.map(date => {
          const iso = isoOf(date)
          const node = nodesByDay.get(iso)
          const isToday = iso === todayIso
          const isPast = iso < todayIso
          const isSelected = selectedDay === iso
          const bills = node?.bills.map(bill => ({ id: bill.id, name: bill.name, tone: billTone(bill, iso, todayIso) })) ?? []
          const statusLabel = bills.map(bill => `${bill.name}, ${TONE_LABEL[bill.tone]}`).join('. ')
          const dateLabel = `${MONTH_NAMES[date.getMonth()]} ${date.getDate()}`
          return (
            <li key={iso} data-today={isToday || undefined} className="flex flex-col items-center gap-1">
              <span aria-hidden="true" className={cn('text-micro', isToday ? 'font-semibold text-foreground' : 'text-muted-foreground/80')}>
                {WEEKDAYS[date.getDay()]}
              </span>
              {bills.length > 0 ? (
                <Button
                  variant="tertiary"
                  size="icon"
                  aria-pressed={isSelected}
                  aria-label={`${dateLabel}: ${statusLabel}`}
                  onClick={() => onSelectDay(isSelected ? null : iso)}
                  className={cn(
                    'size-10 rounded-full p-0 text-label font-semibold tabular-nums lg:size-10',
                    isSelected
                      ? 'bg-foreground text-background hover:bg-foreground/90'
                      : 'bg-surface-2 text-foreground hover:bg-surface-3 dark:bg-surface-3 dark:hover:bg-surface-3/70',
                    isToday && !isSelected && 'ring-2 ring-foreground/70 ring-inset',
                  )}
                >
                  {date.getDate()}
                </Button>
              ) : (
                <span
                  aria-hidden="true"
                  className={cn(
                    'grid size-10 place-items-center rounded-full text-label tabular-nums',
                    isToday ? 'font-semibold text-foreground ring-2 ring-foreground/70 ring-inset' : isPast ? 'text-muted-foreground' : 'text-foreground/80',
                  )}
                >
                  {date.getDate()}
                </span>
              )}
              <span aria-hidden="true" className="flex h-1.5 items-center gap-0.5">
                {bills.slice(0, 3).map(bill => (
                  <span key={bill.id} className={cn('size-1.5 rounded-full', DOT[bill.tone])} />
                ))}
              </span>
            </li>
          )
        })}
      </ol>

      <ul aria-label="Colour key" className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted-foreground">
        {(['paid', 'part', 'upcoming', 'overdue', 'skipped'] as const).filter(tone => tones.has(tone)).map(tone => (
          <li key={tone} className="flex items-center gap-1.5">
            <span aria-hidden="true" className={cn('size-1.5 rounded-full', DOT[tone])} />
            {TONE_LABEL[tone].replace(/^./, letter => letter.toUpperCase())}
          </li>
        ))}
      </ul>
    </div>
  )
}
