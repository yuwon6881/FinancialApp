// Placeholders never re-render with new input, so memoizing them only adds download weight.
'use no memo'

import { PageHeader } from '../PageHeader'
import { Panel } from '../Panel'
import { Skeleton } from '../Skeleton'

/** Mirrors Plan → Stability fund: what is owed beside the payments ahead, withdrawals, and the fund. */
export function EmergencyFundPageSkeleton() {
  return (
    <div data-testid="emergency-fund-skeleton" className="@container space-y-5 pb-8" role="status" aria-label="Loading Stability fund">
      <PageHeader title={<Skeleton className="h-7 w-44 sm:h-[34px]" />} />
      <div className="grid min-w-0 items-start gap-5 @4xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Panel className="space-y-4 @4xl:col-start-2 @4xl:row-start-1">
          <Skeleton className="h-6 w-16" />
          <div className="space-y-1.5"><Skeleton className="h-4 w-16" /><Skeleton className="h-8 w-36" /></div>
          <Skeleton className="h-2 w-full rounded-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-4/5" />
        </Panel>
        <div className="min-w-0 space-y-5 @4xl:col-start-1 @4xl:row-start-1">
          <Panel className="@container space-y-4">
            <div className="flex items-center gap-3"><Skeleton className="h-6 w-40" /><Skeleton className="h-5 w-24 rounded-full" /></div>
            <div className="grid gap-x-8 gap-y-6 @2xl:grid-cols-2">
              <div className="space-y-4">
                <div className="space-y-1.5"><Skeleton className="h-4 w-20" /><Skeleton className="h-8 w-36" /><Skeleton className="h-4 w-44" /></div>
                <Skeleton className="h-24 w-full rounded-control" />
                <div className="flex justify-end"><Skeleton className="h-11 w-36 rounded-full lg:h-9" /></div>
              </div>
              <div className="space-y-3">
                <Skeleton className="h-5 w-32" />
                {[0, 1, 2].map(index => (
                  <div key={index} className="flex justify-between gap-3 py-1.5"><Skeleton className="h-5 w-20" /><Skeleton className="h-5 w-20" /><Skeleton className="h-5 w-20" /></div>
                ))}
              </div>
            </div>
          </Panel>
          <Panel className="space-y-3">
            <Skeleton className="h-6 w-32" />
            {[0, 1].map(index => (
              <div key={index} className="space-y-2 py-2"><div className="flex justify-between gap-3"><Skeleton className="h-5 w-40" /><Skeleton className="h-5 w-24" /></div><Skeleton className="h-1 w-full rounded-full" /></div>
            ))}
          </Panel>
        </div>
      </div>
    </div>
  )
}
