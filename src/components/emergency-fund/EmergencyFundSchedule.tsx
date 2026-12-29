import { useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import type { StabilityIouCycle } from '../../lib/stabilityIou'
import { cycleMonthLabel } from '../../lib/stabilityIouLabels'
import { cn } from '../../lib/utils'
import { Button } from '../ui/Button'

interface EmergencyFundScheduleProps {
  cycles: StabilityIouCycle[]
  cycleKey: string
  owed: number
  /** The last payment fills the fund, which clears what would still be owed after it. */
  endsAtTarget?: boolean
  formatSensitive: (value: number) => ReactNode
}

const COLLAPSED_ROWS = 5

/** Each payment ahead and what it leaves owed, so the plan can be seen running down to nothing. */
export function EmergencyFundSchedule({ cycles, cycleKey, owed, endsAtTarget = false, formatSensitive }: EmergencyFundScheduleProps) {
  const [expanded, setExpanded] = useState(false)
  if (cycles.length === 0) return null
  // One hidden row would take as much room as the button that reveals it.
  const canCollapse = cycles.length > COLLAPSED_ROWS + 1
  const shown = canCollapse && !expanded ? cycles.slice(0, COLLAPSED_ROWS) : cycles

  return (
    <div className="min-w-0">
      <table className="w-full text-label tabular-nums">
        <caption className="mb-2 text-left text-label font-medium text-foreground">Payments ahead</caption>
        <thead>
          <tr className="text-caption text-muted-foreground">
            <th scope="col" className="pb-1.5 text-left font-normal">Cycle</th>
            <th scope="col" className="pb-1.5 text-right font-normal">Payment</th>
            <th scope="col" className="pb-1.5 text-right font-normal">Then owed</th>
          </tr>
        </thead>
        <tbody>
          {shown.map(cycle => {
            const done = cycle.owedAfter <= 0
            return (
              <tr key={cycle.cycleKey} className="border-t border-border/60">
                <th scope="row" className="py-2.5 pr-3 text-left align-top font-normal text-foreground">
                  {cycleMonthLabel(cycle.cycleKey)}
                  {cycle.cycleKey === cycleKey && <span className="block text-caption text-muted-foreground">Still due now</span>}
                </th>
                <td className="py-2.5 text-right align-top font-medium text-foreground">{formatSensitive(cycle.payment)}</td>
                <td className="w-2/5 py-2.5 pl-3 text-right align-top text-muted-foreground">
                  {done ? <span className="font-medium text-emerald-700 dark:text-emerald-300">{endsAtTarget ? 'Fund full' : 'Paid off'}</span> : formatSensitive(cycle.owedAfter)}
                  <span aria-hidden="true" className="mt-1.5 flex h-1 justify-end overflow-hidden rounded-full bg-foreground/8">
                    <span className="rounded-full bg-amber-500" style={{ width: `${owed > 0 ? Math.min(100, cycle.owedAfter / owed * 100) : 0}%` }} />
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {canCollapse && (
        <div className="mt-1 flex justify-end">
          <Button variant="tertiary" size="sm" type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)} className="-mr-2 text-muted-foreground">
            {expanded ? 'Show fewer' : `Show all ${cycles.length}`}
            <ChevronDown className={cn('size-4 transition-transform duration-200', expanded && 'rotate-180')} aria-hidden />
          </Button>
        </div>
      )}
    </div>
  )
}
