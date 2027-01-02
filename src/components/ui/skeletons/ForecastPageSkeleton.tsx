// Placeholders never re-render with new input, so memoizing them only adds download weight.
'use no memo'

import { Panel } from '../Panel'
import { Skeleton } from '../Skeleton'

export function ForecastOutlookSkeleton() {
  return (
    <Panel aria-hidden="true" className="@container min-w-0 space-y-4">
      <div className="flex items-start gap-3">
        <Skeleton className="mt-0.5 size-5 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1 space-y-1.5"><Skeleton className="h-6 w-72 max-w-full" /><Skeleton className="h-5 w-56 max-w-full" /></div>
      </div>
      <div className="grid min-w-0 gap-4 border-t border-border/60 pt-4 @min-[40rem]:grid-cols-[minmax(0,1fr)_17rem] @min-[40rem]:gap-6">
        <div className="min-w-0">
          <Skeleton className="h-4 w-36" /><Skeleton className="mt-1.5 h-7 w-40" /><Skeleton className="mb-4 mt-1 h-4 w-48 max-w-full" />
          <Skeleton className="aspect-[3/1] max-h-60 min-h-40 w-full rounded-control sm:min-h-48 lg:min-h-52" />
          <div className="mt-2 h-4" />
        </div>
        <div className="space-y-0.5">
          {[0, 1, 2, 3, 4].map(index => (
            <div key={index} className="flex min-h-11.5 items-center gap-3 px-3 lg:min-h-13">
              <Skeleton className="size-2.5 shrink-0 rounded-full" />
              <div className="flex-1 space-y-1"><Skeleton className="h-4 w-20" /><Skeleton className="h-3.5 w-28" /></div>
              <Skeleton className="h-5 w-16" />
            </div>
          ))}
        </div>
      </div>
    </Panel>
  )
}

export function ForecastCyclesSkeleton() {
  return (
    <div aria-hidden="true" className="space-y-3">
      <Skeleton className="h-6 w-32" />
      <Panel padding="none" className="overflow-hidden p-1.5 sm:p-2">
        <div className="flex justify-between border-b border-border/60 px-3 pb-2 pt-1.5"><Skeleton className="h-4 w-10" /><Skeleton className="mr-7 h-4 w-10" /></div>
        <div className="divide-y divide-border/60">
          {[0, 1, 2, 3, 4].map(index => (
            <div key={index} className="flex min-h-12 items-center justify-between gap-3 px-3 lg:min-h-14">
              <Skeleton className="h-4 w-32" /><Skeleton className="mr-7 h-4 w-20" />
            </div>
          ))}
        </div>
      </Panel>
    </div>
  )
}

export function ForecastPageSkeleton() {
  return (
    <div className="@container space-y-5 pb-8" role="status" aria-label="Loading forecast">
      <div className="space-y-2 pt-1">
        <div className="flex items-center justify-between gap-3"><Skeleton className="h-7 w-32 sm:h-[34px]" /><Skeleton className="h-11 w-36 rounded-control lg:h-9" /></div>
        <Skeleton className="h-5 w-72 max-w-full" />
      </div>
      <div className="grid min-w-0 items-start gap-5 @5xl:grid-cols-[minmax(0,1fr)_21rem] @5xl:grid-rows-[auto_1fr] @5xl:gap-6">
        <ForecastOutlookSkeleton />
        <Panel className="space-y-4 @5xl:col-start-2 @5xl:row-span-2 @5xl:row-start-1">
          <div className="space-y-1"><Skeleton className="h-6 w-28" /><Skeleton className="h-4 w-full" /></div>
          {[0, 1].map(index => (
            <div key={index} className="space-y-1.5"><Skeleton className="h-4 w-40 max-w-full" /><Skeleton className="h-11 w-full rounded-control" /></div>
          ))}
          <div className="space-y-3 border-t border-border pt-4"><Skeleton className="h-5 w-20" /><Skeleton className="ml-auto h-11 w-32 rounded-full lg:h-9" /></div>
        </Panel>
        <ForecastCyclesSkeleton />
      </div>
    </div>
  )
}
