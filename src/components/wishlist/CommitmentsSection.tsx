import React from 'react'
import type { SavingsGoal, SavingsGoalFundingBucket } from '../../types'
import type { GoalPoolSummary } from '../../lib/savingsGoals'
import { CommitmentIcon } from '../semanticIcons'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { CommitmentPoolPanel } from './CommitmentPoolPanel'
import { CompletedCommitments } from './CompletedCommitments'
import { SavingsGoalCard } from './SavingsGoalCard'

interface CommitmentsSectionProps {
  highlightedId?: string | null
  /** One entry per bucket that has active commitments. */
  pools: GoalPoolSummary[]
  completedGoals: SavingsGoal[]
  formatSensitive: (value: number) => React.ReactNode
  hideSensitive: boolean
  isOffline: boolean
  isBucketFunding: (bucket: SavingsGoalFundingBucket) => boolean
  isGoalSyncing: (id: number) => boolean
  isGoalDeleting: (id: number) => boolean
  onAddGoal: () => void
  onEditGoal: (goal: SavingsGoal) => void
  onDeleteGoal: (id: number) => void
  onCompleteGoal: (id: number) => void
  onTopUp: (goal: SavingsGoal) => void
  onRelease: (goal: SavingsGoal) => void
  onAddInterest?: (goal: SavingsGoal) => void
  onFundCycle: (bucket: SavingsGoalFundingBucket) => void
  onViewHistory?: (bucket: SavingsGoalFundingBucket) => void
}

/**
 * Commitments under the bucket that pays for them. Every limit on a commitment -- what is free, what
 * can be set aside, whether it can be completed -- belongs to its bucket, so the two are shown
 * together instead of one list beside a separate stack of balances.
 */
export const CommitmentsSection: React.FC<CommitmentsSectionProps> = ({
  highlightedId,
  pools,
  completedGoals,
  formatSensitive,
  hideSensitive,
  isOffline,
  isBucketFunding,
  isGoalSyncing,
  isGoalDeleting,
  onAddGoal,
  onEditGoal,
  onDeleteGoal,
  onCompleteGoal,
  onTopUp,
  onRelease,
  onAddInterest,
  onFundCycle,
  onViewHistory,
}) => (
  <div className="space-y-4">
    {pools.length === 0 && (
      <EmptyState
        icon={<CommitmentIcon className="size-5" aria-hidden />}
        title={completedGoals.length > 0 ? 'Nothing being saved for right now' : 'No commitments yet'}
        description="Hold back money each cycle for something you know is coming, like insurance or a trip."
        actions={<Button size="sm" onClick={onAddGoal} disabled={hideSensitive}>Add commitment</Button>}
      />
    )}
    {pools.map(pool => {
      const bucket = pool.fundingBucket
      return (
        <CommitmentPoolPanel
          key={bucket}
          pool={pool}
          formatSensitive={formatSensitive}
          hideSensitive={hideSensitive}
          isOffline={isOffline}
          isFunding={isBucketFunding(bucket)}
          onFundCycle={() => onFundCycle(bucket)}
          onViewHistory={onViewHistory ? () => onViewHistory(bucket) : undefined}
        >
          {pool.activeGoals.map(goal => {
            const pace = pool.paces.get(goal.id)
            return pace && (
              <SavingsGoalCard
                key={goal.id}
                elementId={`commitment-card-${goal.id}`}
                goal={goal}
                pace={pace}
                isBucketShort={pool.overclaimed > 0}
                formatSensitive={formatSensitive}
                hideSensitive={hideSensitive}
                isSyncing={isGoalSyncing(goal.id)}
                isDeleting={isGoalDeleting(goal.id)}
                onEdit={onEditGoal}
                onDelete={onDeleteGoal}
                onComplete={onCompleteGoal}
                onTopUp={onTopUp}
                onRelease={onRelease}
                onAddInterest={onAddInterest}
              />
            )
          })}
        </CommitmentPoolPanel>
      )
    })}
    <CompletedCommitments goals={completedGoals} highlightedId={highlightedId} formatSensitive={formatSensitive} />
  </div>
)
