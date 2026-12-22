import { Panel } from '../Panel'
import { Skeleton } from '../Skeleton'

export function ForecastOutlookSkeleton() {
  return (
    <Panel aria-hidden="true" className="@container min-w-0 space-y-4">
      <div className="flex items-center justify-between gap-3"><Skeleton className="h-6 w-24" /><Skeleton className="h-11 w-36 rounded-control lg:h-9" /></div>
      <Skeleton className="h-5 w-72 max-w-full" />
      <Skeleton className="h-11 w-96 max-w-full rounded-full" />
      <div className="flex flex-col gap-4 @xl:flex-row @xl:items-end @xl:justify-between">
        <div className="space-y-1.5"><Skeleton className="h-4 w-36" /><Skeleton className="h-8 w-40" /><Skeleton className="h-4 w-32" /></div>
        <div className="space-y-1.5"><Skeleton className="h-4 w-14" /><Skeleton className="h-5 w-24" /><Skeleton className="h-4 w-20" /></div>
      </div>
      <Skeleton className="aspect-[3/1] max-h-60 min-h-40 w-full rounded-control sm:min-h-48 lg:min-h-52" />
      <div className="mt-2 h-4" />
      <Skeleton className="ml-auto h-11 w-36 rounded-full lg:h-9" />
    </Panel>
  )
}

export function ForecastCyclesSkeleton() {
  return (
    <Panel aria-hidden="true" padding="none" className="@container overflow-hidden">
      <div className="divide-y divide-border/60">
        {[0, 1, 2, 3, 4].map(index => (
          <div key={index} className="space-y-3 px-4 py-4 sm:px-5">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1"><Skeleton className="h-5 w-28" /><Skeleton className="h-4 w-36" /></div>
              <Skeleton className="hidden h-9 w-40 rounded-full @2xl:block" />
            </div>
            <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-5">
              {[0, 1, 2, 3, 4].map(figure => (
                <div key={figure} className={figure === 0 ? 'col-span-2 flex justify-between gap-3 @2xl:col-span-1 @2xl:block @2xl:space-y-1' : 'space-y-1'}>
                  <Skeleton className="h-4 w-14 max-w-full" /><Skeleton className="h-5 w-20 max-w-full" />
                </div>
              ))}
            </div>
            <Skeleton className="h-11 w-32 rounded-full @2xl:hidden" />
          </div>
        ))}
      </div>
    </Panel>
  )
}

export function ForecastPageSkeleton() {
  return (
    <div className="@container space-y-5 pb-8" role="status" aria-label="Loading forecast">
      <div className="space-y-2"><Skeleton className="h-7 w-32 sm:h-[34px]" /><Skeleton className="h-5 w-72 max-w-full" /></div>
      <div className="grid min-w-0 items-start gap-5 @5xl:grid-cols-[minmax(0,1fr)_22rem] @5xl:grid-rows-[auto_1fr] @5xl:gap-6">
        <ForecastOutlookSkeleton />
        <Panel className="space-y-4 @5xl:col-start-2 @5xl:row-span-2 @5xl:row-start-1">
          <div className="space-y-1"><Skeleton className="h-6 w-24" /><Skeleton className="h-4 w-full" /></div>
          {[0, 1].map(index => (
            <div key={index} className="space-y-1.5"><Skeleton className="h-4 w-40 max-w-full" /><Skeleton className="h-11 w-full rounded-control" /></div>
          ))}
          <Skeleton className="ml-auto h-11 w-28 rounded-full lg:h-9" />
        </Panel>
        <div className="space-y-3">
          <Skeleton className="h-6 w-48" />
          <ForecastCyclesSkeleton />
        </div>
      </div>
    </div>
  )
}
