import { AlertTriangle, ChevronRight, PieChart } from 'lucide-react'
import type { AppNavigationOptions } from '../../lib/appLocation'
import type { AppTab, InvestmentAllocationOverview } from '../../types'
import { hasActiveTargets, unsortedHoldings } from '../../lib/investmentGroups'
import { Button } from '../ui/Button'
import { NoticeCard } from '../ui/NoticeCard'

interface InvestmentPlanExceptionCardProps {
  allocation: InvestmentAllocationOverview | null
  hideSensitive?: boolean
  onNavigate: (tab: AppTab, options?: AppNavigationOptions) => void
}

export function InvestmentPlanExceptionCard({
  allocation,
  hideSensitive = false,
  onNavigate,
}: InvestmentPlanExceptionCardProps) {
  if (!allocation || !hasActiveTargets(allocation.plan) || (allocation.status !== 'Alert' && allocation.status !== 'Incomplete')) return null

  const incomplete = allocation.status === 'Incomplete'
  // Only sorting is done in the plan's settings; a missing price is waited for, or typed in, on the portfolio.
  const unsorted = incomplete && unsortedHoldings(allocation).length > 0
  const alertSleeve = allocation.sleeves
    .filter(value => value.status === 'Alert')
    .sort((a, b) => Math.abs(b.driftPercentagePoints ?? 0) - Math.abs(a.driftPercentagePoints ?? 0))[0]
  const open = () => {
    if (unsorted) {
      onNavigate('settings', { search: { section: 'investment-plan' } })
    } else {
      onNavigate('investments')
    }
  }

  return (
    <NoticeCard
      tone="attention"
      icon={incomplete ? <PieChart /> : <AlertTriangle />}
      titleId="investment-plan-exception"
      title={unsorted ? 'Investment plan needs setup' : incomplete ? 'Your investment mix is waiting on a price' : 'Investment allocation needs attention'}
      description={incomplete
        ? allocation.incompleteReasons[0] ?? 'Sort every holding into a group to see how far each one has drifted.'
        : hideSensitive
          ? `${alertSleeve?.label ?? 'A portfolio group'} is outside your drift alert threshold.`
          : `${alertSleeve?.label ?? 'A portfolio group'} is ${Math.abs(alertSleeve?.driftPercentagePoints ?? 0).toFixed(1)} percentage points from target.`}
      actions={(
        <Button variant="secondary" size="sm" onClick={open}>
          {unsorted ? 'Finish setup' : incomplete ? 'View investments' : 'Review plan'}
          <ChevronRight className="size-3.5" aria-hidden="true" />
        </Button>
      )}
    />
  )
}
