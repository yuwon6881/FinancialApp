import { Skeleton } from '../../ui/Skeleton'
import { cn } from '../../../lib/utils'
import { panelClass } from '../../ui/panelStyles'

/** Accounts drawn per bucket, in page order: most people keep more than one everyday account. */
const ROWS_PER_BUCKET = [2, 1, 1, 1]

/** Total, filter, and bucket groups in the same order as the Accounts page. */
export function AccountsSkeleton() {
  return (
    <div data-testid="accounts-skeleton" className="space-y-6">
      <div className={cn(panelClass, 'p-5 sm:p-6')}>
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div className="space-y-1"><Skeleton className="h-[18px] w-36" /><Skeleton className="h-11 w-44" /></div>
          <Skeleton className="h-[18px] w-24" />
        </div>
        <Skeleton className="mt-5 h-2 w-full rounded-full" />
        <div className="mt-3 hidden flex-wrap gap-x-5 gap-y-1.5 sm:flex">
          {[1, 2, 3, 4].map(bucket => <Skeleton key={bucket} className="h-[18px] w-26" />)}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        <Skeleton className="h-11 min-w-0 grow-[99] basis-36 rounded-full sm:max-w-sm lg:h-10" />
        <Skeleton className="h-11 w-11 rounded-full sm:ml-auto sm:w-33 lg:h-9" />
        <Skeleton className="h-11 w-36 rounded-full max-sm:grow sm:w-42 lg:h-9" />
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        {ROWS_PER_BUCKET.map((rows, index) => (
          <div key={index} className={cn(panelClass, 'px-4 sm:px-5')}>
            <div className="-mx-4 flex min-h-13 items-center gap-2 border-b border-border/60 px-4 sm:-mx-5 sm:px-5">
              <Skeleton className="size-2.5 rounded-full" />
              <Skeleton className="h-4 w-20" />
              <Skeleton className="ml-auto h-4 w-24" />
              <Skeleton className="ml-4 size-4" />
            </div>
            <div className="divide-y divide-border/60">
              {Array.from({ length: rows }, (_, row) => (
                <div key={row} data-testid="account-skeleton-row" className="flex items-center gap-3 py-2.5">
                  <Skeleton className="size-9 shrink-0 rounded-full" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex justify-between gap-3"><Skeleton className="h-4 w-28" /><Skeleton className="h-4 w-20" /></div>
                    <Skeleton className="h-3.5 w-24" />
                  </div>
                  <Skeleton className="size-4 shrink-0" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
