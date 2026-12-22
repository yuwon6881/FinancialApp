import type { AppTab } from '../types'
import type { PageSkeletonVariant } from '../components/ui/CycleSkeleton'
import { isLoansLocation, isRewardsLocation } from '../lib/appLocation'

export function getPageSkeletonVariant(tab: AppTab): PageSkeletonVariant {
  if (tab === 'stability') return 'emergency-fund'
  if (typeof window !== 'undefined') {
    const { pathname, search, hash } = window.location
    if (tab === 'recurring' && isLoansLocation(pathname, search)) return 'loans'
    if (tab === 'budget' && /categor(y|ies)|limits/.test(search + hash)) return 'budget-categories'
  }
  return tab
}

/** Commitments and Rewards are one view, but they load into different shapes. */
export function getGoalsSkeletonTab(): 'commitments' | 'rewards' {
  return typeof window !== 'undefined' && isRewardsLocation(window.location.pathname, window.location.search) ? 'rewards' : 'commitments'
}
