// Placeholders never re-render with new input, so memoizing them only adds download weight.
'use no memo'

import { cn } from '../../../lib/utils'
import { PageHeader } from '../PageHeader'
import { panelClass } from '../panelStyles'
import { Skeleton } from '../Skeleton'

export function InvestmentPageSkeleton() {
  return (
    <div data-testid="investments-skeleton" className="@container min-w-0 space-y-6">
      <PageHeader title={<Skeleton className="h-7 w-44 sm:h-[34px] sm:w-64" />} titleActions={<Skeleton className="h-11 w-28 rounded-full sm:w-40 lg:h-9" />} />
      <div className={cn(panelClass, '@container overflow-hidden')}>
        <div className="grid gap-4 p-5 sm:p-6 @4xl:grid-cols-[minmax(14.5rem,17.5rem)_minmax(0,1fr)] @4xl:gap-0">
          <div className="@4xl:pr-7">
            <Skeleton className="h-[18px] w-28" />
            <Skeleton className="mt-1 h-[34px] w-44 @xs:h-11" />
            <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 @4xl:mt-6 @4xl:grid-cols-1 @4xl:gap-y-3.5">
              {[1, 2].map(item => <div key={item} className="space-y-1"><Skeleton className="h-4 w-20" /><Skeleton className="h-6 w-28" /></div>)}
            </div>
          </div>
          <div className="border-t border-border/50 pt-3.5 @4xl:border-l @4xl:border-t-0 @4xl:border-border/60 @4xl:pl-7 @4xl:pt-0">
            <div className="flex flex-col-reverse gap-2.5 @xl:flex-row @xl:items-center @xl:justify-between">
              <div className="flex gap-4"><Skeleton className="h-4 w-20" /><Skeleton className="h-4 w-24" /></div>
              <Skeleton className="h-[52px] w-full max-w-80 rounded-full lg:h-9" />
            </div>
            <Skeleton className="mt-3 h-36 w-full rounded-control sm:mt-4 sm:h-48 lg:h-46" />
          </div>
        </div>
        <div className="flex h-11 items-center justify-between border-t border-border/60 px-5 sm:px-6 lg:h-9"><Skeleton className="h-4 w-44" /><Skeleton className="size-4" /></div>
        <div className="flex gap-2 overflow-hidden border-t border-border/60 px-5 py-4 sm:px-6">
          {[1, 2, 3, 4].map(item => (
            <Skeleton key={item} className={cn('h-11 w-30 shrink-0 rounded-full lg:h-9', item === 4 && 'lg:ml-auto')} />
          ))}
        </div>
      </div>
      <div className="flex h-[45px] items-center gap-6 border-b border-border/70 lg:h-[37px]">
        {[1, 2, 3].map(item => <Skeleton key={item} className="h-4 w-16" />)}
      </div>
      <div className={cn(panelClass, 'overflow-hidden')}>
        <div className="flex items-center justify-between px-5 pt-5 sm:px-6"><Skeleton className="h-6 w-24" /><Skeleton className="h-11 w-34 rounded-full lg:h-9" /></div>
        <div className="mt-2 divide-y divide-border/50">
          {[1, 2, 3].map(item => (
            <div key={item} className="space-y-2 px-5 py-3 sm:px-6">
              <div className="flex justify-between"><Skeleton className="h-5 w-32" /><Skeleton className="h-5 w-20" /></div>
              <Skeleton className="h-1.5 w-full rounded-full" /><Skeleton className="h-3 w-36" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function VaultBodySkeleton() {
  return (
    <>
      <div className={cn(panelClass, '@container p-0')}>
        <div className="px-4 py-3 sm:px-5">
          <div className="flex min-h-11 items-center gap-3 lg:min-h-9">
            <div className="min-w-0 flex-1 @2xl:flex @2xl:items-center @2xl:gap-5">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="mt-2 h-3.5 w-52 max-w-full @2xl:order-3 @2xl:mt-0" />
              <Skeleton className="mt-2.5 h-1.5 w-full rounded-full @2xl:mt-0 @2xl:w-auto @2xl:flex-1" />
            </div>
            <Skeleton className="size-4 shrink-0 rounded-full" />
          </div>
        </div>
      </div>
      <div className="space-y-3">
        <div className="flex items-center gap-2"><Skeleton className="h-6 w-32" /><Skeleton className="h-5 w-12 rounded-full" /></div>
        <div className="flex min-h-13 items-center gap-2 lg:min-h-12">
          <Skeleton className="h-11 w-26 shrink-0 rounded-full lg:h-9" /><Skeleton className="h-11 max-w-48 flex-1 rounded-control lg:h-9" /><Skeleton className="ml-auto h-4 w-12" />
        </div>
        <div className={cn(panelClass, 'divide-y divide-border/60')}>
          {[1, 2, 3].map(item => (
            <div key={item} className="flex min-h-20 items-center gap-3 px-4">
              <Skeleton className="size-9 shrink-0 rounded-control" />
              <div className="min-w-0 flex-1 space-y-1.5"><Skeleton className="h-4 w-40 max-w-full" /><Skeleton className="h-3 w-28 max-w-full" /></div>
              <Skeleton className="h-4 w-16" />
            </div>
          ))}
        </div>
      </div>
    </>
  )
}

export function VaultPageSkeleton() {
  return (
    <div data-testid="documents-skeleton" className="space-y-5">
      <div className="pt-1">
        <div className="flex items-center gap-2 sm:gap-3">
          <Skeleton className="h-7 w-16 sm:h-[34px]" />
          <Skeleton className="h-11 w-28 rounded-control sm:w-32 lg:h-9" />
          <div className="ml-auto flex gap-2"><Skeleton className="size-11 rounded-full sm:w-32 lg:h-9" /><Skeleton className="h-11 w-25 rounded-full lg:h-9" /></div>
        </div>
        <Skeleton className="mt-1 hidden h-5 w-80 max-w-full sm:block" />
        <Skeleton className="mt-1.5 h-4 w-56 max-w-full sm:mt-2" />
      </div>
      <VaultBodySkeleton />
    </div>
  )
}
