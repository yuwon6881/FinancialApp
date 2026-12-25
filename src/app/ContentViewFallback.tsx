import { lazy, Suspense } from 'react'
import type { AppTab } from '../types'
import { CycleSkeletonFallback } from './AppShellComponents'
import { getGoalsSkeletonTab, getPageSkeletonVariant } from './pageSkeletonUtils'

const CycleSkeleton = lazy(() => import('../components/ui/CycleSkeleton').then(module => ({ default: module.CycleSkeleton })))

/** Page-shaped placeholder shown while the first figures or a lazily loaded view's chunk arrive. */
export const ContentViewFallback = ({ tab, draftCount }: { tab: AppTab; draftCount: number }) => (
  <div className="w-full" role="status" aria-label="Loading page">
    <Suspense fallback={<CycleSkeletonFallback />}>
      <CycleSkeleton variant={getPageSkeletonVariant(tab)} goalsTab={getGoalsSkeletonTab()} draftCount={draftCount} fullPage />
    </Suspense>
  </div>
)
