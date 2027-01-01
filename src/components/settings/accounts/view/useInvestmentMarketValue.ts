import { useEffect, useState } from 'react'
import type { InvestmentPortfolio } from '../../../../types'
import * as api from '../../../../lib/api'
import { useAppSync } from '../../../../contexts/AppContext'
import { investmentMarketValue } from '../../../../lib/investmentMarketValue'
import { useFinancialCatchUpTick } from '../../../../lib/financialCatchUpEvents'

/**
 * Today's investment worth for the Accounts total: the cached portfolio at once, then one quiet
 * refresh. The same range the Investments page opens with, so the shared cache stays coherent.
 * A failed refresh keeps the cached figure; nothing here is ever written to the ledger.
 */
export function useInvestmentMarketValue(ledgerCurrency: string, enabled: boolean) {
  const { isOffline } = useAppSync()
  const [portfolio, setPortfolio] = useState<InvestmentPortfolio | null>(() => api.readCachedInvestmentPortfolio())
  const [syncTick, setSyncTick] = useState(0)
  // Trades and cash recorded on another device change this figure too.
  const catchUpTick = useFinancialCatchUpTick(enabled, 'investments')
  useEffect(() => {
    if (!enabled) return
    const refresh = () => setSyncTick(value => value + 1)
    window.addEventListener('investment-sync', refresh)
    window.addEventListener('investment-market-data-refreshed', refresh)
    return () => {
      window.removeEventListener('investment-sync', refresh)
      window.removeEventListener('investment-market-data-refreshed', refresh)
    }
  }, [enabled])
  useEffect(() => {
    if (!enabled || isOffline) return
    const abort = new AbortController()
    api.fetchInvestmentPortfolio('3m', abort.signal).then(setPortfolio, () => undefined)
    return () => abort.abort()
  }, [enabled, isOffline, ledgerCurrency, catchUpTick, syncTick])
  return enabled ? investmentMarketValue(portfolio, ledgerCurrency) : null
}
