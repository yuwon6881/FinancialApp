import { useState } from 'react'
import { ArrowRight, Circle } from 'lucide-react'
import type { InvestmentAllocationOverview } from '../../types'
import { unsortedHoldings } from '../../lib/investmentGroups'
import { Button } from '../ui/Button'

/** A checklist longer than this hides the rest behind "Show more": nine lines of setup was a wall. */
const CHECKLIST_PREVIEW = 3

/** What still stands between the portfolio and a mix that can be measured against the plan. */
export function InvestmentSetupChecklist({ allocation, onConfigure }: {
  allocation: InvestmentAllocationOverview
  onConfigure: () => void
}) {
  const [showAll, setShowAll] = useState(false)
  const reasons = allocation.incompleteReasons
  const steps = showAll ? reasons : reasons.slice(0, CHECKLIST_PREVIEW)
  // A missing price also leaves the plan incomplete, and no amount of sorting brings one.
  const classificationIncomplete = allocation.status === 'Incomplete' && unsortedHoldings(allocation).length > 0

  return (
    <div className="mx-5 mb-5 mt-2 rounded-control inset-group p-4 sm:mx-6">
      <h3 className="text-label font-medium text-foreground">{classificationIncomplete ? 'What to do next' : 'Why guidance is unavailable'}</h3>
      <ul className="mt-2 space-y-1.5">
        {steps.map(reason => (
          <li key={reason} className="flex items-start gap-2 text-caption text-muted-foreground">
            <Circle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0">{reason}</span>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
        {reasons.length > CHECKLIST_PREVIEW && (
          <Button variant="tertiary" size="sm" className="-ml-3.5 mr-auto text-muted-foreground" aria-expanded={showAll} onClick={() => setShowAll(value => !value)}>
            {showAll ? 'Show fewer' : `Show ${reasons.length - steps.length} more`}
          </Button>
        )}
        {classificationIncomplete && (
          <Button variant="secondary" size="sm" onClick={onConfigure}>
            Finish classification <ArrowRight className="size-4" aria-hidden="true" />
          </Button>
        )}
      </div>
    </div>
  )
}
