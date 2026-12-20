import React from 'react'
import { ChevronRight } from 'lucide-react'
import type { SavingsGoal } from '../../types'
import { computePace, cycleKeyFor, orderForFunding } from '../../lib/savingsGoals'
import { financialDate } from '../../lib/financialDate'
import { CommitmentIcon } from '../semanticIcons'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { NoticeCard } from '../ui/NoticeCard'

interface UnfundedCommitmentsCardProps {
  savingsGoals: readonly SavingsGoal[]
  cycleDay: number
  formatSensitive: (value: number) => React.ReactNode
  onOpenCommitments: (commitmentId?: number) => void
}

/**
 * Surfaces active commitments that still need money set aside in the current cycle.
 * Resets automatically when a new cycle begins and disappears once every commitment is funded.
 */
export function UnfundedCommitmentsCard({
  savingsGoals,
  cycleDay,
  formatSensitive,
  onOpenCommitments,
}: UnfundedCommitmentsCardProps) {
  const todayKey = financialDate()
  const unfunded = React.useMemo(() => {
    const today = new Date(`${todayKey}T00:00:00`)
    const cycleKey = cycleKeyFor(today, cycleDay)
    const active = orderForFunding(
      savingsGoals.filter(goal => goal.status === 'active' && !goal.isPendingDelete),
    )
    return active
      .map(goal => ({ goal, pace: computePace(goal, today, cycleDay, cycleKey) }))
      .filter(entry => entry.pace.outstandingThisCycle > 0)
  }, [savingsGoals, cycleDay, todayKey])

  if (unfunded.length === 0) return null

  const totalOutstanding = Math.round(
    unfunded.reduce((sum, entry) => sum + entry.pace.outstandingThisCycle, 0) * 100,
  ) / 100
  const primary = unfunded[0].goal
  const primaryBucket = primary.fundingBucket ?? 'Rewards'
  const othersCount = unfunded.length - 1
  const count = unfunded.length

  return (
    <NoticeCard
      tone="attention"
      icon={<CommitmentIcon />}
      titleId="unfunded-commitments-heading"
      title={count === 1 ? '1 commitment needs funding' : `${count} commitments need funding`}
      badge={<Badge tone="warning">This cycle</Badge>}
      description={(
        <>
          {count === 1
            ? <>{primary.name} ({primaryBucket}) needs {formatSensitive(totalOutstanding)} set aside this cycle.</>
            : <>{primary.name} ({primaryBucket}) and {othersCount} other{othersCount === 1 ? '' : 's'} need {formatSensitive(totalOutstanding)} set aside this cycle.</>}
        </>
      )}
      actions={(
        <Button
          variant="primary"
          size="sm"
          onClick={() => onOpenCommitments(count === 1 ? primary.id : undefined)}
        >
          Fund commitments
          <ChevronRight className="size-3.5" aria-hidden="true" />
        </Button>
      )}
    />
  )
}
