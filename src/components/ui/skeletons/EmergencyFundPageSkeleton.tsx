import { PageHeader } from '../PageHeader'
import { Panel } from '../Panel'
import { Skeleton } from '../Skeleton'

/** Mirrors Plan → Emergency fund: the IOU panel and withdrawals beside the fund panel. */
export function EmergencyFundPageSkeleton() {
  return (
    <div data-testid="emergency-fund-skeleton" className="mx-auto w-full max-w-5xl space-y-5 pb-8" role="status" aria-label="Loading emergency fund">
      <PageHeader title={<Skeleton className="h-7 w-44 sm:h-[34px]" />} />
      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-5">
          <Panel className="space-y-4">
            <div className="flex items-center justify-between gap-3"><Skeleton className="h-6 w-40" /><Skeleton className="h-5 w-24 rounded-full" /></div>
            <div className="grid gap-4 sm:grid-cols-3">
              {[0, 1, 2].map(index => (
                <div key={index} className="space-y-1.5"><Skeleton className="h-4 w-20" /><Skeleton className="h-6 w-28" /></div>
              ))}
            </div>
            <Skeleton className="h-2 w-full rounded-full" />
            <Skeleton className="h-10 w-full rounded-control" />
            <div className="flex justify-end"><Skeleton className="h-11 w-36 rounded-full lg:h-9" /></div>
          </Panel>
          <Panel className="space-y-3">
            <Skeleton className="h-6 w-32" />
            {[0, 1].map(index => (
              <div key={index} className="space-y-2 py-2"><div className="flex justify-between gap-3"><Skeleton className="h-5 w-40" /><Skeleton className="h-5 w-24" /></div><Skeleton className="h-1 w-full rounded-full" /></div>
            ))}
          </Panel>
        </div>
        <Panel className="order-first space-y-3 lg:order-none">
          <Skeleton className="h-6 w-16" />
          <div className="space-y-1.5"><Skeleton className="h-4 w-16" /><Skeleton className="h-6 w-28" /></div>
          <Skeleton className="h-2 w-full rounded-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-4/5" />
        </Panel>
      </div>
    </div>
  )
}
