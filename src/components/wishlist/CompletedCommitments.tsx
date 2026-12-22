import React from 'react'
import { CheckCircle2 } from 'lucide-react'
import type { SavingsGoal } from '../../types'
import { formatCommitmentDate } from '../../lib/commitmentProgress'
import { financialDate } from '../../lib/financialDate'
import { DataTablePagination } from '../ui/DataTable'
import { DisclosurePanel } from '../ui/DisclosurePanel'
import { useClientPagination } from '../ui/useClientPagination'

interface CompletedCommitmentsProps {
  goals: SavingsGoal[]
  highlightedId?: string | null
  formatSensitive: (value: number) => React.ReactNode
}

/** Finished commitments as history: folded away until asked for, or until search lands on one. */
export function CompletedCommitments({ goals, highlightedId, formatSensitive }: CompletedCommitmentsProps) {
  const highlightedIndex = goals.findIndex(goal => String(goal.id) === highlightedId)
  const [open, setOpen] = React.useState(highlightedIndex >= 0)
  React.useEffect(() => {
    if (highlightedIndex >= 0) setOpen(true)
  }, [highlightedIndex])
  const pagination = useClientPagination(goals.length, 9, -1, highlightedIndex)
  if (goals.length === 0) return null

  return (
    <DisclosurePanel
      icon={<CheckCircle2 className="text-emerald-600 dark:text-emerald-400" aria-hidden />}
      title="Completed"
      status={<span className="tabular-nums text-muted-foreground">{goals.length}</span>}
      open={open}
      onToggle={() => setOpen(value => !value)}
      bodyClassName="space-y-0 p-0"
    >
      <ul className="divide-y divide-border/60">
        {goals.slice(pagination.start, pagination.end).map(goal => (
          <li key={goal.id} id={`commitment-card-${goal.id}`} className="flex min-h-14 items-center justify-between gap-3 px-5 py-2.5">
            <span className="min-w-0">
              <span className="block truncate text-body font-medium text-foreground">{goal.name}</span>
              <span className="block text-caption text-muted-foreground">
                {goal.fundingBucket}{goal.completedAt ? ` · ${formatCommitmentDate(financialDate(new Date(goal.completedAt)))}` : ''}
              </span>
            </span>
            <span className="shrink-0 text-label tabular-nums text-muted-foreground">{formatSensitive(goal.completedAmount ?? goal.targetAmount)}</span>
          </li>
        ))}
      </ul>
      {goals.length > pagination.pageSize && (
        <div className="border-t border-border/60 px-5 py-3">
          <DataTablePagination
            centerOnMobile
            currentPage={pagination.page}
            pageSize={pagination.pageSize}
            totalItems={goals.length}
            totalPages={pagination.totalPages}
            showPageSize={false}
            onPageChange={pagination.setPage}
            onPageSizeChange={() => undefined}
          />
        </div>
      )}
    </DisclosurePanel>
  )
}
