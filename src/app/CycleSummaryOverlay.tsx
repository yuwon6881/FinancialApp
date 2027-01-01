import { useEffect } from 'react'
import { CycleSummaryModal } from '../components/CycleSummaryModal'
import { MONTH_NAMES } from '../lib/cycle'
import type { useAppSession } from './useAppSession'
import type { useCycleNavigation } from './useCycleNavigation'
import type { CycleSummaryTarget } from './useCycleSummary'
import { useCycleSummaryData } from './useCycleSummaryData'
import type { useFinancialData } from './useFinancialData'

interface CycleSummaryOverlayProps {
  isOpen: boolean
  /** `hasFigures`: whether the recap had anything to read. Left out when its own file never arrived. */
  onClose: (hasFigures?: boolean) => void
  target: CycleSummaryTarget
  cycleDay: number
  variant: 'auto' | 'manual'
  financial: ReturnType<typeof useFinancialData>
  session: ReturnType<typeof useAppSession>
  nav: ReturnType<typeof useCycleNavigation>
}

/** The recap with everything it reads. Loaded only when one opens. */
export function CycleSummaryOverlay({ isOpen, onClose, target, cycleDay, variant, financial, session, nav }: CycleSummaryOverlayProps) {
  const recap = useCycleSummaryData({
    token: session.token,
    target,
    dashboardData: financial.dashboardData,
    optimisticDashboardData: financial.optimisticDashboardData,
    selectedTransactions: financial.allTransactions,
    activeOperations: financial.activeOps,
  })

  const { loadLoans, loanLoadStatus } = financial
  const requestLoans = () => void loadLoans().catch(error => {
    console.warn('Could not load loans for the cycle summary', error)
  })
  useEffect(() => {
    if (session.token && (loanLoadStatus === 'idle' || loanLoadStatus === 'cached')) requestLoans()
  }, [loadLoans, loanLoadStatus, session.token])

  const close = () => onClose(recap.data !== null)

  return (
    <CycleSummaryModal
      isOpen={isOpen}
      onClose={close}
      data={recap.data}
      previousData={recap.previousData}
      comparisonStatus={recap.comparisonStatus}
      onRetryComparison={recap.retryComparison}
      isLoading={recap.isLoading}
      loadError={recap.loadError}
      wishlist={financial.allWishlist}
      transactions={recap.transactions}
      loans={financial.allLoans}
      loanStatus={loanLoadStatus}
      onRetryLoans={requestLoans}
      monthIndex={target.monthIndex}
      year={target.year}
      cycleDay={cycleDay}
      variant={variant}
      onRetry={recap.retry}
      // Enters the Ledger through handleNavigateToLedger, not setActiveTab: it resets the
      // range and all-cycles state along with the period, and makes selecting the
      // already-active cycle a no-op. A bare setActiveTab left whatever range the user had
      // last applied in place, so a monthly summary could open a yearly all-cycles ledger.
      onViewLedger={() => {
        const monthName = MONTH_NAMES[target.monthIndex - 1]
        if (!monthName) return
        close()
        nav.handleNavigateToLedger({
          targetMonth: monthName,
          targetYear: target.year,
          range: 'monthly',
          showAllCycles: false,
        })
      }}
    />
  )
}
